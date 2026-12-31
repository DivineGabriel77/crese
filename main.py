"""
CRESE — Graphic Design Maker API
Gemini interprets briefs and correction requests into a validated scene graph.
Crese's browser Canvas renders the actual artwork; this API does not generate images.
Openverse supplies openly licensed optional photos. Design records are stored in SQLite.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import re
import sqlite3
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request as URLRequest, urlopen

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# -----------------------------------------------------------------------------
# Configuration
# -----------------------------------------------------------------------------

APP_VERSION = "3.2.0"
DATA_DIR = Path(os.getenv("CRESE_DATA_DIR", "./crese_data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "crese.db"

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.8-flash").strip()
GEMINI_TIMEOUT = max(10, min(60, int(os.getenv("GEMINI_TIMEOUT_SECONDS", "45"))))
GEMINI_MAX_OUTPUT_TOKENS = max(2048, min(8192, int(os.getenv("GEMINI_MAX_OUTPUT_TOKENS", "6500"))))

IMAGE_CACHE_SECONDS = 24 * 60 * 60
IMAGE_MAX_BYTES = 3_000_000
IMAGE_CACHE_MAX_BYTES = 48_000_000
DESIGN_MAX_BYTES = 12_000_000

logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper())
logger = logging.getLogger("crese.api")

app = FastAPI(
    title="Crese Design Maker API",
    version=APP_VERSION,
    description="Natural-language design planning, Openverse image search, and design storage for Crese.",
)


def allowed_origins() -> list[str]:
    raw = os.getenv("FRONTEND_URL", "https://crese.divinecodes9.workers.dev")
    origins = [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
    origins.extend([
        "http://localhost:5500",
        "http://127.0.0.1:5500",
        "http://localhost:8000",
    ])
    return list(dict.fromkeys(origins))


app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


# -----------------------------------------------------------------------------
# SQLite storage
# -----------------------------------------------------------------------------


def get_connection() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH, timeout=25)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA busy_timeout = 25000")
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
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_designs_created_at ON designs(created_at DESC)"
        )
        connection.commit()


initialize_database()


# -----------------------------------------------------------------------------
# Openverse cache and image retrieval
# -----------------------------------------------------------------------------

_IMAGE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_IMAGE_CACHE_LOCK = threading.Lock()


def _read_remote_image(url: str, max_bytes: int = IMAGE_MAX_BYTES) -> str | None:
    """Fetch a provider image and return a bounded data URL for browser Canvas."""
    if not url or not url.startswith("https://"):
        return None

    request = URLRequest(
        url,
        headers={
            "User-Agent": "CreseGraphicDesignMaker/3.2 (+https://crese.divinecodes9.workers.dev)",
            "Accept": "image/jpeg,image/png,image/webp,image/avif,*/*;q=0.5",
        },
    )
    try:
        with urlopen(request, timeout=9) as response:
            content_type = response.headers.get("Content-Type", "image/jpeg").split(";")[0].lower()
            if content_type not in {"image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"}:
                return None
            raw = response.read(max_bytes + 1)
            if not raw or len(raw) > max_bytes:
                return None
        encoded = base64.b64encode(raw).decode("ascii")
        return f"data:{content_type};base64,{encoded}"
    except (HTTPError, URLError, TimeoutError, OSError, ValueError):
        return None


def _search_openverse(query: str, limit: int) -> list[dict[str, Any]]:
    params = urlencode({
        "q": query,
        "page_size": min(24, max(6, limit * 4)),
        "mature": "false",
        "license_type": "commercial,modification",
    })
    request = URLRequest(
        f"https://api.openverse.org/v1/images/?{params}",
        headers={
            "User-Agent": "CreseGraphicDesignMaker/3.2",
            "Accept": "application/json",
        },
    )

    try:
        with urlopen(request, timeout=12) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        logger.warning("Openverse returned HTTP %s", error.code)
        return []
    except (URLError, TimeoutError, OSError, ValueError) as error:
        logger.warning("Openverse search failed: %s", error)
        return []

    results: list[dict[str, Any]] = []
    for hit in payload.get("results", []):
        # Original files are preferred for sharper layouts; oversized originals
        # are rejected and the smaller thumbnail is tried as a fallback.
        data_url = _read_remote_image(hit.get("url") or "")
        if not data_url:
            data_url = _read_remote_image(hit.get("thumbnail") or "")
        if not data_url:
            continue

        license_code = str(hit.get("license") or "").upper()
        license_version = str(hit.get("license_version") or "")
        results.append({
            "data_url": data_url,
            "provider": "Openverse",
            "title": str(hit.get("title") or "Openverse image")[:240],
            "creator": str(hit.get("creator") or "Creator not listed")[:180],
            "license": " ".join(part for part in (license_code, license_version) if part) or "See source page",
            "license_url": hit.get("license_url") or hit.get("foreign_landing_url"),
            "page_url": hit.get("foreign_landing_url") or hit.get("detail_url") or "https://openverse.org/",
        })
        if len(results) >= limit:
            break

    return results


# -----------------------------------------------------------------------------
# Gemini design interpretation
# -----------------------------------------------------------------------------

DESIGN_FAMILIES = [
    "church", "story", "flyer", "thumbnail", "business", "logo",
    "cover", "product", "banner", "poster",
]
CONTENT_KEYS = [
    "headline", "subtitle", "message", "address", "venue", "date",
    "time", "contact", "price", "call_to_action", "small_print",
]

DESIGN_INTERPRETATION_PROMPT = r"""You are the senior creative director and layout planner for Crese, a professional graphic design MAKER. Understand the user's full natural-language brief and translate it into a detailed, executable scene graph. You do NOT generate images, videos, or finished artwork. Crese's browser Canvas renderer composes the actual graphic from your plan.

