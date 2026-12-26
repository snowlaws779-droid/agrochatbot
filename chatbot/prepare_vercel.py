"""Package a clean frontend build and the same Python runtime for Vercel or local use."""

import argparse
import json
import os
import re
from pathlib import Path
from shutil import copy2
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
DIST = ROOT / "frontend" / "dist"
RUNTIME = (
    "main.py",
    "model.py",
    "config.py",
    "database.py",
    "billing.py",
    "fallback.py",
    "identity.py",
    "reply_options.py",
    "storage.py",
    "weather.py",
    "weather_context.py",
    "catalog.generated.json",
)


def frontend_files():
    if not (DIST / "index.html").is_file():
        raise SystemExit("Run npm run build in chatbot/frontend first.")
    yield Path("index.html")
    yield Path("third-party-licenses.md")
    yield Path("font-license.txt")
    for asset in sorted((DIST / "assets").iterdir()):
        if asset.suffix not in {".js", ".css", ".woff2"} or asset.is_symlink():
            raise ValueError(f"Unexpected build asset: {asset.name}")
        yield asset.relative_to(DIST)


def local_package(output):
    template = BACKEND / ".env.example"
    if any(not re.fullmatch(r"[A-Z][A-Z0-9_]*=", line) for line in template.read_text().splitlines()):
        raise ValueError("The example configuration must contain only empty values.")
    with TemporaryDirectory(dir=output.parent) as temp:
        archive = Path(temp) / output.name
        with ZipFile(archive, "w", ZIP_DEFLATED) as package:
            package.write(ROOT / "deployment" / "LOCAL.md", "README.md")
            for name in (*RUNTIME, "requirements.txt", ".env.example"):
                package.write(BACKEND / name, "backend/" + name)
            for asset in frontend_files():
                package.write(DIST / asset, Path("frontend") / asset)
        archive.replace(output)


def vercel_config():
    config = json.loads((ROOT / "deployment" / "vercel.json").read_text())
    current = os.getenv("AGRO_DOMAIN")
    legacy = os.getenv("AGRO_LEGACY_DOMAIN")
    if not legacy:
        del config["redirects"]
    elif not current or current == legacy:
        raise ValueError("A legacy domain requires a different AGRO_DOMAIN.")
    else:
        for rule in config["redirects"]:
            rule["has"][0]["value"] = legacy
            rule["destination"] = f"https://{current}/"
    return config


def stage_vercel(stage):
    """Replace only generated directories. Leave the CLI's project link untouched."""
    stage.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=stage.parent) as temp:
        build = Path(temp)
        for name in ("api", "backend", "public"):
            (build / name).mkdir()
        for name in RUNTIME:
            copy2(BACKEND / name, build / "backend" / name)
        for asset in frontend_files():
            target = build / "public" / asset
            target.parent.mkdir(exist_ok=True)
            copy2(DIST / asset, target)
        copy2(BACKEND / "requirements.txt", build)
        copy2(ROOT / "deployment" / "index.py", build / "api" / "index.py")
        (build / "vercel.json").write_text(json.dumps(vercel_config(), indent=2))
        (build / ".vercelignore").write_text(".env*\n**/.env*\n**/__pycache__/\n*.pyc\n")
        for item in list(build.iterdir()):
            dest = stage / item.name
            if dest.resolve() != stage.resolve() / item.name:
                raise ValueError("Unexpected link in the deployment directory.")
            if dest.is_dir():
                dest.rename(build / ("previous-" + item.name))
            item.replace(dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zip", action="store_true", help="Build the local production ZIP instead")
    if parser.parse_args().zip:
        destination = ROOT.parent / "AgroChatbot-production.zip"
        local_package(destination)
    else:
        destination = (
            Path(os.getenv("LOCALAPPDATA") or Path.home() / ".local" / "share")
            / "AgroChatbot"
            / "vercel-release"
        )
        stage_vercel(destination)
    print(destination)
