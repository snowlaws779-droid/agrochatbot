"""Open-Meteo is the only weather provider. Keep location and units under server control."""

from datetime import datetime, timedelta, timezone
from math import isfinite
from threading import Lock
from time import monotonic, sleep
from uuid import uuid4

import httpx
from config import HOSTED
from database import database, mongo_uri
from fastapi import HTTPException
from pymongo.errors import DuplicateKeyError, PyMongoError
from weather_context import OPTIONS

IST = timezone(timedelta(hours=5, minutes=30))
LOCATIONS = {"Bangalore": (12.9716, 77.5946), "Hyderabad": (17.385, 78.4867), "Delhi": (28.6139, 77.209)}
URL = "https://api.open-meteo.com/v1/forecast"
FIELDS = "temperature_2m,relative_humidity_2m,precipitation_probability,rain,showers"
DAYS = 14
HOURS = DAYS * 24
ALL_FIELDS = ",".join([FIELDS, *OPTIONS])
INTERVAL_MINUTES = 15
MAX_CONDITIONS_AGE = timedelta(minutes=30)
# Only the unsigned, database-free local demo uses a process-local cache.
USE_MONGO = HOSTED or bool(mongo_uri())
_cache = {}
_locks = {city: Lock() for city in LOCATIONS}
_retry_after = {}


def number(value, low=-100, high=100):
    if type(value) not in (int, float) or not isfinite(value) or not low <= value <= high:
        raise ValueError("Missing or invalid forecast")
    return value


def readings(data):
    return {
        "temperatureC": number(data["temperature_2m"]),
        "humidityPercent": number(data["relative_humidity_2m"], 0),
        "rainChancePercent": number(data["precipitation_probability"], 0),
        "rainMm": round(number(data["rain"], 0, 2000) + number(data["showers"], 0, 2000), 2),
    }


def clock():
    return datetime.now(IST)


def next_refresh(now):
    start = now.replace(minute=now.minute - now.minute % INTERVAL_MINUTES, second=0, microsecond=0)
    return start + timedelta(minutes=INTERVAL_MINUTES)


def parse(city, data, now):
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    current = data["current"]
    observed = datetime.fromisoformat(current["time"]).replace(tzinfo=IST)
    if not timedelta(0) <= now - observed < MAX_CONDITIONS_AGE:
        raise ValueError("Stale conditions")
    hourly = data["hourly"]
    # A rain value at 00:00 covers the last hour of the previous day.
    # Request the closing midnight too, but keep 24 hourly timestamps per date.
    rows = []
    for index in range(HOURS + 1):
        expected = start + timedelta(hours=index)
        if hourly["time"][index] != expected.strftime("%Y-%m-%dT%H:%M"):
            raise ValueError("Wrong time")
        values = {field: hourly[field][index] for field in FIELDS.split(",")}
        rows.append({"hour": expected.hour, **readings(values)})
    days = []
    for offset in range(0, HOURS, 24):
        hours = rows[offset : offset + 24]
        rain_hours = rows[offset + 1 : offset + 25]
        days.append(
            {
                "date": hourly["time"][offset][:10],
                "hours": hours,
                "minTemperatureC": min(h["temperatureC"] for h in hours),
                "maxTemperatureC": max(h["temperatureC"] for h in hours),
                "humidityPercent": round(sum(h["humidityPercent"] for h in hours) / 24),
                "rainChancePercent": max(h["rainChancePercent"] for h in rain_hours),
                "rainMm": round(sum(h["rainMm"] for h in rain_hours), 2),
            }
        )
    return {
        "city": city,
        "days": days,
        "current": {"time": current["time"], **readings(current)},
        "fetchedAt": now.isoformat(timespec="seconds"),
        "expiresAt": min(next_refresh(now), observed + MAX_CONDITIONS_AGE).isoformat(),
    }


def unavailable(city):
    return HTTPException(503, f"Open-Meteo data for {city} is unavailable or incomplete. Try again later.")


