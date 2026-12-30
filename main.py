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

# Gemini is used ONLY to interpret creative briefs and revision instructions.
# The actual graphic is still composed locally by the Crese Canvas renderer.
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip()
GEMINI_TIMEOUT = max(10, min(60, int(os.getenv("GEMINI_TIMEOUT_SECONDS", "35"))))

DESIGN_FAMILIES = ["church", "story", "flyer", "thumbnail", "business", "logo", "cover", "product", "banner", "poster"]

DESIGN_INTERPRETATION_PROMPT = r"""You are the creative-brief interpreter for Crese, a professional graphic design MAKER. You do not generate images, videos, or finished artwork. You translate a user's natural-language brief into a precise design plan that Crese's own Canvas renderer can execute.

Understand the user's complete intent, including informal wording, typos, long descriptions, implied visual hierarchy, audience, mood, industry, subject, design format, placement instructions, and constraints. Treat the brief as creative direction, not as copy to print. Extract only information the user explicitly wants visible on the artwork. Never print the entire instruction paragraph. Never invent names, dates, addresses, phone numbers, prices, offers, statistics, claims, or event details. If a detail is absent, return an empty string.

Choose one family from: church, story, flyer, thumbnail, business, logo, cover, product, banner, poster. Use the closest supported family. For ordinary event promotions choose flyer or poster; church service/programme choose church; social vertical content choose story; YouTube cover choose thumbnail; invitations/book/podcast/album choose cover; business card choose business; brand mark choose logo; product advertising choose product; web/cover banner choose banner.

Create an art-directed plan: choose a coherent palette with valid six-digit hex colors; specify a style description, mood, visual motif, layout direction, text alignment, image placement, and image search terms. Respect explicit user choices over your own preferences. Use professional contrast and readable hierarchy. If the user supplies photos/logos, plan their placement and do not search for substitute people or logos. If they ask for a specific person or branded subject and no upload exists, do not imply a generic image is that person; put the subject in image_search_terms only if a suitable licensed image can reasonably be found.

Content fields: headline (main title), subtitle, message, address, venue, date, time, contact, price, call_to_action, and small_print. Put exact supplied text in the matching field, preserving spelling and meaning. Do not duplicate one phrase across fields. If the user says a phrase should appear, include it. If they only describe the visual style, do not turn the description into printed copy.

Return ONLY one JSON object with these keys: family, content, palette, style, mood, visual_motif, layout_direction, text_alignment, image_placement, image_search_terms, design_notes, needs_clarification, clarification_question. content must contain exactly the fields listed above, each a string. palette must contain bg, surface, accent, text, muted as hex colors. layout_direction must be one of portrait, landscape, square, centered, asymmetrical, split, editorial. text_alignment must be left, center, or right. image_placement must be one of none, left, right, top, bottom, center, full_bleed, collage, split_panels. image_search_terms is an array of up to 4 short specific search phrases. design_notes is a short string of implementation guidance. needs_clarification is a boolean; clarification_question is a short question only if an essential detail makes the design impossible to interpret, otherwise empty. Never ask about optional preferences when a reasonable design decision can be made."""

DESIGN_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "family": {"type": "STRING", "enum": DESIGN_FAMILIES},
        "content": {"type": "OBJECT", "properties": {k: {"type": "STRING"} for k in ["headline", "subtitle", "message", "address", "venue", "date", "time", "contact", "price", "call_to_action", "small_print"]}, "required": ["headline", "subtitle", "message", "address", "venue", "date", "time", "contact", "price", "call_to_action", "small_print"]},
        "palette": {"type": "OBJECT", "properties": {k: {"type": "STRING"} for k in ["bg", "surface", "accent", "text", "muted"]}, "required": ["bg", "surface", "accent", "text", "muted"]},
        "style": {"type": "STRING"}, "mood": {"type": "STRING"}, "visual_motif": {"type": "STRING"},
        "layout_direction": {"type": "STRING", "enum": ["portrait", "landscape", "square", "centered", "asymmetrical", "split", "editorial"]},
        "text_alignment": {"type": "STRING", "enum": ["left", "center", "right"]},
        "image_placement": {"type": "STRING", "enum": ["none", "left", "right", "top", "bottom", "center", "full_bleed", "collage", "split_panels"]},
        "image_search_terms": {"type": "ARRAY", "items": {"type": "STRING"}},
        "design_notes": {"type": "STRING"}, "needs_clarification": {"type": "BOOLEAN"}, "clarification_question": {"type": "STRING"}
    },
    "required": ["family", "content", "palette", "style", "mood", "visual_motif", "layout_direction", "text_alignment", "image_placement", "image_search_terms", "design_notes", "needs_clarification", "clarification_question"]
}

