"""Only a verified Clerk session can select an account in MongoDB."""

import base64
import os
import re
from functools import lru_cache

import jwt
from config import HOSTED, read_settings
from fastapi import Header, HTTPException

ORIGINS = [f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 4173)]
HOSTS = ["localhost", "127.0.0.1", "testserver"]


def hosted_hosts(settings):
    # Open tabs still use the old origin for both API requests and Clerk sessions.
    names = ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL", "AGRO_DOMAIN", "AGRO_LEGACY_DOMAIN")
    return [settings[name] for name in names if settings.get(name)]


if HOSTED:
    HOSTS = hosted_hosts(os.environ)
    ORIGINS = ["https://" + host for host in HOSTS]


def publishable_key():
    settings = read_settings()
    key = (settings.get("CLERK_PUBLISHABLE_KEY") or "").strip()
    if HOSTED and not key:
        raise HTTPException(503, "Sign-in is not configured.")
    if key and not re.fullmatch(r"pk_(test|live)_[A-Za-z0-9_=-]+", key):
        raise HTTPException(503, "Check the Clerk publishable key in backend/.env.")
    return key


@lru_cache(maxsize=2)
def verifier(key):
    # Derive the trusted Clerk frontend domain from server configuration, never from a request.
    domain = base64.urlsafe_b64decode(key.split("_", 2)[2] + "===").decode("ascii")
    if not re.fullmatch(r"[a-zA-Z0-9.-]+\$", domain):
        raise ValueError("Invalid Clerk domain")
    issuer = "https://" + domain[:-1]
    return issuer, jwt.PyJWKClient(issuer + "/.well-known/jwks.json", timeout=5)


def account(authorization: str = Header(default="")):
    key = publishable_key()
    if not key and not authorization:
        return None  # Existing local, unsaved prototype only.
    if not key or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in to continue.")
    token = authorization[7:]
    try:
        issuer, keys = verifier(key)
        signing_key = keys.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            issuer=issuer,
            options={"require": ["sub", "iss", "exp", "iat", "nbf", "azp", "sid"]},
        )
        if claims["azp"] not in ORIGINS or claims.get("sts") == "pending" or not claims["sub"]:
            raise ValueError("Invalid session")
        return issuer + "/" + claims["sub"]
    except (jwt.PyJWTError, ValueError, TypeError, KeyError):
        raise HTTPException(401, "Invalid or expired session. Sign in again.") from None
