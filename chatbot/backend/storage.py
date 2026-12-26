"""NoSQL examples. Each completed exchange is one document, even for long conversations."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from database import database
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from identity import account
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import DuplicateKeyError
from weather import IST, LOCATIONS, preload

router = APIRouter()


def signed_in(owner=Depends(account)):
    if not owner:
        raise HTTPException(401, "Sign in to access saved data.")
    return owner


# One unit is $0.0000001, so even cached input tokens use integer arithmetic.
DAILY_BUDGET = 10_000_000


def budget_day(owner, now=None):
    now = now or datetime.now(IST)
    reset = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return {"owner": owner, "day": now.date().isoformat(), "currency": "USD"}, reset


def reserve(owner, amount, now=None):
    now = now or datetime.now(IST)
    key, reset = budget_day(owner, now)
    usage = database().usage
    usage.update_one({"_id": key}, {"$setOnInsert": {"expires": reset, "spent": 0}}, upsert=True)
    result = usage.update_one(
        {"_id": key, "spent": {"$lte": DAILY_BUDGET - amount}}, {"$inc": {"spent": amount}}
    )
    if not result.matched_count:
        raise HTTPException(
            429,
            "Insufficient daily budget for this request. Resets at midnight IST.",
            headers={"Retry-After": str(int((reset - now).total_seconds()) + 1)},
        )
    return key


@router.get("/usage")
def usage(owner=Depends(signed_in)):
    key, reset = budget_day(owner)
    row = database().usage.find_one({"_id": key})
    remaining = max(0, DAILY_BUDGET - (row["spent"] if row else 0))
    return {
        "limitUsd": DAILY_BUDGET / 10_000_000,
        "remainingUsd": remaining / 10_000_000,
        "resetsAt": reset.isoformat(),
    }


def recent(owner, chat):
    query = {"owner": owner, "chat": chat}
    rows = (
        database().turns.find(query, {"user": 1, "reply": 1, "position": 1}).sort("position", -1).limit(6)
    )
    return list(reversed(list(rows)))


def save_turn(owner, chat, position, question, result):
    try:
        database().turns.insert_one(
            {
                "owner": owner,
                "chat": chat,
                "position": position,
                "created": datetime.now(UTC),
                "user": question,
                **result,
            }
        )
    except DuplicateKeyError:
        raise HTTPException(
            409, "This chat changed in another window. Reopen it before continuing."
        ) from None


@router.get("/chats")
def chats(owner=Depends(signed_in)):
    return list(
        database().turns.aggregate(
            [
                {"$match": {"owner": owner}},
                {"$sort": {"chat": 1, "position": 1}},
                {
                    "$group": {
                        "_id": "$chat",
                        "title": {"$first": {"$ifNull": ["$title", "$user"]}},
                        "updated": {"$last": "$created"},
                    }
                },
                {"$sort": {"updated": -1}},
                {"$project": {"_id": 0, "id": "$_id", "title": 1}},
            ]
        )
    )


class ChatTitle(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str = Field(min_length=1, max_length=100, pattern=r"^[^\r\n]+$")


@router.patch("/chats/{chat_id}")
def rename(chat_id: UUID, change: ChatTitle, owner=Depends(signed_in)):
    # The title belongs to the first turn, independently of its original message.
    result = database().turns.update_one(
        {"owner": owner, "chat": str(chat_id), "position": 0},
        {"$set": {"title": change.title}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Chat not found.")
    return {"title": change.title}


@router.get("/chats/{chat_id}")
def messages(chat_id: UUID, owner=Depends(signed_in), before: int | None = Query(None, ge=1, le=2**31 - 1)):
    # Full city snapshots are sizeable. Bound each response to the newest 12 matching turns.
    query = {"owner": owner, "chat": str(chat_id)}
    if before is not None:
        query["position"] = {"$lt": before}
    rows = database().turns.find(query).sort("position", -1).limit(12)
    result = []
    for row in reversed(list(rows)):
        result.extend(
            [
                {"author": "user", "text": row["user"], "position": row["position"]},
                {
                    "author": "bot",
                    "text": row["reply"],
                    "forecasts": row["forecasts"],
                    "suggestion": row.get("suggestion", ""),
                    "reference": row.get("reference"),
                },
            ]
        )
    if not result:
        raise HTTPException(404, "Chat not found.")
    return result


class Memory(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    text: str = Field(min_length=1, max_length=240)


@router.get("/memories")
def memories(owner=Depends(signed_in)):
    return [
        {"id": str(row["_id"]), "text": row["text"]}
        for row in database().memories.find({"owner": owner}).sort("_id", -1)
    ]


def remember(note: Memory, owner: str):
    notes = database().memories
    # Older notes have no slot but still count. Concurrent inserts compete for
    # the same first unused slot, so two writers cannot take the last place.
    for _ in range(10):
        current = list(notes.find({"owner": owner}, {"slot": 1, "text": 1}).limit(10))
        if any(row["text"] == note.text for row in current):
            raise HTTPException(409, "Already remembered.")
        if len(current) >= 10:
            break
        taken = {row.get("slot") for row in current}
        slot = next(i for i in range(10) if i not in taken)
        try:
            notes.insert_one({"owner": owner, "slot": slot, "text": note.text})
            return
        except DuplicateKeyError:
            continue
    raise HTTPException(409, "Remove a saved preference before adding another.")


@router.delete("/memories/{note_id}")
def forget(note_id: str, owner=Depends(signed_in)):
    from bson import ObjectId

    if (
        not ObjectId.is_valid(note_id)
        or not database().memories.delete_one({"owner": owner, "_id": ObjectId(note_id)}).deleted_count
    ):
        raise HTTPException(404, "Preference not found.")
    return memories(owner)


class CityPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_cities: list[str] = Field(min_length=1, max_length=3)


def preferred_cities(owner):
    row = database().preferences.find_one({"_id": owner})
    # Older accounts keep their selections until the next Settings save.
    return row.get("user_cities", row.get("cities", [])) if row else []


@router.get("/preferences/cities")
def load_cities(background: BackgroundTasks, owner=Depends(signed_in)):
    cities = preferred_cities(owner)
    if cities:
        background.add_task(preload, cities)
    return {"user_cities": cities}


@router.put("/preferences/cities")
def save_cities(change: CityPreferences, background: BackgroundTasks, owner=Depends(signed_in)):
    cities = change.user_cities
    if len(set(cities)) != len(cities) or any(c not in LOCATIONS for c in cities):
        raise HTTPException(422, "Choose distinct supported cities.")
    database().preferences.update_one(
        {"_id": owner},
        {"$set": {"user_cities": cities}, "$unset": {"cities": ""}},
        upsert=True,
    )
    background.add_task(preload, cities)
    return {"user_cities": cities}
