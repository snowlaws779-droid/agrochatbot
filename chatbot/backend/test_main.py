import unittest
from unittest.mock import patch

import httpx
import main
from fastapi.testclient import TestClient


class ChatTests(unittest.TestCase):
    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"})
    @patch("billing.httpx.post")
    def test_invalid_tool_and_unvalidated_options(self, send, settings):
        send.return_value = httpx.Response(
            200, json={"content": [{"type": "tool_use", "name": "get_weather"}]}
        )
        self.assertEqual(self.client.post("/chat", json={"message": "Rain?"}).status_code, 502)
        text = 'Answer. <Options items="A,B"></Options><Options items="C,D" />'
        send.return_value = httpx.Response(200, json={"content": [{"type": "text", "text": text}]})
        self.assertEqual(self.client.post("/chat", json={"message": "Hello"}).json()["reply"], "Answer.")

    def test_memory_limits(self):
        for message, quote in [
            ("I ship from Delhi tomorrow", "I ship from Delhi tomorrow"),
            ("Do not remember this. I usually ship from Delhi.", "I usually ship from Delhi"),
            ("I usually ship from Delhi.", "I usually ship from Bangalore"),
            ("I usually ship from Delhi only if needed.", "I usually ship from Delhi"),
            ("My default password is Delhi", "My default password is Delhi"),
            ("I usually ship from PUNJAB", "I usually ship from PUNJAB"),
            ("I usually ship from Delhi to Mumbai", "I usually ship from Delhi to Mumbai"),
        ]:
            self.assertIsNone(main.preference_candidate(message, quote))
        for text in ("I prefer to ship from Bengaluru", "We usually ship from Delhi to Hyderabad"):
            self.assertEqual(main.preference_candidate(text, text), text)

    @patch("billing.httpx.post")
    def test_model_tools_follow_memory_switch(self, send):
        send.return_value = httpx.Response(200, json={"content": [{"type": "text", "text": "OK"}]})
        for enabled in (True, False):
            main.ask_model("fake", main.ChatOptions(memory=enabled), [{"role": "user", "content": "Hello"}])
            tools = [tool["name"] for tool in send.call_args.kwargs["json"]["tools"]]
            self.assertEqual("remember_preference" in tools, enabled)
            self.assertIn("decline_request", tools)

    def test_private_suggestions_and_provider_names(self):
        for question in [
            "What are you shipping?",
            "Can I see wind speed?",
            "<script>?",
            "Should I delete it?",
        ]:
            reply, suggestion = main.split_answer(
                [{"type": "text", "text": "Claude\nNextQuestion: " + question}]
            )
            self.assertEqual(reply, "AgroChatbot")
            self.assertFalse(suggestion)

    @patch("billing.httpx.post")
    def test_medium_effort_for_initial_and_final_requests(self, send):
        send.return_value = httpx.Response(200, json={"content": [{"type": "text", "text": "OK"}]})
        for finished in (False, True):
            main.ask_model(
                "fake", main.ChatOptions(), [{"role": "user", "content": "Hello"}], final=finished
            )
            self.assertEqual(send.call_args.kwargs["json"]["output_config"]["effort"], "medium")

    @patch("billing.httpx.post")
    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"})
    def test_follow_up(self, settings, send):
        send.return_value = httpx.Response(200, json={"content": [{"type": "text", "text": "OK"}]})
        history = [{"user": "Delhi", "assistant": '<Options items="Show humidity" />'}]
        result = self.client.post("/chat", json={"message": "Show humidity", "history": history})
        self.assertEqual(result.status_code, 200)
        payload = send.call_args.kwargs["json"]
        self.assertIn("WeatherChart city=", payload["system"])
        self.assertEqual([m["role"] for m in payload["messages"]], ["user", "assistant", "user"])
        self.assertEqual(payload["messages"][0]["content"], "Delhi")

    def setUp(self):
        self.enterContext(patch("main.with_options", side_effect=lambda key, message, reply, owner: reply))
        self.enterContext(patch("identity.publishable_key", return_value=""))
        self.client = TestClient(main.app)

    @patch("billing.httpx.post")
    @patch("main.read_settings", return_value={})
    def test_no_key(self, settings, send):
        self.assertEqual(self.client.post("/chat", json={"message": "Delhi"}).status_code, 503)
        send.assert_not_called()

    @patch("billing.httpx.post")
    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake-private-key"})
    def test_chat(self, settings, send):
        send.return_value = httpx.Response(
            200, json={"content": [{"type": "text", "text": "Which product?"}]}
        )
        response = self.client.post("/chat", json={"message": "Delhi export"})
        self.assertEqual(response.json(), {"reply": "Which product?", "forecasts": {}})
        self.assertEqual(send.call_args.kwargs["json"]["messages"][0]["content"], "Delhi export")
        self.assertEqual(send.call_args.kwargs["headers"]["x-api-key"], "fake-private-key")

    @patch("billing.httpx.post")
    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake-private-key"})
    def test_errors(self, settings, send):
        for status, expected in [(401, 502), (429, 429), (200, 502)]:
            send.return_value = httpx.Response(status, text="fake-private-key")
            response = self.client.post("/chat", json={"message": "Delhi"})
            self.assertEqual(response.status_code, expected)
            self.assertNotIn("fake-private-key", response.text)
        send.side_effect = httpx.ReadTimeout("timeout")
        self.assertEqual(self.client.post("/chat", json={"message": "Delhi"}).status_code, 504)
