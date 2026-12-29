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
    version="2.2.0",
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

# Provider responses are cached for 24 hours, as required by Pixabay API terms.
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
        "version": "2.2.0"
    }

@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "application": "Crese Design Maker",
        "generation": "browser-based-programmatic-rendering",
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


def _search_pixabay(query: str, limit: int) -> list[dict[str, Any]]:
    api_key = os.getenv("PIXABAY_API_KEY", "").strip()
    if not api_key:
        return []
    params = urlencode({
        "key": api_key, "q": query, "image_type": "photo", "safesearch": "true",
        "per_page": min(20, max(3, limit * 3)), "order": "popular"
    })
    request = URLRequest(f"https://pixabay.com/api/?{params}", headers={"User-Agent": "CreseGraphicDesignMaker/1.0"})
    try:
        with urlopen(request, timeout=12) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError):
        return []

    results: list[dict[str, Any]] = []
    for hit in payload.get("hits", []):
        data_url = _read_remote_image(hit.get("webformatURL", ""))
        if not data_url:
            continue
        results.append({
            "data_url": data_url,
            "provider": "Pixabay",
            "title": ", ".join((hit.get("tags") or "Pixabay image").split(", ")[:4]),
            "creator": hit.get("user") or "Pixabay contributor",
            "license": "Pixabay Content License",
            "license_url": "https://pixabay.com/service/license-summary/",
            "page_url": hit.get("pageURL") or "https://pixabay.com/"
        })
        if len(results) >= limit:
            break
    return results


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
        image_url = hit.get("thumbnail") or hit.get("url")
        data_url = _read_remote_image(image_url or "")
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
    """Search Pixabay and Openverse for graphic-design photos. Keys remain server-side."""
    query = " ".join(q.strip().split())
    if not query:
        raise HTTPException(status_code=400, detail="Enter an image search description.")
    cache_key = f"{query.casefold()}:{limit}"
    cached = _IMAGE_CACHE.get(cache_key)
    if cached and time.time() - cached[0] < _IMAGE_CACHE_SECONDS:
        return cached[1]

    # Query both providers; keep Openverse results first, then Pixabay results.
    per_provider = max(1, (limit + 1) // 2)
    openverse_images = _search_openverse(query, per_provider)
    pixabay_images = _search_pixabay(query, per_provider)
    images = openverse_images + pixabay_images

    # If one provider is unavailable or returns too few results, fill from the other.
    if len(images) < limit:
        extra_openverse = _search_openverse(query, limit) if len(openverse_images) < per_provider else []
        extra_pixabay = _search_pixabay(query, limit) if len(pixabay_images) < per_provider else []
        seen = {item["page_url"] for item in images}
        for item in extra_openverse + extra_pixabay:
            if item["page_url"] not in seen:
                images.append(item)
                seen.add(item["page_url"])
            if len(images) >= limit:
                break

    result = {"success": True, "query": query, "providers": ["Openverse", "Pixabay"], "images": images[:limit], "message": "" if images else "No matching images were found. Try a simpler search phrase or add your own image."}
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
