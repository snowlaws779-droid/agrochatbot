"""Mount the same local FastAPI routes under /api on Vercel."""

import os
import sys
from pathlib import Path

from fastapi import FastAPI

os.environ["AGRO_HOSTED"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from main import app as service

app = FastAPI(openapi_url=None)
app.mount("/api", service)