THINK LIKE AN EXPERIENCED HUMAN DESIGNER. Understand conversational language, typos, shorthand, implied hierarchy, target audience, context, design genre, visual references, emotional tone, image placement, spacing, alignment, practical readability, and the intended use of the graphic. A brief is creative direction, not copy to print. Extract only the actual words intended to appear on the design into content fields. Never print the user's instruction paragraph. Never invent names, dates, addresses, phone numbers, prices, offers, statistics, claims, event details, logos, or quotes. Preserve supplied wording faithfully. If information is absent, leave its content field empty.

ART DIRECTION: Create a distinctive, publication-quality composition, not a generic template. Establish one unmistakable focal point, a clear three-level type hierarchy, deliberate negative space, confident alignment, refined type pairing, controlled palette, layered shapes, and intentional photo crops. Use no more than two type families and three main colours plus neutrals. Give the headline room to breathe; supporting copy must remain comfortably readable. Match the visual language to the subject: premium editorial, modern corporate, beauty/fashion, food/product, church programme, music, education, sport, celebration, technology, community event, invitation, publication, or another described context. Explicit user directions override your taste unless they make the design unreadable.

SCENE GRAPH RULES:
- Return 8 to 22 scene elements in deliberate back-to-front order when the brief has enough content. Include an intentional background, focal photo or graphic treatment, text hierarchy, and a few restrained accents. Do not add empty decorative objects merely to reach a count.
- Coordinates x, y, w, h are normalized fractions from 0 to 1. Keep elements within the canvas and leave safe margins. Ensure x+w and y+h do not exceed 1.
- Use type=text for every text object. For exact content fields, set content_key to the matching key and text to an empty string. Allowed content_key values: headline, subtitle, message, address, venue, date, time, contact, price, call_to_action, small_print. Use content_key='' only for a short decorative label or exact literal copy explicitly requested by the user. Never invent filler such as FEATURED, WATCH NOW, or YOUR BRAND.
- Use type=photo for a photographic region. image_index is a zero-based image slot. If uploaded images exist, prioritise them and plan their positions. Never replace an uploaded person, product, logo, or venue with generic stock. If no uploads exist, image_index=0 may reserve a subject image slot for Openverse; provide precise image_search_terms. Do not create photo slots for abstract concepts better represented by shapes.
- Use type=shape for panels, frames, badges, circles, lines, arches, and accents. Use type=line for dividers. Keep decoration subordinate to content.
- font_size is a fraction of the shorter canvas side, usually 0.018 to 0.14; headline may be larger. font_family is sans, serif, display, or mono. font_weight is 400, 500, 600, 700, 800, or 900. max_lines is 1 to 6. letter_spacing is subtle, usually -0.5 to 1.5. Use uppercase only when appropriate.
- Use valid six-digit hex colours. Use opacity from 0 to 1. Use image_index=-1 when not applicable. Shapes: rectangle, rounded, circle, ellipse, pill, diamond, arch, frame, line.
- A photo must not cover essential text. Keep contrast high. Avoid collisions and overfilling. Design for the requested aspect ratio. When no ratio is specified, infer one from the design type.
- Use uploaded photos deliberately. Preserve people and products with generous crop space. Do not add fabricated identities or labels.

