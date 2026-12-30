"""
CRESE — Graphic Design Maker API
Uses Gemini only to interpret briefs and design corrections.
Does not generate images or finished artwork; Crese's browser renderer composes the design.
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
    version="3.1.0",
    description="Private brief interpretation and flexible scene-graph composition for Crese graphic designs."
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
GEMINI_TIMEOUT = max(10, min(60, int(os.getenv("GEMINI_TIMEOUT_SECONDS", "45"))))

DESIGN_FAMILIES = ["church", "story", "flyer", "thumbnail", "business", "logo", "cover", "product", "banner", "poster"]

DESIGN_INTERPRETATION_PROMPT = r"""You are the senior creative director and layout planner for Crese, a professional graphic design MAKER. Your task is to understand the user's full natural-language brief and translate it into a detailed, executable scene graph. You do NOT generate images, videos, or finished artwork. Crese's Canvas renderer composes the actual graphic from your scene graph.

Think like an experienced human art director. Understand conversational language, typos, shorthand, mixed instructions, implied hierarchy, target audience, context, design genre, visual references, emotional tone, image placement, spacing, alignment, and practical readability. A brief is creative direction, not copy to print. Extract exact visible copy into content fields. Never print the user's entire instruction paragraph. Never invent names, dates, addresses, phone numbers, prices, offers, statistics, claims, event details, logos, or quotes. Preserve supplied wording faithfully. If information is absent, leave that content field empty.

Create a visually distinctive, publication-quality composition, not a generic template. Think like a senior brand designer: establish one unmistakable focal point, a clear 3-level hierarchy, deliberate negative space, confident alignment, refined type pairing, controlled palette, layered shapes, restrained decoration, and intentional photo crops. Use no more than two type families and three main colours plus neutrals. Give the headline room to breathe; keep supporting copy comfortably readable; never cram every element into the same visual weight. Use large, edge-aware photography when the subject is important, and preserve clean protected zones for text. Match the visual language to the subject: premium editorial, modern corporate, beauty/fashion, food/product, church programme, music, education, sport, celebration, technology, community event, invitation, publication, or other described context. Explicit user directions override your taste unless they make the design unreadable.

SCENE GRAPH RULES:
- Return 7 to 22 scene elements in deliberate back-to-front order whenever the brief contains enough content. Build a deliberate background, photo focal area, text hierarchy and a few restrained accents rather than placing isolated text over a blank gradient. Coordinates x, y, w, h are normalized fractions from 0 to 1, relative to the full canvas. Keep elements inside the canvas, with comfortable safe margins.
- Use type=text for every text object. For exact content fields, set content_key to the matching key and text to an empty string. Allowed content_key values: headline, subtitle, message, address, venue, date, time, contact, price, call_to_action, small_print. Use content_key='' only for short decorative labels or exact literal copy explicitly requested by the user. Do not invent marketing copy or filler such as FEATURED, WATCH NOW, or YOUR BRAND.
- Use type=photo for a photographic region. image_index is a zero-based image slot. When uploaded_image_count is greater than zero, prioritise the user's uploaded images and plan them in the requested positions. Do not replace an uploaded person, product, logo, or venue with a generic stock image. When no uploads exist, image_index=0 may reserve a subject image slot for Openverse; provide precise image_search_terms. Do not create photo slots for abstract concepts that are better represented by shapes.
- Use type=shape for decorative geometry, panels, frames, badges, circles, lines, arches, and accents. Use type=line for rules and dividers. Keep decoration subordinate to the content.
- font_size is a fraction of the shorter canvas side: usually 0.018 to 0.14. Headline can be larger. font_family is sans, serif, display, or mono. font_weight is 400, 500, 600, 700, 800, or 900. max_lines is 1 to 6. letter_spacing is subtle, usually between -0.5 and 1.5. Use uppercase only when visually appropriate.
- Use valid six-digit hex colors for color and stroke. Use opacity between 0 and 1. Use image_index=-1 when not applicable. Use shape values rectangle, rounded, circle, ellipse, pill, diamond, arch, frame, or line.
- A photo should not cover essential text. Keep text contrast high. Avoid collisions and overfilling. Design for the requested aspect ratio. When the user gives no ratio, infer a suitable one from the design type.
- For uploaded images, place important people/products with generous crop space. Do not add fabricated labels or identities.

