"""Read local configuration from the backend folder and hosted settings from the environment."""

import os
from pathlib import Path

from dotenv import dotenv_values

ENV = Path(__file__).with_name(".env")
HOSTED = os.getenv("VERCEL") == "1" or os.getenv("AGRO_HOSTED") == "1"


def read_settings():
    return os.environ if HOSTED else dotenv_values(ENV, interpolate=False)
