"""Run after starting FastAPI. Only --chat makes a potentially billable request."""

import sys

import httpx

base = "http://127.0.0.1:8000"
response = httpx.get(base + "/cities")
print(response.status_code, response.json())

# Deliberately invalid. FastAPI rejects this before it can call Claude.
response = httpx.post(base + "/chat", json={"message": ""})
print(response.status_code, response.json())

if "--chat" in sys.argv:
    question = input("Ask Claude: ")
    response = httpx.post(base + "/chat", json={"message": question}, timeout=45)
    print(response.status_code, response.json())