Choose family from: church, story, flyer, thumbnail, business, logo, cover, product, banner, poster. The scene graph defines the composition; family is descriptive only.

Content fields: headline, subtitle, message, address, venue, date, time, contact, price, call_to_action, small_print. Put exact supplied wording in the matching field. Do not duplicate one phrase across fields.

Return ONLY JSON matching the supplied schema. palette keys: bg, surface, accent, text, muted. layout_direction: portrait, landscape, square, centered, asymmetrical, split, editorial. text_alignment: left, center, right. image_placement: none, left, right, top, bottom, center, full_bleed, collage, split_panels. image_search_terms: up to four precise search phrases. design_notes: concise art direction. needs_clarification should be true only when an essential ambiguity prevents a reasonable design; otherwise make a thoughtful design decision."""

SCENE_ELEMENT_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "type": {"type": "STRING", "enum": ["text", "photo", "shape", "line"]},
        "x": {"type": "NUMBER"}, "y": {"type": "NUMBER"},
        "w": {"type": "NUMBER"}, "h": {"type": "NUMBER"},
        "text": {"type": "STRING"},
        "content_key": {"type": "STRING", "enum": ["", *CONTENT_KEYS]},
        "color": {"type": "STRING"}, "stroke": {"type": "STRING"},
        "font_family": {"type": "STRING", "enum": ["sans", "serif", "display", "mono"]},
        "font_weight": {"type": "STRING", "enum": ["400", "500", "600", "700", "800", "900"]},
        "font_size": {"type": "NUMBER"}, "letter_spacing": {"type": "NUMBER"},
        "align": {"type": "STRING", "enum": ["left", "center", "right"]},
        "vertical_align": {"type": "STRING", "enum": ["top", "middle", "bottom"]},
        "shape": {"type": "STRING", "enum": ["rectangle", "rounded", "circle", "ellipse", "pill", "diamond", "arch", "frame", "line"]},
        "radius": {"type": "NUMBER"}, "image_index": {"type": "INTEGER"},
        "opacity": {"type": "NUMBER"}, "stroke_width": {"type": "NUMBER"},
        "max_lines": {"type": "INTEGER"}, "text_transform": {"type": "STRING", "enum": ["none", "uppercase"]},
        "shadow": {"type": "BOOLEAN"},
    },
    "required": [
        "type", "x", "y", "w", "h", "text", "content_key", "color", "stroke",
        "font_family", "font_weight", "font_size", "letter_spacing", "align",
        "vertical_align", "shape", "radius", "image_index", "opacity",
        "stroke_width", "max_lines", "text_transform", "shadow",
    ],
}

DESIGN_RESPONSE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "family": {"type": "STRING", "enum": DESIGN_FAMILIES},
        "content": {
            "type": "OBJECT",
            "properties": {key: {"type": "STRING"} for key in CONTENT_KEYS},
            "required": CONTENT_KEYS,
        },
        "palette": {
            "type": "OBJECT",
            "properties": {key: {"type": "STRING"} for key in ["bg", "surface", "accent", "text", "muted"]},
            "required": ["bg", "surface", "accent", "text", "muted"],
        },
        "style": {"type": "STRING"}, "mood": {"type": "STRING"},
        "visual_motif": {"type": "STRING"},
        "layout_direction": {"type": "STRING", "enum": ["portrait", "landscape", "square", "centered", "asymmetrical", "split", "editorial"]},
        "text_alignment": {"type": "STRING", "enum": ["left", "center", "right"]},
        "image_placement": {"type": "STRING", "enum": ["none", "left", "right", "top", "bottom", "center", "full_bleed", "collage", "split_panels"]},
        "image_search_terms": {"type": "ARRAY", "items": {"type": "STRING"}},
        "scene": {"type": "ARRAY", "items": SCENE_ELEMENT_SCHEMA},
        "design_notes": {"type": "STRING"},
        "needs_clarification": {"type": "BOOLEAN"},
        "clarification_question": {"type": "STRING"},
    },
    "required": [
        "family", "content", "palette", "style", "mood", "visual_motif",
        "layout_direction", "text_alignment", "image_placement", "image_search_terms",
        "scene", "design_notes", "needs_clarification", "clarification_question",
    ],
}


def _http_error_message(error: HTTPError) -> str:
    try:
        body = json.loads(error.read().decode("utf-8"))
        return str(body.get("error", {}).get("message", ""))
    except Exception:
        return ""


def _gemini_generate(
    user_text: str,
    mode: str,
    current_design: dict[str, Any] | None = None,
    uploaded_image_count: int = 0,
    aspect_ratio: str = "auto",
) -> dict[str, Any]:
    if not GEMINI_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Crese's design interpretation engine is not configured. Add GEMINI_API_KEY to the Render environment variables and redeploy.",
        )
    if len(user_text) > 4000:
        raise HTTPException(status_code=413, detail="Please keep the design description under 4,000 characters.")

    safe_ratio = aspect_ratio if aspect_ratio in {"auto", "landscape", "portrait", "square", "story", "16:9", "1:1", "9:16"} else "auto"
    image_count = max(0, min(6, int(uploaded_image_count)))
    client_context = f"\n\nCANVAS CONTEXT: requested aspect ratio={safe_ratio}; user-uploaded image count={image_count}."

    if mode == "refine":
        task = (
            "Revise the existing design plan according to the latest correction. Preserve all existing "
            "content and design decisions unless the correction changes them. Interpret the correction "
            "in context; do not discard earlier details. Return a complete updated plan in the same schema."
        )
        context = json.dumps(current_design or {}, ensure_ascii=False, separators=(",", ":"))[:14000]
        prompt = (
            f"{DESIGN_INTERPRETATION_PROMPT}{client_context}\n\nTASK: {task}\n"
            f"CURRENT DESIGN PLAN JSON:\n{context}\n\nUSER'S REVISION INSTRUCTION:\n{user_text}"
        )
    else:
        prompt = (
            f"{DESIGN_INTERPRETATION_PROMPT}{client_context}\n\n"
            "TASK: Interpret this new design brief and create its complete design plan.\n"
            f"USER'S DESIGN BRIEF:\n{user_text}"
        )

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "temperature": 0.35,
            "responseMimeType": "application/json",
            "responseSchema": DESIGN_RESPONSE_SCHEMA,
            "maxOutputTokens": GEMINI_MAX_OUTPUT_TOKENS,
        },
    }
    request = URLRequest(
        f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_MODEL}:generateContent",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": GEMINI_API_KEY,
            "Accept": "application/json",
        },
        method="POST",
    )

    try:
        with urlopen(request, timeout=GEMINI_TIMEOUT) as response:
            result = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        detail = _http_error_message(error)
        logger.warning("Gemini API returned HTTP %s: %s", error.code, detail[:300])
        if error.code in (400, 404):
            raise HTTPException(
                status_code=502,
                detail=(
                    "Gemini could not use the configured model. Check GEMINI_MODEL in Render; "
                    "the model name may not be available to your API key."
                ),
            )
        if error.code in (401, 403):
            raise HTTPException(status_code=502, detail="Gemini rejected the API key. Check GEMINI_API_KEY and enable the Gemini API.")
        if error.code == 429:
            raise HTTPException(status_code=429, detail="Gemini's current usage limit has been reached. Please wait and try again.")
        if error.code >= 500:
            raise HTTPException(status_code=502, detail="Gemini is temporarily unavailable. Please try again shortly.")
        raise HTTPException(status_code=502, detail=f"Gemini could not interpret this brief. {detail[:220]}")
    except (URLError, TimeoutError, OSError):
        raise HTTPException(status_code=504, detail="The design interpretation service timed out. Please try again.")
    except (ValueError, TypeError):
        raise HTTPException(status_code=502, detail="Gemini returned an unreadable response. Please try again.")

    try:
        candidate = result["candidates"][0]
        parts = candidate["content"]["parts"]
        response_text = "\n".join(part.get("text", "") for part in parts if isinstance(part, dict))
        if not response_text.strip():
            raise ValueError("Empty Gemini response")
        plan = json.loads(response_text)
    except (KeyError, IndexError, TypeError, ValueError):
        finish_reason = ""
        try:
            finish_reason = str(result.get("candidates", [{}])[0].get("finishReason", ""))
        except Exception:
            pass
        logger.warning("Gemini response did not contain a complete JSON plan; finishReason=%s", finish_reason)
        raise HTTPException(status_code=502, detail="Crese received an incomplete design plan. Please try a shorter or clearer description.")

    return _validate_design_plan(plan)


def _validate_design_plan(plan: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(plan, dict):
        raise HTTPException(status_code=502, detail="The design interpretation result was invalid.")

    family = plan.get("family") if plan.get("family") in DESIGN_FAMILIES else "poster"
    source_content = plan.get("content") if isinstance(plan.get("content"), dict) else {}
    content = {key: str(source_content.get(key) or "").strip()[:500] for key in CONTENT_KEYS}

    palette_source = plan.get("palette") if isinstance(plan.get("palette"), dict) else {}
    palette_defaults = {
        "bg": "#f4efe6", "surface": "#ffffff", "accent": "#7048f5",
        "text": "#211d2b", "muted": "#777080",
    }
    palette: dict[str, str] = {}
    for key, default in palette_defaults.items():
        value = str(palette_source.get(key) or default).strip()
        palette[key] = value if re.fullmatch(r"#[0-9a-fA-F]{6}", value) else default

    allowed = {
        "layout_direction": {"portrait", "landscape", "square", "centered", "asymmetrical", "split", "editorial"},
        "text_alignment": {"left", "center", "right"},
        "image_placement": {"none", "left", "right", "top", "bottom", "center", "full_bleed", "collage", "split_panels"},
    }
    clean: dict[str, Any] = {"family": family, "content": content, "palette": palette}
    for key, choices in allowed.items():
        value = plan.get(key)
        default = "center" if key == "text_alignment" else "none" if key == "image_placement" else "centered"
        clean[key] = value if value in choices else default

    for key in ["style", "mood", "visual_motif", "design_notes", "clarification_question"]:
        clean[key] = str(plan.get(key) or "").strip()[:500]

    terms = plan.get("image_search_terms")
    clean["image_search_terms"] = [str(term).strip()[:90] for term in terms if str(term).strip()][:4] if isinstance(terms, list) else []
    clean["needs_clarification"] = bool(plan.get("needs_clarification", False))

    # Sanitize the declarative scene graph and prevent elements overflowing canvas bounds.
    clean_scene: list[dict[str, Any]] = []
    allowed_types = {"text", "photo", "shape", "line"}
    allowed_shapes = {"rectangle", "rounded", "circle", "ellipse", "pill", "diamond", "arch", "frame", "line"}
    allowed_content_keys = {"", *CONTENT_KEYS}

    def number(item: dict[str, Any], name: str, default: float, low: float, high: float) -> float:
        try:
            value = float(item.get(name, default))
        except (TypeError, ValueError):
            value = default
        if not (value == value and abs(value) != float("inf")):
            value = default
        return max(low, min(high, value))

    raw_scene = plan.get("scene") if isinstance(plan.get("scene"), list) else []
    for item in raw_scene[:22]:
        if not isinstance(item, dict) or item.get("type") not in allowed_types:
            continue

        x = number(item, "x", 0.08, 0, 0.98)
        y = number(item, "y", 0.08, 0, 0.98)
        w = number(item, "w", 0.84, 0.01, 1.0 - x)
        h = number(item, "h", 0.12, 0.01, 1.0 - y)

        content_key = str(item.get("content_key") or "")
        if content_key not in allowed_content_keys:
            content_key = ""
        color = str(item.get("color") or "#ffffff")
        stroke = str(item.get("stroke") or "")
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            color = "#ffffff"
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", stroke):
            stroke = ""

        shape = item.get("shape") if item.get("shape") in allowed_shapes else "rectangle"
        font_family = item.get("font_family") if item.get("font_family") in {"sans", "serif", "display", "mono"} else "sans"
        align = item.get("align") if item.get("align") in {"left", "center", "right"} else "left"
        vertical = item.get("vertical_align") if item.get("vertical_align") in {"top", "middle", "bottom"} else "top"
        weight = str(item.get("font_weight") or "600")
        if weight not in {"400", "500", "600", "700", "800", "900"}:
            weight = "600"
        transform = item.get("text_transform") if item.get("text_transform") in {"none", "uppercase"} else "none"
        try:
            image_index = int(item.get("image_index", -1))
        except (TypeError, ValueError):
            image_index = -1

        clean_scene.append({
            "type": item["type"], "x": x, "y": y, "w": w, "h": h,
            "text": str(item.get("text") or "")[:500], "content_key": content_key,
            "color": color, "stroke": stroke, "font_family": font_family, "font_weight": weight,
            "font_size": number(item, "font_size", 0.03, 0.008, 0.2),
            "letter_spacing": number(item, "letter_spacing", 0, -1, 8),
            "align": align, "vertical_align": vertical, "shape": shape,
            "radius": number(item, "radius", 0.02, 0, 0.2),
            "image_index": max(-1, min(5, image_index)),
            "opacity": number(item, "opacity", 1, 0, 1),
            "stroke_width": number(item, "stroke_width", 0.002, 0, 0.03),
            "max_lines": int(number(item, "max_lines", 3, 1, 6)),
            "text_transform": transform,
            "shadow": bool(item.get("shadow", False)),
        })

    clean["scene"] = clean_scene
    return clean


# -----------------------------------------------------------------------------
# API request models
# -----------------------------------------------------------------------------

class DesignRecord(BaseModel):
    title: str = Field(default="Untitled design", max_length=200)
    design_type: str = Field(default="Graphic Design", max_length=100)
    prompt: str = Field(default="", max_length=2000)
    aspect_ratio: str = Field(default="landscape", max_length=30)
    design_data: dict[str, Any] = Field(default_factory=dict)


class InterpretRequest(BaseModel):
    prompt: str = Field(min_length=8, max_length=4000)
    uploaded_image_count: int = Field(default=0, ge=0, le=6)
    aspect_ratio: str = Field(default="auto", max_length=30)


class RefineRequest(BaseModel):
    instruction: str = Field(min_length=3, max_length=2000)
    current_design: dict[str, Any] = Field(default_factory=dict)
    uploaded_image_count: int = Field(default=0, ge=0, le=6)
    aspect_ratio: str = Field(default="auto", max_length=30)


# -----------------------------------------------------------------------------
# Routes
# -----------------------------------------------------------------------------

@app.get("/")
def home() -> dict[str, Any]:
    return {
        "name": "Crese",
        "description": "Graphic Design Maker",
        "status": "online",
        "version": APP_VERSION,
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "healthy",
        "application": "Crese Design Maker",
        "version": APP_VERSION,
        "generation": "browser-based-programmatic-rendering",
        "image_provider": "Openverse",
        "ai_image_generation": False,
        "natural_language_interpretation": bool(GEMINI_API_KEY),
        "scene_graph_composition": True,
        "gemini_model": GEMINI_MODEL if GEMINI_API_KEY else None,
        "storage": "sqlite",
    }


@app.get("/api/images/search")
def search_images(
    q: str = Query(..., min_length=2, max_length=90),
    limit: int = Query(5, ge=1, le=6),
) -> dict[str, Any]:
    """Search Openverse for openly licensed images suitable for Crese designs."""
    query = " ".join(q.strip().split())
    if not query:
        raise HTTPException(status_code=400, detail="Enter an image search description.")

    cache_key = f"openverse:{query.casefold()}:{limit}"
    now = time.time()
    with _IMAGE_CACHE_LOCK:
        cached = _IMAGE_CACHE.get(cache_key)
        if cached and now - cached[0] < IMAGE_CACHE_SECONDS:
            return cached[1]
        if cached:
            _IMAGE_CACHE.pop(cache_key, None)

    images = _search_openverse(query, limit)
    result = {
        "success": True,
        "query": query,
        "providers": ["Openverse"],
        "images": images[:limit],
        "message": "" if images else "Openverse found no usable images. Try a more specific subject or upload your own image.",
    }
    with _IMAGE_CACHE_LOCK:
        _IMAGE_CACHE[cache_key] = (time.time(), result)
        # Bound cache by approximate payload size as data URLs can be large.
        def cache_size() -> int:
            total = 0
            for _, cached_result in _IMAGE_CACHE.values():
                for cached_image in cached_result.get("images", []):
                    total += len(cached_image.get("data_url", ""))
            return total

        while _IMAGE_CACHE and cache_size() > IMAGE_CACHE_MAX_BYTES:
            oldest_key = min(_IMAGE_CACHE, key=lambda key: _IMAGE_CACHE[key][0])
            _IMAGE_CACHE.pop(oldest_key, None)
    return result


@app.post("/api/interpret")
def interpret_design(request: InterpretRequest) -> dict[str, Any]:
    plan = _gemini_generate(
        request.prompt.strip(),
        "interpret",
        uploaded_image_count=request.uploaded_image_count,
        aspect_ratio=request.aspect_ratio,
    )
    return {"success": True, "plan": plan, "engine": "gemini-natural-language-interpretation", "version": APP_VERSION}


@app.post("/api/refine")
def refine_design(request: RefineRequest) -> dict[str, Any]:
    plan = _gemini_generate(
        request.instruction.strip(),
        "refine",
        request.current_design,
        request.uploaded_image_count,
        request.aspect_ratio,
    )
    return {"success": True, "plan": plan, "engine": "gemini-natural-language-interpretation", "version": APP_VERSION}


@app.post("/api/designs")
def save_design(record: DesignRecord) -> dict[str, Any]:
    design_id = str(uuid.uuid4())
    created_at = datetime.now(timezone.utc).isoformat()
    try:
        serialized = json.dumps(record.design_data, ensure_ascii=False, separators=(",", ":"))
        if len(serialized.encode("utf-8")) > DESIGN_MAX_BYTES:
            raise HTTPException(status_code=413, detail="This design record is too large to sync. The browser copy is still available.")
        with get_connection() as connection:
            connection.execute(
                """INSERT INTO designs
                   (id, title, design_type, prompt, aspect_ratio, design_data, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (design_id, record.title, record.design_type, record.prompt,
                 record.aspect_ratio, serialized, created_at),
            )
            connection.commit()
        return {"success": True, "id": design_id, "created_at": created_at}
    except HTTPException:
        raise
    except (sqlite3.Error, TypeError, ValueError) as error:
        logger.exception("Could not save design")
        raise HTTPException(status_code=500, detail="Could not save this design.") from error


