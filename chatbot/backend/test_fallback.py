"""No paid requests. Exercise the /chat route under concurrent failures."""

import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import fallback
import httpx
import main
import weather
from fastapi.testclient import TestClient


def call(cities):
    return [{"type": "tool_use", "name": "get_weather", "id": "weather", "input": {"cities": cities}}]


def cited(text, url="https://mausam.imd.gov.in/bulletin"):
    return {
        "stop_reason": "end_turn",
        "content": [
            {"type": "web_search_tool_result", "content": [{"type": "web_search_result", "url": url}]},
            {"type": "text", "text": text[:6]},
            {
                "type": "text",
                "text": text[6:],
                "citations": [{"type": "web_search_result_location", "url": url, "cited_text": text}],
            },
        ],
    }


class FallbackTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("weather.USE_MONGO", False))
        self.enterContext(patch("main.USE_MONGO", False))
        self.enterContext(patch("main.with_options", side_effect=lambda key, message, reply, owner: reply))
        for cache in (weather._cache, fallback._cache, weather._retry_after):
            cache.clear()
            self.addCleanup(cache.clear)
        self.enterContext(patch("identity.publishable_key", return_value=""))
        self.enterContext(patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"}))
        self.client = self.enterContext(TestClient(main.app))
        self.ask = self.enterContext(patch("main.ask_model", return_value=call(["Delhi"])))
        self.web = self.enterContext(patch("fallback.lookup", return_value=None))
        self.get = self.enterContext(patch("weather.httpx.get", side_effect=httpx.ReadTimeout("offline")))

    def post(self, message):
        response = self.client.post("/chat", json={"message": message})
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def outage_choice(self, key, settings, messages, *, step, final):
        if not step:
            return call(["Delhi"])
        return [
            {
                "type": "tool_use",
                "name": "request_reference",
                "id": "ref",
                "input": {"kind": "bulletin", "subject": "Delhi"},
            }
        ]

    def test_outage_without_model_request(self):
        self.ask.side_effect = [call(["Delhi"]), [{"type": "text", "text": "No data."}]]
        result = self.post("What is the exact temperature in Delhi?")
        self.assertNotIn("reference", result)
        self.web.assert_not_called()

    def test_outage_burst(self):
        self.ask.side_effect = self.outage_choice
        with ThreadPoolExecutor(max_workers=12) as pool:
            results = list(pool.map(self.post, ["Rain in Delhi today?"] * 36))
        for result in results:
            self.assertFalse(result["forecasts"])
            self.assertEqual(result["reference"]["kind"], "referral")
        self.assertEqual(self.get.call_count, 2)
        self.assertEqual(self.web.call_count, 1)

    def test_search_timeout(self):
        self.ask.side_effect = self.outage_choice
        self.web.side_effect = httpx.ReadTimeout("offline")
        self.assertEqual(self.post("Rain in Delhi?")["reference"]["kind"], "referral")

    def test_partial_data_alone_does_not_trigger_search(self):
        self.ask.side_effect = [call(["Delhi", "Bangalore"]), [{"type": "text", "text": "Delhi missing."}]]
        with patch("main.forecast", side_effect=[main.HTTPException(503), {"days": [], "current": {}}]):
            result = self.post("Compare rain in Delhi and Bangalore")
        self.assertEqual(list(result["forecasts"]), ["Bangalore"])
        self.assertNotIn("reference", result)
        self.web.assert_not_called()

    def test_no_search_for_normal_forecast_or_unavailable_extra(self):
        for message in ["Will rain affect mango deliveries in Delhi?", "Is Delhi dry today?"]:
            self.ask.side_effect = [
                [
                    dict(
                        call(["Delhi"])[0],
                        input={"cities": ["Delhi"], "additional_variables": ["visibility"]},
                    )
                ],
                [{"type": "text", "text": "A local forecast."}],
            ]
            with (
                patch("main.forecast", return_value={"days": [], "current": {}}),
                patch("weather_context.private_context", return_value={"visibility": "unavailable"}),
            ):
                self.assertNotIn("reference", self.post(message))
        self.web.assert_not_called()

    def test_explicit_alert(self):
        self.ask.side_effect = [
            call(["Delhi"])
            + [
                {
                    "type": "tool_use",
                    "name": "request_reference",
                    "id": "ref",
                    "input": {"kind": "bulletin", "subject": "Delhi"},
                }
            ],
            [{"type": "text", "text": "A local forecast."}],
        ]
        with patch("main.forecast", return_value={"days": [], "current": {}}):
            self.post("Is there an IMD alert for Delhi?")
        self.assertEqual(self.web.call_count, 1)

    def test_search_opt_out_and_invalid_city(self):
        self.post("No web search. Rain in Delhi?")
        self.get.reset_mock()
        for calls in (
            call(["Mumbai"]),
            call(["Delhi", "Mumbai"]),
            [
                {
                    "type": "tool_use",
                    "name": "request_reference",
                    "id": "ref",
                    "input": {"kind": "bulletin", "subject": "Mumbai"},
                }
            ],
        ):
            self.ask.return_value = calls
            result = self.post("Mumbai?")
            self.assertIn("Bangalore, Hyderabad and Delhi", result["reply"])
            self.assertEqual(result["forecasts"], {})
        self.get.assert_not_called()
        self.web.assert_not_called()

    def test_sources(self):
        date = "2026-12-26"
        text = "Delhi rain warning for " + date
        valid = fallback.cited_result(cited(text), "bulletin", "Delhi", date)
        self.assertEqual(valid["text"], text)
        for invalid in [
            cited(text, "https://imd.gov.in.example.org/"),
            cited("Delhi old warning"),
            cited(text + " 40%"),
            cited(text + "<Card/>"),
            cited(text, "http://imd.gov.in"),
        ]:
            self.assertIsNone(fallback.cited_result(invalid, "bulletin", "Delhi", date))
        data = cited(text)
        data["content"][-1]["citations"][0]["cited_text"] = "Delhi 2022-12-26"
        self.assertIsNone(fallback.cited_result(data, "bulletin", "Delhi", date))
        data["content"][-1]["citations"] = []
        self.assertIsNone(fallback.cited_result(data, "bulletin", "Delhi", date))

    def test_rejects_unrelated_or_uncited_advice(self):
        data = cited("Mango storage depends on ripeness.", "https://www.fao.org/produce")

        def check():
            return fallback.cited_result(data, "produce", "mango", "2026-12-26")

        self.assertIsNotNone(check())
        quote = data["content"][-1]["citations"][0]
        quote["cited_text"] = "Store apples in a cool room."
        self.assertIsNone(check())
        quote["cited_text"] = "Mangoes ripen at different rates."
        data["content"].append({"type": "text", "text": "Always freeze the fruit."})
        self.assertIsNone(check())

    def test_only_public_crop_sent(self):
        self.ask.return_value = [
            {
                "type": "tool_use",
                "name": "request_reference",
                "id": "ref",
                "input": {"kind": "produce", "subject": "mango"},
            }
        ]
        self.post("What storage temperature do mangoes need? Order private-354")
        self.assertEqual(self.web.call_args.args[2:4], ("produce", "mango"))
        self.assertNotIn("private-354", str(self.web.call_args))

    def test_no_automatic_keyword_search(self):
        self.ask.return_value = [{"type": "text", "text": "Need more details."}]
        for question in [
            "What is the storage temperature for mangoes?",
            "Should I refrigerate grapes?",
            "Will rain affect cold storage?",
            "IMD warning? Open-Meteo only.",
        ]:
            self.post(question)
            self.assertEqual(self.ask.call_args.args[1].reference, "only" not in question)
        self.post("Search the web for mango storage")
        self.assertTrue(self.ask.call_args.args[1].reference)
        self.web.assert_not_called()

    def test_gap_after_forecast(self):
        self.ask.side_effect = [
            call(["Delhi"]),
            [
                {
                    "type": "tool_use",
                    "name": "request_reference",
                    "id": "ref",
                    "input": {"kind": "produce", "subject": "mango"},
                }
            ],
            [{"type": "text", "text": "Loading outlook."}],
        ]
        with patch("main.forecast", return_value={"days": [], "current": {}}):
            result = self.post("When to load in Delhi and what temperature do mangoes need in storage?")
        self.assertTrue(self.ask.call_args_list[1].kwargs["step"])
        self.assertEqual(self.web.call_count, 1)
        self.assertIn("Delhi", result["forecasts"])
        self.assertEqual(result["reply"], "Loading outlook.")

    def test_extra_fields_before_search(self):
        second = call(["Delhi"])
        second[0]["input"]["additional_variables"] = ["visibility"]
        thought = {"type": "thinking", "signature": "bound-to-first-request"}
        self.ask.side_effect = [
            [thought, *call(["Delhi"])],
            second,
            [{"type": "text", "text": "Allow extra time."}],
        ]
        with (
            patch("main.forecast", return_value={"days": [], "current": {}}) as load,
            patch("weather_context.private_context", return_value={"visibility": "unavailable"}) as extra,
        ):
            self.assertEqual(self.post("Can we dispatch in Delhi?")["reply"], "Allow extra time.")
        self.assertEqual(load.call_count, 1)
        self.assertEqual(self.ask.call_args.args[2][1]["content"], call(["Delhi"]))
        self.assertEqual(extra.call_count, 1)
        self.web.assert_not_called()
