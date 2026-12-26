"""One shared MongoDB connection pool per Python process."""

from functools import lru_cache

from config import HOSTED, read_settings
from fastapi import HTTPException
from pymongo import MongoClient


def mongo_uri():
    return read_settings().get("MONGODB_URI")


@lru_cache
def database():
    uri = mongo_uri()
    if not uri:
        raise HTTPException(503, "MongoDB is not configured.")
    db = MongoClient(
        uri,
        serverSelectionTimeoutMS=8000 if HOSTED else 3000,
        timeoutMS=10000 if HOSTED else 6000,
        maxPoolSize=5 if HOSTED else 100,
    ).agrochatbot
    db.turns.create_index([("owner", 1), ("chat", 1), ("position", 1)], unique=True)
    db.memories.create_index([("owner", 1), ("text", 1)], unique=True)
    db.memories.create_index(
        [("owner", 1), ("slot", 1)], unique=True, partialFilterExpression={"slot": {"$exists": True}}
    )
    db.usage.create_index("expires", expireAfterSeconds=0)
    return db