@app.get("/api/designs")
def list_designs() -> dict[str, Any]:
    try:
        with get_connection() as connection:
            rows = connection.execute(
                """SELECT id, title, design_type, prompt, aspect_ratio, created_at
                   FROM designs ORDER BY created_at DESC LIMIT 100"""
            ).fetchall()
        return {"success": True, "designs": [dict(row) for row in rows]}
    except sqlite3.Error as error:
        logger.exception("Could not list designs")
        raise HTTPException(status_code=500, detail="Could not retrieve saved designs.") from error


@app.get("/api/designs/{design_id}")
def get_design(design_id: str) -> dict[str, Any]:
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
    except HTTPException:
        raise
    except sqlite3.Error as error:
        logger.exception("Could not retrieve design")
        raise HTTPException(status_code=500, detail="Could not retrieve this design.") from error


@app.delete("/api/designs/{design_id}")
def delete_design(design_id: str) -> dict[str, Any]:
    try:
        with get_connection() as connection:
            cursor = connection.execute("DELETE FROM designs WHERE id = ?", (design_id,))
            connection.commit()
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="Design not found.")
        return {"success": True, "message": "Design deleted."}
    except HTTPException:
        raise
    except sqlite3.Error as error:
        logger.exception("Could not delete design")
        raise HTTPException(status_code=500, detail="Could not delete this design.") from error
