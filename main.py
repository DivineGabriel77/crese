"""
CRESE — Graphic Design Maker API
No AI and no image-generation services.
Stores browser-rendered design records in SQLite.
"""

import json
import base64
import time
from urllib.parse import urlencode
from urllib.request import Request as URLRequest, urlopen
from urllib.error import HTTPError, URLError
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

DATA_DIR = Path(os.getenv("CRESE_DATA_DIR", "./crese_data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "crese.db"

app = FastAPI(
    title="Crese Design Maker API",
    version="2.4.0",
    description="Storage service for Crese browser-rendered graphic designs."
)

def allowed_origins() -> list[str]:
    raw = os.getenv("FRONTEND_URL", "https://crese.divinecodes9.workers.dev")
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    origins.extend(["http://localhost:5500", "http://127.0.0.1:5500", "http://localhost:8000"])
    return list(dict.fromkeys(origins))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"]
)

def get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH, timeout=20)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA busy_timeout = 20000")
    return connection

def initialize_database() -> None:
    with get_connection() as connection:
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("""
            CREATE TABLE IF NOT EXISTS designs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                design_type TEXT NOT NULL,
                prompt TEXT NOT NULL,
                aspect_ratio TEXT NOT NULL,
                design_data TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        connection.commit()

initialize_database()

# Openverse image search results are cached for 24 hours to reduce repeat requests.
_IMAGE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_IMAGE_CACHE_SECONDS = 24 * 60 * 60

class DesignRecord(BaseModel):
    title: str = Field(default="Untitled design", max_length=200)
    design_type: str = Field(default="Graphic Design", max_length=100)
    prompt: str = Field(default="", max_length=2000)
    aspect_ratio: str = Field(default="landscape", max_length=30)
    design_data: dict[str, Any] = Field(default_factory=dict)

@app.get("/")
def home():
    return {
        "name": "Crese",
        "description": "Graphic Design Maker",
        "status": "online",
        "version": "2.4.0"
    }

@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "application": "Crese Design Maker",
        "generation": "browser-based-programmatic-rendering",
        "image_provider": "Openverse",
        "ai_generation": False,
        "storage": "sqlite"
    }



def _read_remote_image(url: str, max_bytes: int = 5_000_000) -> str | None:
    """Fetch a provider image server-side and return a data URL for Canvas use."""
    if not url or not url.startswith("https://"):
        return None
    request = URLRequest(url, headers={"User-Agent": "CreseGraphicDesignMaker/1.0", "Accept": "image/*"})
    try:
        with urlopen(request, timeout=15) as response:
            content_type = response.headers.get("Content-Type", "image/jpeg").split(";")[0].lower()
            if not content_type.startswith("image/"):
                return None
            raw = response.read(max_bytes + 1)
            if len(raw) > max_bytes:
                return None
        encoded = base64.b64encode(raw).decode("ascii")
        return f"data:{content_type};base64,{encoded}"
    except (HTTPError, URLError, TimeoutError, OSError):
        return None


def _search_openverse(query: str, limit: int) -> list[dict[str, Any]]:
    params = urlencode({
        "q": query, "page_size": min(20, max(3, limit * 3)), "mature": "false",
        "license_type": "commercial,modification"
    })
    request = URLRequest(f"https://api.openverse.org/v1/images/?{params}", headers={"User-Agent": "CreseGraphicDesignMaker/1.0", "Accept": "application/json"})
    try:
        with urlopen(request, timeout=12) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError):
        return []

    results: list[dict[str, Any]] = []
    for hit in payload.get("results", []):
        # Prefer the original image URL for better design quality; fall back to
        # Openverse's thumbnail endpoint when the original cannot be fetched.
        data_url = _read_remote_image(hit.get("url") or "")
        if not data_url:
            data_url = _read_remote_image(hit.get("thumbnail") or "")
        if not data_url:
            continue
        results.append({
            "data_url": data_url,
            "provider": "Openverse",
            "title": hit.get("title") or "Openverse image",
            "creator": hit.get("creator") or "Creator not listed",
            "license": " ".join(filter(None, [hit.get("license", "").upper(), hit.get("license_version", "")] )) or "See source page",
            "license_url": hit.get("license_url") or hit.get("foreign_landing_url"),
            "page_url": hit.get("foreign_landing_url") or hit.get("detail_url") or "https://openverse.org/"
        })
        if len(results) >= limit:
            break
    return results


@app.get("/api/images/search")
def search_images(q: str = Query(..., min_length=2, max_length=90), limit: int = Query(5, ge=1, le=6)):
    """Search Openverse only for openly licensed images used in Crese designs."""
    query = " ".join(q.strip().split())
    if not query:
        raise HTTPException(status_code=400, detail="Enter an image search description.")
    cache_key = f"openverse:{query.casefold()}:{limit}"
    cached = _IMAGE_CACHE.get(cache_key)
    if cached and time.time() - cached[0] < _IMAGE_CACHE_SECONDS:
        return cached[1]
    images = _search_openverse(query, limit)
    result = {
        "success": True,
        "query": query,
        "providers": ["Openverse"],
        "images": images[:limit],
        "message": "" if images else "Openverse found no usable images for that search. Try a more specific subject or upload your own image."
    }
    _IMAGE_CACHE[cache_key] = (time.time(), result)
    return result

@app.post("/api/designs")
def save_design(record: DesignRecord):
    design_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    try:
        serialized = json.dumps(record.design_data, ensure_ascii=False, separators=(",", ":"))
        with get_connection() as connection:
            connection.execute(
                """INSERT INTO designs
                   (id, title, design_type, prompt, aspect_ratio, design_data, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (design_id, record.title, record.design_type, record.prompt,
                 record.aspect_ratio, serialized, created_at)
            )
            connection.commit()
        return {"success": True, "id": design_id, "created_at": created_at}
    except (sqlite3.Error, TypeError, ValueError) as error:
        raise HTTPException(status_code=500, detail="Could not save this design.") from error

@app.get("/api/designs")
def list_designs():
    try:
        with get_connection() as connection:
            rows = connection.execute(
                """SELECT id, title, design_type, prompt, aspect_ratio, created_at
                   FROM designs ORDER BY created_at DESC LIMIT 100"""
            ).fetchall()
        return {"success": True, "designs": [dict(row) for row in rows]}
    except sqlite3.Error as error:
        raise HTTPException(status_code=500, detail="Could not retrieve saved designs.") from error

@app.get("/api/designs/{design_id}")
def get_design(design_id: str):
    try:
        with get_connection() as connection:
            row = connection.execute("SELECT * FROM designs WHERE id = ?", (design_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Design not found.")
        result = dict(row)
        try:
            result["design_data"] = json.loads(result["design_data"])
        except json.JSONDecodeError as error:
            raise HTTPException(status_code=500, detail="Saved design data is invalid.") from error
        return result
    except sqlite3.Error as error:
        raise HTTPException(status_code=500, detail="Could not retrieve this design.") from error

@app.delete("/api/designs/{design_id}")
def delete_design(design_id: str):
    try:
        with get_connection() as connection:
            cursor = connection.execute("DELETE FROM designs WHERE id = ?", (design_id,))
            connection.commit()
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Design not found.")
        return {"success": True, "message": "Design deleted."}
    except sqlite3.Error as error:
        raise HTTPException(status_code=500, detail="Could not delete this design.") from error
