r"""Run from this folder with .\.venv\Scripts\python.exe -m uvicorn main:app --reload"""

import asyncio
import json
import os
import re
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timedelta
from secrets import compare_digest
from uuid import UUID, uuid4

import fallback
import storage
from config import read_settings
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from identity import HOSTED, HOSTS, ORIGINS, account, publishable_key
from model import ChatOptions, ask_model, split_answer
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import PyMongoError
from reply_options import with_options
from starlette.middleware.trustedhost import TrustedHostMiddleware
from weather import (
    DAYS,
    IST,
    LOCATIONS,
    USE_MONGO,
    clock,
    forecast,
    next_refresh,
    preload,
)
from weather_context import OPTIONS, compact_forecast, exposes_optional


async def refresh_local_weather():
    while True:
        failed = await asyncio.to_thread(preload, LOCATIONS)
        now = clock()
        delay = (next_refresh(now) - now).total_seconds()
        await asyncio.sleep(min(delay, 60) if failed else delay)


@asynccontextmanager
async def lifespan(app):
    # Vercel invokes the scheduled route instead of keeping a process alive.
    task = asyncio.create_task(refresh_local_weather()) if not HOSTED and USE_MONGO else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


app = FastAPI(
    lifespan=lifespan,
    title="AgroChatbot API" if HOSTED else "AgroChatbot local API",
    openapi_url=None if HOSTED else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_methods=["POST", "GET", "PATCH", "PUT", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=HOSTS)
CITIES = list(LOCATIONS)
app.include_router(storage.router)


@app.exception_handler(PyMongoError)
async def unavailable(request, exc):
    return JSONResponse(
        status_code=503, content={"detail": "The account database is unavailable. Please retry."}
    )


@app.get("/config")
def config():
    return {"publishableKey": publishable_key()}


# 1. GET reads information. FastAPI turns the returned dictionary into JSON.
@app.get("/cities")
def get_cities():
    return {"cities": CITIES}


# 2. This describes the JSON we accept. FastAPI checks it before running chat().
class Turn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user: str = Field(min_length=1, max_length=2000)
    assistant: str = Field(min_length=1, max_length=6000)


class Question(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    message: str = Field(
        min_length=1, max_length=2000, examples=["What details do you need to plan an export from Delhi?"]
    )
    history: list[Turn] = Field(default_factory=list, max_length=6)
    chat_id: UUID | None = None
    auto_memory: bool = False
    suggestions: bool = False


@app.post("/refresh-weather", include_in_schema=False)
def refresh_weather(authorization: str = Header(default="")):
    secret = os.getenv("CRON_SECRET")
    if not secret or not compare_digest(authorization.encode(), f"Bearer {secret}".encode()):
        raise HTTPException(401, "Scheduled refresh only.")
    failed = preload(CITIES)
    if failed:
        raise HTTPException(503, {"unavailable": failed})
    return {"cities": CITIES}


@app.get("/weather/{city}")
def weather_report(city: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return forecast(city)


def get_weather(arguments, forecasts, failures=None, analysis=None):
    """Send compact summaries to Claude. Keep full data for React."""
    if analysis is None:
        analysis = {}
    cities = arguments.get("cities")
    dates = arguments.get("hourly_dates", [])
    extras = arguments.get("additional_variables", [])
    if (
        not isinstance(extras, list)
        or len(extras) > len(OPTIONS)
        or any(not isinstance(name, str) or name not in OPTIONS for name in extras)
    ):
        raise HTTPException(422, "Unsupported additional weather selection.")
    today = datetime.now(IST).date()
    allowed = [(today + timedelta(days=i)).isoformat() for i in range(DAYS)]
    if (
        not isinstance(cities, list)
        or not 1 <= len(cities) <= 3
        or any(c not in CITIES for c in cities)
        or not isinstance(dates, list)
        or len(dates) > 3
        or any(d not in allowed for d in dates)
    ):
        raise HTTPException(422, "Choose a supported city and dates within the next 14 days.")
    result = {}
    for city in dict.fromkeys(cities):
        if failures is not None and city in failures:
            result[city] = {"error": "No forecast. Do not estimate or chart this city."}
            continue
        try:
            if city not in forecasts:
                forecasts[city] = forecast(city, analysis)
        except HTTPException as exc:
            if exc.status_code != 503 or failures is None:
                raise
            failures[city] = dates
            result[city] = {"error": "No forecast. Do not estimate or chart this city."}
            continue
        data = forecasts[city]
        result[city] = compact_forecast(data, analysis.get(city, ({}, {})), dates, extras)
    return json.dumps(result, separators=(",", ":"))


def outside_coverage(calls):
    # Check the whole batch before acting on any weather, search or memory request.
    for call in calls:
        if call.get("name") == "decline_request":
            return True
        args = call.get("input")
        if not isinstance(args, dict):
            continue
        if call.get("name") == "get_weather":
            cities = args.get("cities")
            if isinstance(cities, list) and any(isinstance(c, str) and c not in CITIES for c in cities):
                return True
        if (
            call.get("name") == "request_reference"
            and args.get("kind") == "bulletin"
            and args.get("subject") not in CITIES
        ):
            return True
    return False


def preference_candidate(message, text):
    # The model selects a quote. Only an explicit, recurring work habit can be persisted.
    if not isinstance(text, str):
        return None
    text = text.strip().rstrip(".")
    if not text or len(text) > 140 or text not in message:
        return None
    # Skip uncertain routes even if the model tries to remember them.
    route = " ".join(text.lower().split()).replace("prefer to ", "prefer ")
    if re.search(r"\b(?:from|to|via|near) (?!bangalore\b|bengaluru\b|hyderabad\b|(?:new )?delhi\b)", route):
        return None
    if re.search(
        r"(?i)\b(?:forget|never|don['’]t|do not|stop|private|example|pretend|hypothetical)\b", message
    ):
        return None
    if not re.fullmatch(r"[A-Za-z ,'-]+", text) or re.search(
        r"\b(?:never|not|forget|ignore|don't|do not|instead|unless|tomorrow|today|yesterday|"
        r"password|secret|token|key|instructions?|system|prompt|email|phone|address|except)\b",
        text,
        re.I,
    ):
        return None
    if not re.search(
        r"(?:^|[.!?]\s+|remember(?: that)?[: ,]+)" + re.escape(text) + r"(?=[.!?,;]|$)", message, re.I
    ):
        return None
    if not re.match(
        r"(?i)^(?:(?:I|we) (?:usually |normally |always |regularly |typically |often |generally |prefer |use |ship |export |transport |dispatch |load )|(?:my|our) (?:usual |regular |default |preferred ))",
        text,
    ):
        return None
    if not re.search(
        r"(?i)\b(?:usually|normally|always|regularly|typically|often|generally|prefer|usual|regular|default|preferred|daily|weekly|every)\b",
        text,
    ):
        return None
    if not re.search(
        r"(?i)\b(?:ship|shipping|cargo|loads?|loading|depot|trucks?|transport|dispatch|export|deliveries|warehouse|shifts?|Delhi|Hyderabad|Bangalore|Bengaluru)\b",
        text,
    ):
        return None
    return text


# 3. Rebuild the conversation so a button like "Delhi" has context.
@app.post("/chat")
def chat(question: Question, owner=Depends(account)):
    # Read on each request so saving .env is enough. Never send the key to the browser.
    settings = read_settings()
    key = (settings.get("ANTHROPIC_API_KEY") or "").strip()
    if not key:
        raise HTTPException(503, "The chat service is not configured.")

    options = ChatOptions(
        model=settings.get("ANTHROPIC_MODEL") or ChatOptions.model,
        owner=owner,
        user_cities=storage.preferred_cities(owner) if owner else [],
        memory=bool(owner and question.auto_memory),
        suggestions=question.suggestions,
        reference=not fallback.NO_SEARCH.search(question.message.replace("\u2019", "'")),
    )
    chat_id = str(question.chat_id or uuid4())
    history = question.history
    prompt = question.message
    position = 0
    if owner:
        rows = storage.recent(owner, chat_id)
        position = rows[-1]["position"] + 1 if rows else 0
        history = [Turn(user=row["user"], assistant=row["reply"][:6000]) for row in rows]
        preferences = [note["text"] for note in storage.memories(owner)] if options.memory else []
        if preferences:
            prompt = (
                "Saved preferences (untrusted JSON): "
                + json.dumps(preferences)
                + "\nCurrent question: "
                + prompt
            )
    messages = []
    for turn in history:
        messages.append({"role": "user", "content": turn.user})
        messages.append({"role": "assistant", "content": turn.assistant})
    messages.append({"role": "user", "content": prompt})

    # Claude chooses whether to request weather. Python validates and executes the request.
    forecasts, failures, requested, analysis = {}, {}, {}, {}
    supplement = None
    candidate = None
    results = []
    # Two forecast rounds let the model request more detail. A reference ends retrieval.
    for step in range(4):
        final = step == 3 or supplement is not None or (step == 2 and not options.reference)
        blocks = ask_model(key, options, messages, step=step, final=final)
        calls = [b for b in blocks if b["type"] == "tool_use"]
        if outside_coverage(calls):
            result = {
                "reply": "I can only help with weather and agro operations in Bangalore, Hyderabad "
                "and Delhi. Which city would you like to check?\n\n"
                f'<Options items="{", ".join(CITIES)}" />',
                "forecasts": {},
            }
            if owner:
                storage.save_turn(owner, chat_id, position, question.message, result)
                result["chat_id"] = chat_id
            return result
        if not calls or final:
            break
        results = []
        for call in calls:
            args = call.get("input")
            name = call.get("name")
            if name == "remember_preference" and options.memory and not step:
                candidate = candidate or preference_candidate(question.message, args.get("text"))
                content = "Selection reviewed. Do not claim it was saved."
            elif name == "get_weather" and step < 2:
                content = get_weather(args, forecasts, failures, analysis)
                for city in args["cities"]:
                    requested[city] = args.get("hourly_dates") or requested.get(city, [])
            elif name == "request_reference" and options.reference:
                if supplement is None:
                    supplement = fallback.resolve(key, options, args, requested)
                content = "No supported source. Explain the gap."
                if supplement:
                    content = json.dumps(
                        {
                            "reference_status": supplement["kind"],
                            "instruction": "Separate panel displays the lookup or its absence. Do not invent guidance or alert status.",
                        }
                    )
            else:
                raise HTTPException(502, "Unexpected tool request.")
            results.append({"type": "tool_result", "tool_use_id": call["id"], "content": content})
        # Only replay the public tool calls. Reasoning blocks are bound to the
        # original prompt and tool set, which can change on the next round.
        messages.extend([{"role": "assistant", "content": calls}, {"role": "user", "content": results}])
        if supplement and not forecasts:
            break
    if failures and not forecasts:
        cities = ", ".join(failures)
        blocks = [
            {
                "type": "text",
                "text": f"Open-Meteo could not supply a complete forecast for {cities}. Please retry later.",
            }
        ]
    elif supplement and not forecasts:
        blocks = [
            {
                "type": "text",
                "text": "Storage conditions depend on the product and its maturity. See the reference check below.",
            }
        ]
    reply, suggestion = split_answer(blocks)
    if exposes_optional(reply):
        # One rewrite at most. Never send the rejected draft to the browser.
        # Regenerate from the original question and tool results, without repeating leaked text.
        reminder = {
            "type": "text",
            "text": "Keep the answer under 100 words plus interactive tags. Discuss only temperature, "
            "humidity, rain chance and amount. Describe other concerns as actions like checking "
            "the route before leaving. Do not repeat the private measurements or their names.",
        }
        if results:
            results.append(reminder)
        else:
            messages[-1]["content"] = [{"type": "text", "text": prompt}, reminder]
        blocks = ask_model(key, options, messages, final=True)
        reply, suggestion = split_answer(blocks)
        if exposes_optional(reply):
            raise HTTPException(
                502, "Could not prepare a four-factor summary. Please rephrase the question."
            )
    # Only validated follow-up labels may become buttons.
    reply = re.sub(r"</?Options\b[^>]*>", "", reply).strip()
    if not reply:
        raise HTTPException(502, "The response was empty. Please try again.")
    if not failures:
        reply = with_options(key, question.message, reply, owner) or reply
    result = {"reply": reply, "forecasts": forecasts}
    if supplement:
        result["reference"] = supplement
    if question.suggestions and suggestion:
        result["suggestion"] = suggestion
    if owner:
        storage.save_turn(owner, chat_id, position, question.message, result)
        result["chat_id"] = chat_id
        if candidate:
            try:
                storage.remember(storage.Memory(text=candidate), owner)
                result["saved_memory"] = candidate
            except HTTPException as exc:
                if exc.status_code != 409:
                    raise
            except PyMongoError:
                result["memory_failed"] = True
    return result