Choose family from: church, story, flyer, thumbnail, business, logo, cover, product, banner, poster. Use the closest supported family; the scene graph, not the family template, defines the actual composition.

Content fields: headline, subtitle, message, address, venue, date, time, contact, price, call_to_action, small_print. Put exact supplied text in the matching field, preserving spelling and meaning. Do not duplicate one phrase across fields.

Return ONLY JSON matching the supplied schema. palette keys are bg, surface, accent, text, muted. layout_direction is portrait, landscape, square, centered, asymmetrical, split, or editorial. text_alignment is left, center, or right. image_placement is none, left, right, top, bottom, center, full_bleed, collage, or split_panels. image_search_terms is up to 4 specific image search phrases. design_notes briefly describe the art direction. needs_clarification is true only if an essential ambiguity prevents a reasonable design; otherwise make a thoughtful design decision."""

SCENE_ELEMENT_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "type": {"type": "STRING", "enum": ["text", "photo", "shape", "line"]},
        "x": {"type": "NUMBER"}, "y": {"type": "NUMBER"},
        "w": {"type": "NUMBER"}, "h": {"type": "NUMBER"},
        "text": {"type": "STRING"}, "content_key": {"type": "STRING", "enum": ["", "headline", "subtitle", "message", "address", "venue", "date", "time", "contact", "price", "call_to_action", "small_print"]},
        "color": {"type": "STRING"}, "stroke": {"type": "STRING"},
        "font_family": {"type": "STRING", "enum": ["sans", "serif", "display", "mono"]},
        "font_weight": {"type": "STRING", "enum": ["400", "500", "600", "700", "800", "900"]},
        "font_size": {"type": "NUMBER"}, "letter_spacing": {"type": "NUMBER"}, "align": {"type": "STRING", "enum": ["left", "center", "right"]},
        "vertical_align": {"type": "STRING", "enum": ["top", "middle", "bottom"]},
        "shape": {"type": "STRING", "enum": ["rectangle", "rounded", "circle", "ellipse", "pill", "diamond", "arch", "frame", "line"]},
        "radius": {"type": "NUMBER"}, "image_index": {"type": "INTEGER"},
        "opacity": {"type": "NUMBER"}, "stroke_width": {"type": "NUMBER"},
        "max_lines": {"type": "INTEGER"}, "text_transform": {"type": "STRING", "enum": ["none", "uppercase"]},
        "shadow": {"type": "BOOLEAN"}
    },
    "required": ["type", "x", "y", "w", "h", "text", "content_key", "color", "stroke", "font_family", "font_weight", "font_size", "letter_spacing", "align", "vertical_align", "shape", "radius", "image_index", "opacity", "stroke_width", "max_lines", "text_transform", "shadow"]
}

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
        "scene": {"type": "ARRAY", "items": SCENE_ELEMENT_SCHEMA},
        "design_notes": {"type": "STRING"}, "needs_clarification": {"type": "BOOLEAN"}, "clarification_question": {"type": "STRING"}
    },
    "required": ["family", "content", "palette", "style", "mood", "visual_motif", "layout_direction", "text_alignment", "image_placement", "image_search_terms", "scene", "design_notes", "needs_clarification", "clarification_question"]
}

def _gemini_generate(user_text: str, mode: str, current_design: dict[str, Any] | None = None, uploaded_image_count: int = 0, aspect_ratio: str = "auto") -> dict[str, Any]:
    if not GEMINI_API_KEY:
        raise HTTPException(status_code=503, detail="Crese's design interpretation engine is not configured yet. Add GEMINI_API_KEY to the Render backend environment variables and redeploy.")
    if len(user_text) > 4000:
        raise HTTPException(status_code=413, detail="Please keep the design description under 4,000 characters.")

    client_context = f"\n\nCANVAS CONTEXT: requested aspect ratio={aspect_ratio}; user-uploaded image count={max(0, min(6, uploaded_image_count))}."
    if mode == "refine":
        task = "Revise the existing design plan according to the user's latest correction. Preserve all existing content and design decisions unless the correction changes them. Interpret the correction in context; do not discard earlier details. Return a complete updated plan using the same JSON schema."
        context = json.dumps(current_design or {}, ensure_ascii=False)[:12000]
        prompt = f"{DESIGN_INTERPRETATION_PROMPT}{client_context}\n\nTASK: {task}\nCURRENT DESIGN PLAN JSON:\n{context}\n\nUSER'S REVISION INSTRUCTION:\n{user_text}"
    else:
        prompt = f"{DESIGN_INTERPRETATION_PROMPT}{client_context}\n\nTASK: Interpret this new design brief and create its complete design plan.\nUSER'S DESIGN BRIEF:\n{user_text}"

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.25,
            "responseMimeType": "application/json",
            "responseSchema": DESIGN_RESPONSE_SCHEMA,
            "maxOutputTokens": 5500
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
    # Sanitize a flexible, normalized scene graph. It is intentionally declarative:
    # new compositions can be described without adding a new hard-coded template.
    clean_scene = []
    allowed_types = {"text", "photo", "shape", "line"}
    allowed_shapes = {"rectangle", "rounded", "circle", "ellipse", "pill", "diamond", "arch", "frame", "line"}
    allowed_keys = {"", *content_keys}
    for item in (plan.get("scene") or [])[:22] if isinstance(plan.get("scene"), list) else []:
        if not isinstance(item, dict) or item.get("type") not in allowed_types:
            continue
        def num(name, default, low, high):
            try: value = float(item.get(name, default))
            except (TypeError, ValueError): value = default
            return max(low, min(high, value))
        content_key = str(item.get("content_key") or "")
        if content_key not in allowed_keys: content_key = ""
        color = str(item.get("color") or "#ffffff")
        stroke = str(item.get("stroke") or "")
        if not __import__("re").fullmatch(r"#[0-9a-fA-F]{6}", color): color = "#ffffff"
        if not __import__("re").fullmatch(r"#[0-9a-fA-F]{6}", stroke): stroke = ""
        shape = item.get("shape") if item.get("shape") in allowed_shapes else "rectangle"
        font_family = item.get("font_family") if item.get("font_family") in {"sans", "serif", "display", "mono"} else "sans"
        align = item.get("align") if item.get("align") in {"left", "center", "right"} else "left"
        vertical = item.get("vertical_align") if item.get("vertical_align") in {"top", "middle", "bottom"} else "top"
        weight = str(item.get("font_weight") or "600")
        if weight not in {"400", "500", "600", "700", "800", "900"}: weight = "600"
        transform = item.get("text_transform") if item.get("text_transform") in {"none", "uppercase"} else "none"
        try: image_index = int(item.get("image_index", -1))
        except (TypeError, ValueError): image_index = -1
        clean_scene.append({
            "type": item["type"], "x": num("x", .1, 0, 1), "y": num("y", .1, 0, 1),
            "w": num("w", .8, .01, 1), "h": num("h", .1, .01, 1),
            "text": str(item.get("text") or "")[:500], "content_key": content_key,
            "color": color, "stroke": stroke, "font_family": font_family, "font_weight": weight,
            "font_size": num("font_size", .03, .008, .2), "letter_spacing": num("letter_spacing", 0, -1, 8), "align": align, "vertical_align": vertical,
            "shape": shape, "radius": num("radius", .02, 0, .2), "image_index": max(-1, min(5, image_index)),
            "opacity": num("opacity", 1, 0, 1), "stroke_width": num("stroke_width", .002, 0, .03),
            "max_lines": int(num("max_lines", 3, 1, 6)), "text_transform": transform,
            "shadow": bool(item.get("shadow", False))
        })
    clean["scene"] = clean_scene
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
        "version": "3.1.0"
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
        "scene_graph_composition": True,
        "gemini_model": GEMINI_MODEL if GEMINI_API_KEY else None,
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
    uploaded_image_count: int = Field(default=0, ge=0, le=6)
    aspect_ratio: str = Field(default="auto", max_length=30)

class RefineRequest(BaseModel):
    instruction: str = Field(min_length=3, max_length=2000)
    current_design: dict[str, Any] = Field(default_factory=dict)
    uploaded_image_count: int = Field(default=0, ge=0, le=6)
    aspect_ratio: str = Field(default="auto", max_length=30)

@app.post("/api/interpret")
def interpret_design(request: InterpretRequest):
    plan = _gemini_generate(request.prompt.strip(), "interpret", uploaded_image_count=request.uploaded_image_count, aspect_ratio=request.aspect_ratio)
    return {"success": True, "plan": plan, "engine": "gemini-natural-language-interpretation"}

@app.post("/api/refine")
def refine_design(request: RefineRequest):
    plan = _gemini_generate(request.instruction.strip(), "refine", request.current_design, request.uploaded_image_count, request.aspect_ratio)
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
