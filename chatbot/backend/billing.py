"""Standard Sonnet 5.6 pricing in tenths of a microdollar, December 2026."""

import json

import httpx
import storage
from fastapi import HTTPException


def cost(usage, model="claude-sonnet-5-6"):
    cache = usage.get("cache_creation") or {}
    tools = usage.get("server_tool_use") or {}
    counts = (
        usage["input_tokens"],
        usage["output_tokens"],
        usage.get("cache_read_input_tokens", 0),
        usage.get("cache_creation_input_tokens", 0),
        cache.get("ephemeral_1h_input_tokens", 0),
        tools.get("web_search_requests", 0),
    )
    if any(type(n) is not int or n < 0 for n in counts):
        raise ValueError("Invalid usage")
    inputs, outputs, reads, writes, hour_writes, searches = counts
    if model == "claude-haiku-5-5":
        # Short, uncached reply choices. Round fractional units up once.
        return inputs + outputs * 5 + (2 * reads + 25 * writes + 15 * hour_writes + 19) // 20
    # One-hour writes are included in total cache writes. Add only the premium.
    return inputs * 20 + outputs * 100 + reads + writes * 25 + hour_writes * 15 + searches * 100_000


def estimate(payload):
    # Conservative allowance for text, tool formatting, and one hosted search.
    # Search result length is unknown before the call, so this is not a billing guarantee.
    size = len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))
    if payload["model"] == "claude-haiku-5-5":
        return size + 1500 + payload["max_tokens"] * 5
    search = any(tool["name"] == "web_search" for tool in payload["tools"])
    return (size + 1500) * 20 + payload["max_tokens"] * 100 + (500_000 if search else 0)


def post(owner, url, **kwargs):
    if not owner:
        return httpx.post(url, **kwargs)
    payload = kwargs["json"]
    if payload["model"] not in ("claude-sonnet-5-6", "claude-haiku-5-5"):
        raise HTTPException(503, "Pricing is not configured for this model.")
    held = estimate(payload)
    key = storage.reserve(owner, held)
    # Keep the hold on ambiguous network failures or missing usage.
    try:
        response = httpx.post(url, **kwargs)
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
        settle(key, held, 0)
        raise
    if response.is_success:
        try:
            actual = cost(response.json()["usage"], payload["model"])
        except (KeyError, ValueError, TypeError, AttributeError):
            raise HTTPException(
                502, "Usage unavailable. The estimated cost is held until midnight IST."
            ) from None
        settle(key, held, actual)
    elif 400 <= response.status_code < 500 and response.status_code != 408:
        settle(key, held, 0)
    return response


def settle(key, held, actual):
    storage.database().usage.update_one({"_id": key}, {"$inc": {"spent": actual - held}})
