"""Run with RUN_MONGO_TESTS=1. Use unique test identities and only remove their records."""

import os
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import identity
import jwt
import main
import storage
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient


@unittest.skipUnless(os.getenv("RUN_MONGO_TESTS") == "1", "Requires a local MongoDB connection")
class Accounts(unittest.TestCase):
    @classmethod
    def tearDownClass(cls):
        storage.database().client.close()
        storage.database.cache_clear()

    def setUp(self):
        self.enterContext(patch("main.with_options", side_effect=lambda key, message, reply, owner: reply))
        self.client = TestClient(main.app)
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        self.issuer = "https://test.invalid/" + uuid4().hex
        self.db = storage.database()
        self.addCleanup(
            self.db.usage.delete_many, {"_id.owner": {"$in": [self.issuer + "/A", self.issuer + "/B"]}}
        )
        for collection in (self.db.turns, self.db.memories):
            self.addCleanup(
                collection.delete_many, {"owner": {"$in": [self.issuer + "/A", self.issuer + "/B"]}}
            )
        self.addCleanup(
            self.db.preferences.delete_many, {"_id": {"$in": [self.issuer + "/A", self.issuer + "/B"]}}
        )
        fake = SimpleNamespace(
            get_signing_key_from_jwt=lambda _: SimpleNamespace(key=self.key.public_key())
        )
        for mock in (
            patch("identity.publishable_key", return_value="pk_test_example"),
            patch("identity.verifier", return_value=(self.issuer, fake)),
            patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"}),
        ):
            mock.start()
            self.addCleanup(mock.stop)

    def session(self, user, **changes):
        now = int(time.time())
        claims = dict(
            sub=user,
            iss=self.issuer,
            iat=now,
            nbf=now,
            exp=now + 60,
            sid="session",
            azp="http://localhost:5173",
        )
        token = jwt.encode({**claims, **changes}, self.key, algorithm="RS256")
        return {"Authorization": "Bearer " + token}

    @patch("billing.httpx.post")
    def test_usage(self, model):
        import httpx

        a, b = self.session("A"), self.session("B")
        self.assertEqual(self.client.get("/usage").status_code, 401)

        def balance(headers):
            return self.client.get("/usage", headers=headers).json()["remainingUsd"]

        self.assertEqual(balance(a), 1)

        def reply(content):
            return httpx.Response(
                200, json={"content": content, "usage": {"input_tokens": 1000, "output_tokens": 100}}
            )

        model.side_effect = [
            reply(
                [
                    dict(
                        type="tool_use",
                        id="t",
                        name="request_reference",
                        input={"kind": "produce", "subject": "mango"},
                    )
                ]
            ),
            httpx.Response(
                200,
                request=httpx.Request("POST", "https://test.invalid"),
                json={
                    "content": [],
                    "usage": {
                        "input_tokens": 2000,
                        "output_tokens": 200,
                        "server_tool_use": {"web_search_requests": 1},
                    },
                },
            ),
        ]
        with patch("fallback._cache", {}):
            response = self.client.post("/chat", headers=a, json={"message": "Store mangoes?"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(balance(a), 0.981)
        self.assertEqual(balance(b), 1)
        storage.reserve(self.issuer + "/A", 9_810_000)
        blocked = self.client.post("/chat", headers=a, json={"message": "Again"})
        self.assertEqual(blocked.status_code, 429)
        self.assertGreater(int(blocked.headers["retry-after"]), 0)
        self.assertEqual(model.call_count, 2)
        self.assertEqual(balance(a), 0)

    @patch("billing.httpx.post")
    def test_followup_and_errors(self, model):
        import httpx

        a = self.session("A")
        model.side_effect = [
            httpx.Response(
                200,
                json={
                    "content": [
                        {
                            "type": "tool_use",
                            "name": "remember_preference",
                            "input": {"text": "I usually ship rice."},
                            "id": "t",
                        }
                    ],
                    "usage": {"input_tokens": 1000, "output_tokens": 50},
                },
            ),
            httpx.Response(
                200,
                json={"stop_reason": "max_tokens", "usage": {"input_tokens": 2000, "output_tokens": 100}},
            ),
            httpx.Response(429),
            httpx.ReadTimeout("unknown"),
        ]

        def send():
            return self.client.post(
                "/chat", headers=a, json={"message": "I usually ship rice.", "auto_memory": True}
            )

        def balance():
            return self.client.get("/usage", headers=a).json()["remainingUsd"]

        self.assertEqual(send().status_code, 502)
        self.assertEqual(balance(), 0.9925)
        self.assertEqual(send().status_code, 429)
        self.assertEqual(balance(), 0.9925)
        self.assertEqual(send().status_code, 504)
        self.assertLess(balance(), 0.9925)

    def test_concurrent_usage_and_reset(self):
        from concurrent.futures import ThreadPoolExecutor
        from datetime import datetime, timedelta

        owner = self.issuer + "/A"
        now = datetime.now(storage.IST).replace(hour=23, minute=59, second=0, microsecond=0)

        def attempt(_):
            try:
                storage.reserve(owner, 3_000_000, now)
                return 200
            except storage.HTTPException as exc:
                return exc.status_code

        with ThreadPoolExecutor(8) as pool:
            statuses = list(pool.map(attempt, range(12)))
        self.assertEqual(statuses.count(200), 3)
        self.assertEqual(statuses.count(429), 9)
        storage.reserve(owner, storage.DAILY_BUDGET, now + timedelta(minutes=1))

    def test_reject_invalid_sessions(self):
        for headers in [
            {},
            self.session("A", azp="https://wrong.invalid"),
            self.session("A", exp=1),
            self.session("A", iss="https://wrong.invalid"),
            self.session("A", sts="pending"),
        ]:
            self.assertEqual(self.client.get("/chats", headers=headers).status_code, 401)
            self.assertEqual(
                self.client.post("/chat", json={"message": "Hello"}, headers=headers).status_code, 401
            )

    @patch("storage.preload")
    def test_open_tab_after_domain_change(self, preload):
        current = "current.example.org"
        old = "old.example.org"
        settings = {"AGRO_DOMAIN": current, "AGRO_LEGACY_DOMAIN": old}
        hosts = identity.hosted_hosts(settings)
        self.assertEqual(identity.hosted_hosts({"AGRO_DOMAIN": current}), [current])
        path = "/preferences/cities"
        choice = {"user_cities": ["Bangalore", "Hyderabad", "Delhi"]}
        with patch.object(identity, "ORIGINS", ["https://" + host for host in hosts]):
            previous = self.session("A", azp="https://" + old)
            active = self.session("A", azp="https://" + current)
            other = self.session("A", azp="https://unrelated.vercel.app")
            self.assertEqual(self.client.put(path, headers=previous, json=choice).status_code, 200)
            self.assertEqual(self.client.get(path, headers=active).json(), choice)
            self.assertEqual(self.client.put(path, headers=other, json=choice).status_code, 401)

    @patch("storage.preload")
    @patch("main.ask_model", return_value=[dict(type="text", text="Bangalore")])
    def test_city_preferences(self, ask, preload):
        path = "/preferences/cities"
        a, b = self.session("A"), self.session("B")
        self.assertEqual(self.client.get(path).status_code, 401)
        self.assertEqual(self.client.get(path, headers=a).json()["user_cities"], [])
        for bad in ([], ["Delhi"] * 2, ["Mumbai"], ["Delhi"] * 4):
            self.assertEqual(self.client.put(path, headers=a, json={"user_cities": bad}).status_code, 422)
        preload.assert_not_called()
        for cities in (["Delhi", "Bangalore", "Hyderabad"], ["Delhi"]):
            self.assertEqual(
                self.client.put(path, headers=a, json={"user_cities": cities}).json()["user_cities"], cities
            )
            preload.assert_called_with(cities)
        self.assertEqual(self.client.get(path, headers=b).json()["user_cities"], [])
        self.assertEqual(
            self.client.post("/chat", headers=a, json={"message": "Bangalore today?"}).status_code, 200
        )
        self.assertEqual(ask.call_args.args[1].user_cities, ["Delhi"])
        self.assertEqual(self.client.get(path, headers=a).json()["user_cities"], ["Delhi"])
        self.assertEqual(preload.call_count, 3)

    @patch("storage.preload")
    def test_legacy_city_selection(self, preload):
        path = "/preferences/cities"
        owner = self.issuer + "/A"
        a = self.session("A")
        self.db.preferences.insert_one({"_id": owner, "cities": ["Delhi"]})
        self.assertEqual(self.client.get(path, headers=a).json(), {"user_cities": ["Delhi"]})
        preload.assert_called_once_with(["Delhi"])
        change = {"user_cities": ["Hyderabad"]}
        self.assertEqual(self.client.put(path, headers=a, json=change).json(), change)
        self.assertEqual(self.db.preferences.find_one({"_id": owner}), {"_id": owner, **change})

    def test_paged_history_across_concurrent_save(self):
        chat = str(uuid4())
        owner = self.issuer + "/A"
        headers = self.session("A")
        path = "/chats/" + chat

        def save(position):
            storage.save_turn(owner, chat, position, "Question", {"reply": "OK", "forecasts": {}})

        for i in range(14):
            save(i)
        latest = self.client.get(path, headers=headers).json()
        self.assertEqual(len(latest), 24)
        self.assertEqual(latest[0]["position"], 2)
        save(14)
        previous = self.client.get(path + "?before=2", headers=headers).json()
        self.assertEqual([m["position"] for m in previous[::2]], [0, 1])
        self.assertEqual(self.client.get(path + "?before=2", headers=self.session("B")).status_code, 404)

    def test_memory_limit_across_simultaneous_writers_and_legacy_notes(self):
        owner = self.issuer + "/A"
        self.db.memories.insert_many([{"owner": owner, "text": str(i)} for i in range(9)])

        def save(i):
            try:
                storage.remember(storage.Memory(text=f"note {i}"), owner)
                return 200
            except main.HTTPException as exc:
                return exc.status_code

        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(save, range(6)))
        self.assertEqual(sorted(results), [200] + [409] * 5)
        self.assertEqual(len(storage.memories(owner)), 10)

    def test_rename(self):
        a, b = self.session("A"), self.session("B")
        chat = str(uuid4())
        path = "/chats/" + chat
        owner = self.issuer + "/A"
        answer = {"reply": "Delhi", "forecasts": {}}
        storage.save_turn(owner, chat, 0, "Which city?", answer)
        title = {"title": "  Delhi shipping  "}
        self.assertEqual(self.client.patch(path, json=title).status_code, 401)
        self.assertEqual(self.client.patch(path, headers=b, json=title).status_code, 404)
        for invalid in (" ", "a" * 101, "a\nb"):
            self.assertEqual(self.client.patch(path, headers=a, json={"title": invalid}).status_code, 422)
        self.assertEqual(self.client.get("/chats", headers=a).json()[0]["title"], "Which city?")
        self.assertEqual(self.client.patch(path, headers=a, json=title).status_code, 200)
        storage.save_turn(owner, chat, 1, "How hot?", answer)
        self.assertEqual(self.client.get("/chats", headers=a).json()[0]["title"], "Delhi shipping")
        self.assertEqual(self.client.get(path, headers=a).json()[0]["text"], "Which city?")

    @patch("main.ask_model")
    def test_auto_memory_and_follow_up(self, model):
        a, b = self.session("A"), self.session("B")
        text = "I usually ship fruit from Delhi."
        model.side_effect = [
            [{"type": "tool_use", "name": "remember_preference", "id": "m", "input": {"text": text}}],
            [{"type": "text", "text": "Thanks.\nNextQuestion: When should I load tomorrow?"}],
        ]
        response = self.client.post(
            "/chat",
            headers=a,
            json={
                "message": text + " What about tomorrow?",
                "auto_memory": True,
                "suggestions": True,
            },
        ).json()
        self.assertEqual(response["saved_memory"], text[:-1])
        self.assertEqual(response["reply"], "Thanks.")
        self.assertEqual(response["suggestion"], "When should I load tomorrow?")
        self.assertEqual(self.client.get("/memories", headers=b).json(), [])
        self.assertEqual(len(self.client.get("/memories", headers=a).json()), 1)
        model.side_effect = None
        model.return_value = [{"type": "text", "text": "OK"}]
        with patch("storage.memories") as read, patch("storage.remember") as save:
            response = self.client.post(
                "/chat", headers=a, json={"message": "Next delivery", "auto_memory": False}
            )
            self.assertEqual(response.status_code, 200)
            read.assert_not_called()
            save.assert_not_called()
        self.assertFalse(model.call_args.args[1].memory)
        self.assertEqual(model.call_args.args[2][-1]["content"], "Next delivery")
        self.client.post("/chat", headers=a, json={"message": "Next delivery", "auto_memory": True})
        self.assertIn(text[:-1], model.call_args.args[2][-1]["content"])

    @patch("main.ask_model")
    def test_decline_takes_priority_and_is_saved_only_as_chat(self, model):
        headers = self.session("A")
        text = "I usually ship from PUNJAB"
        model.return_value = [
            {"type": "tool_use", "name": "remember_preference", "id": "m", "input": {"text": text}},
            {"type": "tool_use", "name": "get_weather", "id": "w", "input": {"cities": ["Delhi"]}},
            {
                "type": "tool_use",
                "name": "request_reference",
                "id": "r",
                "input": {"kind": "produce", "subject": "rice"},
            },
            {"type": "tool_use", "name": "decline_request", "id": "d", "input": {}},
        ]
        with patch("main.forecast") as forecast, patch("fallback.resolve") as reference:
            result = self.client.post(
                "/chat", headers=headers, json={"message": text, "auto_memory": True}
            ).json()
            forecast.assert_not_called()
            reference.assert_not_called()
        self.assertEqual(model.call_count, 1)
        self.assertEqual(result["forecasts"], {})
        self.assertIn('Options items="Bangalore, Hyderabad, Delhi"', result["reply"])
        self.assertEqual(self.client.get("/memories", headers=headers).json(), [])
        turns = self.client.get("/chats/" + result["chat_id"], headers=headers).json()
        self.assertEqual(turns[-1]["text"], result["reply"])

    @patch("main.ask_model")
    def test_memory_and_chats(self, model):
        a, b = self.session("A"), self.session("B")
        prompts = []

        def answer(key, settings, messages, **kwargs):
            prompts.append(messages)
            return [{"type": "text", "text": "Which day?"}]

        model.side_effect = answer

        def send(headers, question, **extra):
            res = self.client.post("/chat", headers=headers, json={"message": question, **extra})
            self.assertEqual(res.status_code, 200, res.text)
            return res.json()["chat_id"]

        first = send(a, "Fruit shipment")
        self.assertEqual(
            self.client.post("/memories", headers=a, json={"text": "I ship from Delhi"}).status_code, 405
        )
        storage.remember(storage.Memory(text="I usually ship from Delhi"), self.issuer + "/A")
        note = self.client.get("/memories", headers=a).json()[0]
        second = send(a, "Which location?", auto_memory=True)
        self.assertIn("ship from Delhi", prompts[-1][-1]["content"])
        self.assertEqual(len(prompts[-1]), 1)
        self.assertNotEqual(first, second)
        self.assertEqual(self.client.get("/chats/" + first, headers=b).status_code, 404)
        self.assertEqual(self.client.get("/memories", headers=b).json(), [])
        self.assertEqual(self.client.delete("/memories/" + note["id"], headers=b).status_code, 404)
        send(b, "Grain shipment", chat_id=first, auto_memory=True)
        self.assertNotIn("Delhi", str(prompts[-1]))
        self.assertEqual(self.client.delete("/memories/" + note["id"], headers=a).status_code, 200)
        send(a, "Next week", chat_id=first, auto_memory=True)
        self.assertNotIn("Delhi", str(prompts[-1]))
        self.assertEqual(prompts[-1][0]["content"], "Fruit shipment")
        self.assertEqual(len(self.client.get("/chats", headers=a).json()), 2)
        self.assertEqual(len(self.client.get("/chats/" + first, headers=a).json()), 4)
        self.assertEqual(len(self.client.get("/chats/" + first, headers=b).json()), 2)