def _gemini_generate(user_text: str, mode: str, current_design: dict[str, Any] | None = None) -> dict[str, Any]:
    if not GEMINI_API_KEY:
        raise HTTPException(status_code=503, detail="Crese's design interpretation engine is not configured yet. Add GEMINI_API_KEY to the Render backend environment variables and redeploy.")
    if len(user_text) > 4000:
        raise HTTPException(status_code=413, detail="Please keep the design description under 4,000 characters.")

    if mode == "refine":
        task = "Revise the existing design plan according to the user's latest correction. Preserve all existing content and design decisions unless the correction changes them. Interpret the correction in context; do not discard earlier details. Return a complete updated plan using the same JSON schema."
        context = json.dumps(current_design or {}, ensure_ascii=False)[:12000]
        prompt = f"{DESIGN_INTERPRETATION_PROMPT}\n\nTASK: {task}\nCURRENT DESIGN PLAN JSON:\n{context}\n\nUSER'S REVISION INSTRUCTION:\n{user_text}"
    else:
        prompt = f"{DESIGN_INTERPRETATION_PROMPT}\n\nTASK: Interpret this new design brief and create its complete design plan.\nUSER'S DESIGN BRIEF:\n{user_text}"

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
            "responseSchema": DESIGN_RESPONSE_SCHEMA,
            "maxOutputTokens": 1800
        }
    }
    request = URLRequest(
        f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY, "Accept": "application/json"},
        method="POST"
    )
    try:
        with urlopen(request, timeout=GEMINI_TIMEOUT) as response:
            result = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        try:
            detail = json.loads(error.read().decode("utf-8")).get("error", {}).get("message", "")
        except Exception:
            detail = ""
        if error.code in (401, 403):
            raise HTTPException(status_code=502, detail="Gemini rejected the API key. Check that GEMINI_API_KEY is correct and the Gemini API is enabled.")
        if error.code == 429:
            raise HTTPException(status_code=429, detail="Gemini's current usage limit has been reached. Please wait and try again.")
        raise HTTPException(status_code=502, detail=f"Gemini could not interpret this brief. {detail[:260]}")
    except (URLError, TimeoutError, OSError):
        raise HTTPException(status_code=504, detail="The design interpretation service timed out. Please try again.")
    except (ValueError, TypeError):
        raise HTTPException(status_code=502, detail="Gemini returned an unreadable response. Please try again.")

    try:
        parts = result["candidates"][0]["content"]["parts"]
        text = "\n".join(part.get("text", "") for part in parts)
        plan = json.loads(text)
    except (KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(status_code=502, detail="The interpretation service returned an incomplete design plan. Please try again.")

    return _validate_design_plan(plan)

def _validate_design_plan(plan: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(plan, dict):
        raise HTTPException(status_code=502, detail="The design interpretation result was invalid.")
    family = plan.get("family") if plan.get("family") in DESIGN_FAMILIES else "poster"
    content_keys = ["headline", "subtitle", "message", "address", "venue", "date", "time", "contact", "price", "call_to_action", "small_print"]
    source_content = plan.get("content") if isinstance(plan.get("content"), dict) else {}
    content = {key: str(source_content.get(key) or "").strip()[:500] for key in content_keys}
    palette_source = plan.get("palette") if isinstance(plan.get("palette"), dict) else {}
    defaults = {"bg": "#f4efe6", "surface": "#ffffff", "accent": "#7048f5", "text": "#211d2b", "muted": "#777080"}
    palette = {}
    for key, default in defaults.items():
        value = str(palette_source.get(key) or default).strip()
        palette[key] = value if __import__("re").fullmatch(r"#[0-9a-fA-F]{6}", value) else default
    allowed = {"layout_direction": ["portrait", "landscape", "square", "centered", "asymmetrical", "split", "editorial"], "text_alignment": ["left", "center", "right"], "image_placement": ["none", "left", "right", "top", "bottom", "center", "full_bleed", "collage", "split_panels"]}
    clean = {"family": family, "content": content, "palette": palette}
    for key, options in allowed.items():
        value = plan.get(key)
        clean[key] = value if value in options else ("center" if key == "text_alignment" else "none" if key == "image_placement" else "centered")
    for key in ["style", "mood", "visual_motif", "design_notes", "clarification_question"]:
        clean[key] = str(plan.get(key) or "").strip()[:500]
    clean["image_search_terms"] = [str(x).strip()[:90] for x in (plan.get("image_search_terms") or []) if str(x).strip()][:4] if isinstance(plan.get("image_search_terms"), list) else []
    clean["needs_clarification"] = bool(plan.get("needs_clarification", False))
    return clean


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
        "version": "3.0.0"
    }

@app.get("/api/health")
def health():
    return {
        "status": "healthy",
        "application": "Crese Design Maker",
        "generation": "browser-based-programmatic-rendering",
        "image_provider": "Openverse",
        "ai_generation": False,
        "natural_language_interpretation": bool(GEMINI_API_KEY),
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


class InterpretRequest(BaseModel):
    prompt: str = Field(min_length=8, max_length=4000)

class RefineRequest(BaseModel):
    instruction: str = Field(min_length=3, max_length=2000)
    current_design: dict[str, Any] = Field(default_factory=dict)

@app.post("/api/interpret")
def interpret_design(request: InterpretRequest):
    plan = _gemini_generate(request.prompt.strip(), "interpret")
    return {"success": True, "plan": plan, "engine": "gemini-natural-language-interpretation"}

@app.post("/api/refine")
def refine_design(request: RefineRequest):
    plan = _gemini_generate(request.instruction.strip(), "refine", request.current_design)
    return {"success": True, "plan": plan, "engine": "gemini-natural-language-interpretation"}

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
