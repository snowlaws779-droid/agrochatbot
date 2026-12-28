import json
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

import httpx
import main
import model
import weather
from fastapi.testclient import TestClient


class WeatherTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("weather.USE_MONGO", False))
        self.enterContext(patch("main.with_options", side_effect=lambda key, message, reply, owner: reply))
        self.enterContext(patch("identity.publishable_key", return_value=""))
        weather._cache.clear()
        weather._retry_after.clear()
        self.addCleanup(weather._retry_after.clear)
        self.addCleanup(weather._cache.clear)
        self.client = TestClient(main.app)
        now = datetime(2026, 12, 26, 9, 0, tzinfo=weather.IST)
        self.clock = self.enterContext(patch("weather.clock", return_value=now))
        calendar = self.enterContext(patch("main.datetime", wraps=datetime))
        calendar.now.return_value = now
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        row = dict(
            temperature_2m=24, relative_humidity_2m=65, precipitation_probability=40, rain=1, showers=0.5
        )
        hourly = {k: [v] * 337 for k, v in row.items()}
        hourly["time"] = [(start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(337)]
        self.data = {"current": dict(row, time=now.strftime("%Y-%m-%dT%H:%M")), "hourly": hourly}
        self.request = httpx.Request("GET", weather.URL)

    @patch("weather.httpx.get")
    def test_retry_cache_and_totals(self, get):
        get.side_effect = [
            httpx.ConnectError("offline"),
            httpx.Response(200, json=self.data, request=self.request),
        ]
        self.assertEqual(self.client.get("/weather/Mumbai").status_code, 422)
        result = self.client.get("/weather/Delhi").json()
        self.assertEqual(result["days"][0]["rainMm"], 36)
        self.assertEqual(len(result["days"]), 14)
        self.assertEqual(self.client.get("/weather/Delhi").json(), result)
        self.assertEqual(get.call_count, 2)
        self.assertEqual(get.call_args.args[0], "https://api.open-meteo.com/v1/forecast")

    @patch("weather.httpx.get")
    def test_midnight_rain_belongs_to_the_day_that_ended(self, get):
        hourly = self.data["hourly"]
        for key in ("rain", "showers", "precipitation_probability"):
            hourly[key] = [0] * 337
        hourly["rain"][0] = 14  # Yesterday, 23:00 to midnight.
        hourly["rain"][24] = 10
        hourly["precipitation_probability"][24] = 90
        hourly["showers"][-1] = 3
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        reports = {}
        tool = json.loads(main.get_weather({"cities": ["Delhi"]}, reports))["Delhi"]
        days = reports["Delhi"]["days"]
        self.assertEqual(sum(len(day["hours"]) for day in days), 336)
        self.assertEqual([day["rainMm"] for day in days[:2]], [10, 0])
        self.assertEqual(days[0]["rainChancePercent"], 90)
        self.assertEqual(days[1]["hours"][0]["rainMm"], 10)
        self.assertEqual(days[-1]["rainMm"], 3)
        self.assertEqual(tool["daily"][0][-3:], [90, 10, 0])
        self.assertEqual(tool["daily"][-1][-2:], [0, 3])

    @patch("weather.httpx.get")
    def test_incomplete_forecast_never_uses_demo(self, get):
        self.data["hourly"]["rain"][9] = None
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        self.assertEqual(self.client.get("/weather/Delhi").status_code, 503)
        self.assertFalse(weather._cache)

    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"})
    @patch("main.ask_model")
    @patch("weather.httpx.get")
    def test_tool(self, get, ask, settings):
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        day = self.data["current"]["time"][:10]
        ask.side_effect = [
            [
                dict(
                    type="tool_use",
                    name="get_weather",
                    id="abc",
                    input={"cities": ["Delhi"], "hourly_dates": [day]},
                )
            ],
            [dict(type="text", text="24 degrees")],
        ]
        result = self.client.post("/chat", json={"message": "Delhi today?"}).json()
        self.assertEqual(result["forecasts"]["Delhi"]["days"][0]["hours"][9]["temperatureC"], 24)
        self.assertIn("[9,24,65,40,1,0.5]", ask.call_args.args[2][-1]["content"][0]["content"])

    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"})
    @patch("main.ask_model")
    @patch("weather.httpx.get")
    def test_optional_data_is_private(self, get, ask, settings):
        date = self.data["current"]["time"][:10]
        self.data["hourly"].update(visibility=[12345] * 337, cloud_cover=[77] * 337)
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        request = dict(cities=["Delhi"], hourly_dates=[date], additional_variables=["visibility"])
        ask.side_effect = [
            [dict(type="tool_use", name="get_weather", id="abc", input=request)],
            [dict(type="text", text='<Options items="Visibility 12345 m" />')],
            [dict(type="text", text='Check the route.\n<WeatherNow city="Delhi" />')],
        ]
        response = self.client.post("/chat", json={"message": "Should my truck leave now?"})
        self.assertEqual(response.status_code, 200)
        self.assertIn("12345", ask.call_args.args[2][2]["content"][0]["content"])
        self.assertNotIn("12345", response.text)
        self.assertNotIn("visibility", response.text.lower())
        self.assertIn("WeatherNow", response.text)
        self.assertNotIn("cloud_cover", ask.call_args.args[2][2]["content"][0]["content"])
        self.assertEqual(get.call_count, 1)
        self.assertEqual(get.call_args.kwargs["params"]["hourly"], weather.ALL_FIELDS)
        self.assertEqual(len(set(weather.ALL_FIELDS.split(","))), 15)
        with patch("weather.httpx.get", side_effect=AssertionError):
            main.get_weather(request, {})
        self.assertNotIn("private_context", self.client.get("/weather/Delhi").text)

    @patch("weather.httpx.get")
    def test_all_optional_fields_from_one_cached_forecast(self, get):
        names = list(weather.OPTIONS)
        self.assertEqual(len(names), 10)
        for name, (_, _, low, high) in weather.OPTIONS.items():
            self.data["hourly"][name] = [(low + high) / 2] * 337
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        request = {"cities": ["Delhi"]}
        base = json.loads(main.get_weather(request, {}))["Delhi"]
        self.assertNotIn("private_context", base)
        date = base["daily"][0][0]
        request["additional_variables"] = names
        daily = json.loads(main.get_weather(request, {}))["Delhi"]
        self.assertEqual(daily["daily"], base["daily"])
        request["hourly_dates"] = [date]
        public = {}
        hourly = json.loads(main.get_weather(request, public))["Delhi"]
        self.assertEqual(public["Delhi"], self.client.get("/weather/Delhi").json())
        self.assertEqual(set(public["Delhi"]["days"][0]["hours"][0]), {
            "hour", "temperatureC", "humidityPercent", "rainChancePercent", "rainMm"
        })
        self.assertEqual(hourly["hourly"][date][0], [0, 24, 65, 40, 1, 0.5])
        for name in names:
            value = self.data["hourly"][name][0]
            self.assertEqual(daily["private_context"][name]["daily_min_max"][date], [value, value])
            self.assertEqual(hourly["private_context"][name]["hourly_00_to_23"][date], [value] * 24)
        self.assertEqual(get.call_count, 1)
        schema = model.WEATHER_TOOL["input_schema"]["properties"]["additional_variables"]
        self.assertEqual(schema["maxItems"], len(names))
        self.assertCountEqual(schema["items"]["enum"], names)

    @patch("weather.httpx.get")
    def test_optional_unavailable(self, get):
        self.data["hourly"]["visibility"] = [5]
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        public = {}
        data = main.get_weather(dict(cities=["Delhi"], additional_variables=["visibility"]), public)
        self.assertIn('"visibility":"unavailable"', data)
        self.assertEqual(len(public["Delhi"]["days"]), 14)

    @patch("weather.httpx.get")
    def test_shared_preload(self, get):
        get.return_value = httpx.Response(200, json=self.data, request=self.request)
        with ThreadPoolExecutor(12) as pool:
            list(pool.map(weather.preload, [["Delhi"]] * 12))
        self.assertEqual(get.call_count, 1)
        self.clock.return_value += timedelta(minutes=14, seconds=59)
        weather.preload(["Delhi", "Bangalore"])
        self.assertEqual(get.call_count, 2)
        self.clock.return_value += timedelta(seconds=1)
        weather.forecast("Delhi")
        weather.preload(["Delhi", "Bangalore"])
        self.assertEqual(get.call_count, 4)  # Both cities crossed the same quarter hour.

    def test_reading_age_and_midnight(self):
        now = self.clock.return_value.replace(hour=21, minute=26)
        self.data["current"]["time"] = "2026-12-26T21:15"
        report = weather.parse("Delhi", self.data, now)
        self.assertEqual(report["expiresAt"], "2026-12-26T21:30:00+05:30")
        self.data["current"]["time"] = "2026-12-26T20:57"
        self.assertEqual(weather.parse("Delhi", self.data, now)["expiresAt"], "2026-12-26T21:27:00+05:30")
        for invalid in ["2026-12-26T20:56", "2026-12-26T21:45"]:
            self.data["current"]["time"] = invalid
            with self.assertRaises(ValueError):
                weather.parse("Delhi", self.data, now)
        self.assertEqual(
            weather.next_refresh(now.replace(hour=23, minute=59)).isoformat(), "2026-12-27T00:00:00+05:30"
        )

    @patch("main.preload", return_value=[])
    def test_schedule_is_private(self, preload):
        path = "/refresh-weather"
        with patch.dict(os.environ, CRON_SECRET=""):
            self.assertEqual(self.client.post(path).status_code, 401)
        with patch.dict(os.environ, CRON_SECRET="test-only"):
            self.assertEqual(
                self.client.post(path, headers={"Authorization": "Bearer wrong"}).status_code, 401
            )
            preload.assert_not_called()
            headers = {"Authorization": "Bearer test-only"}
            self.assertEqual(self.client.post(path, headers=headers).status_code, 200)
            preload.assert_called_once_with(list(weather.LOCATIONS))
            preload.return_value = ["Delhi"]
            self.assertEqual(self.client.post(path, headers=headers).status_code, 503)

    @unittest.skipUnless(os.getenv("RUN_MONGO_TESTS") == "1", "Requires local MongoDB")
    @patch("weather.httpx.get")
    def test_mongo_workers_share_snapshot_and_failure_cooldown(self, get):
        collection = weather.database()["test_weather_" + uuid4().hex]
        self.addCleanup(collection.drop)
        self.data["hourly"]["visibility"] = [12345] * 337
        get.return_value = httpx.Response(200, json=self.data, request=self.request)

        def read(_):
            # Bypass the process lock to simulate independent workers.
            return weather.shared_snapshot("Delhi", collection)

        with ThreadPoolExecutor(12) as pool:
            rows = list(pool.map(read, range(12)))
        self.assertEqual(get.call_count, 1)
        self.assertEqual(collection.count_documents({}), 1)
        self.assertTrue(all(r["report"] == rows[0]["report"] for r in rows))
        self.assertEqual(len(rows[0]["extras"]["visibility"]), 336)
        self.assertNotIn("visibility", str(rows[0]["report"]))
        self.clock.return_value += timedelta(minutes=15)
        get.side_effect = httpx.ConnectError("offline")
        for _ in range(2):
            with self.assertRaises(main.HTTPException) as problem:
                read(0)
            self.assertEqual(problem.exception.status_code, 503)
        self.assertEqual(get.call_count, 3)
        self.clock.return_value += timedelta(seconds=21)
        get.side_effect = None
        self.assertNotEqual(read(0)["report"]["fetchedAt"], rows[0]["report"]["fetchedAt"])
        self.assertEqual(get.call_count, 4)

    @unittest.skipUnless(os.getenv("RUN_MONGO_TESTS") == "1", "Requires local MongoDB")
    def test_expired_lease_and_late_writer(self):
        collection = weather.database()["test_weather_" + uuid4().hex]
        self.addCleanup(collection.drop)
        now = self.clock.return_value.timestamp()
        collection.insert_one({"_id": "Delhi", "leaseUntil": now - 1, "revision": "abandoned"})

        def slow_fetch(city):
            collection.replace_one(
                {"_id": city}, {"version": 2, "revision": "winner", "validUntil": now + 900}
            )
            return {"report": "late", "validUntil": now + 900}

        with patch("weather.fetch", side_effect=slow_fetch):
            self.assertEqual(weather.shared_snapshot("Delhi", collection)["revision"], "winner")

    @patch("weather.httpx.get")
    def test_optional_rejected(self, get):
        get.side_effect = [
            httpx.Response(400, request=self.request),
            httpx.Response(200, json=self.data, request=self.request),
        ]
        self.assertEqual(len(weather.forecast("Delhi")["days"]), 14)
        self.assertEqual(
            [call.kwargs["params"]["hourly"] for call in get.call_args_list],
            [weather.ALL_FIELDS, weather.FIELDS],
        )

    def test_unknown_extra(self):
        with self.assertRaises(main.HTTPException):
            main.get_weather(dict(cities=["Delhi"], additional_variables=["unknown"]), {})

    @patch("main.read_settings", return_value={"ANTHROPIC_API_KEY": "fake"})
    @patch("main.ask_model", return_value=[dict(type="text", text="Gusts 24 km/h")])
    def test_repeated_leak(self, ask, settings):
        response = self.client.post("/chat", json={"message": "Weather?"})
        self.assertEqual(response.status_code, 502)
        self.assertNotIn("Gusts", response.text)
        self.assertEqual(ask.call_count, 2)