def fetch(city):
    lat, lon = LOCATIONS[city]
    start = clock().date()
    params = {
        "latitude": lat,
        "longitude": lon,
        "start_hour": f"{start}T00:00",
        "end_hour": f"{start + timedelta(days=DAYS)}T00:00",
        "timezone": "Asia/Kolkata",
        "current": FIELDS,
        "hourly": ALL_FIELDS,
    }
    for attempt in range(2):
        try:
            response = httpx.get(URL, params=params, timeout=5)
            # Some locations/models may reject an optional field. Recover core data alone.
            if response.status_code in (400, 422) and not attempt:
                params = {**params, "hourly": FIELDS}
                continue
            response.raise_for_status()
            payload = response.json()
            result = parse(city, payload, clock())
            break
        except (httpx.HTTPError, KeyError, IndexError, ValueError, TypeError, AttributeError) as error:
            if not attempt and (
                isinstance(error, httpx.TransportError)
                or isinstance(error, httpx.HTTPStatusError)
                and error.response.status_code >= 500
            ):
                continue
            raise unavailable(city) from None
    hourly = payload["hourly"]
    extras = {
        name: hourly[name][:HOURS]
        for name in OPTIONS
        if isinstance(hourly.get(name), list) and len(hourly[name]) >= HOURS
    }
    # Keep the two original rainfall fields available only to the model.
    amounts = {k: hourly[k] for k in ("rain", "showers")}
    amounts["current"] = {k + "Mm": payload["current"][k] for k in ("rain", "showers")}
    return {
        "version": 2,
        "report": result,
        "extras": extras,
        "amounts": amounts,
        "validUntil": datetime.fromisoformat(result["expiresAt"]).timestamp(),
    }


def shared_snapshot(city, collection):
    # All workers use the unique _id index. Only the current lease owner can publish.
    deadline = monotonic() + 12
    while True:
        row = collection.find_one({"_id": city})
        now = clock().timestamp()
        if row and row.get("validUntil", 0) > now and row.get("version") == 2:
            return row
        if row and row.get("retryAfter", 0) > now:
            raise unavailable(city)
        if not row or row.get("leaseUntil", 0) <= now:
            lease = uuid4().hex
            # Compare the revision we read to avoid replacing a concurrent refresh.
            selector = {"_id": city, "revision": row.get("revision") if row else None}
            try:
                claim = collection.update_one(
                    selector,
                    {
                        "$set": {
                            "revision": lease,
                            "leaseUntil": now + 30,
                        }
                    },
                    upsert=row is None,
                )
            except DuplicateKeyError:
                continue  # A different instance created the first document.
            if not claim.matched_count and claim.upserted_id is None:
                continue
            owner = {"_id": city, "revision": lease}
            try:
                snapshot = fetch(city)
            except HTTPException:
                collection.update_one(
                    owner,
                    {
                        "$set": {"retryAfter": clock().timestamp() + 20, "revision": uuid4().hex},
                        "$unset": {"leaseUntil": ""},
                    },
                )
                raise
            # A slow response must never overwrite a newer owner's data.
            stored = collection.replace_one(owner, {**snapshot, "revision": uuid4().hex})
            if stored.matched_count and snapshot["validUntil"] > clock().timestamp():
                return snapshot
        if monotonic() >= deadline:
            raise unavailable(city)
        sleep(0.2)


def local_snapshot(city):
    now = clock().timestamp()
    cached = _cache.get(city)
    if cached and cached["validUntil"] > now:
        return cached
    if _retry_after.get(city, 0) > now:
        raise unavailable(city)
    try:
        _cache[city] = fetch(city)
    except HTTPException:
        _retry_after[city] = clock().timestamp() + 20
        raise
    return _cache[city]


def forecast(city, analysis=None):
    if city not in LOCATIONS:
        raise HTTPException(422, "Choose Bangalore, Hyderabad or Delhi.")
    with _locks[city]:
        try:
            row = shared_snapshot(city, database().weather_cache) if USE_MONGO else local_snapshot(city)
        except PyMongoError:
            raise HTTPException(503, "The shared forecast cache is unavailable.") from None
        # Keep private context paired with this exact report for both tool rounds.
        if analysis is not None:
            analysis[city] = row["extras"], row["amounts"]
        return row["report"]


def preload(cities):
    failed = []
    for city in cities:
        try:
            forecast(city)
        except HTTPException:
            failed.append(city)
    return failed
