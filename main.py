
import os
import uuid
import base64
import sqlite3
from pathlib import Path
from datetime import datetime, timezone

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

# ----------------------------------
# CONFIGURATION
# ----------------------------------

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("CRESE_DATA_DIR", BASE_DIR / "data"))
IMAGE_DIR = DATA_DIR / "generated"
DB_PATH = DATA_DIR / "crese.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
IMAGE_DIR.mkdir(parents=True, exist_ok=True)

API_KEY = os.getenv("OPENAI_API_KEY", "")
IMAGE_MODEL = os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-1")

FRONTEND_URL = os.getenv("FRONTEND_URL", "*")

app = FastAPI(
    title="Crese API",
    version="1.0.0",
    description="Instant visual design generation"
)

origins = [
    x.strip()
    for x in FRONTEND_URL.split(",")
    if x.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

app.mount(
    "/generated",
    StaticFiles(directory=str(IMAGE_DIR)),
    name="generated"
)


# ----------------------------------
# DATABASE
# ----------------------------------

def connect_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def initialize_database():
    with connect_db() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS designs (
                id TEXT PRIMARY KEY,
                prompt TEXT NOT NULL,
                design_type TEXT,
                image_file TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)


@app.on_event("startup")
def startup():
    initialize_database()


# ----------------------------------
# REQUEST MODELS
# ----------------------------------

class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=8, max_length=2000)
    design_type: str = Field(default="Graphic design", max_length=100)
    aspect_ratio: str = "landscape"
    quality: str = "medium"


class CorrectionRequest(BaseModel):
    id: str | None = None
    image_url: str
    original_prompt: str = Field(max_length=2000)
    correction: str = Field(min_length=4, max_length=1000)
    design_type: str = "Graphic design"
    aspect_ratio: str = "landscape"


# ----------------------------------
# HELPERS
# ----------------------------------

def check_api_key():
    if not API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Image generation is not configured. Add OPENAI_API_KEY to your backend environment variables."
        )


def get_image_size(ratio):
    sizes = {
        "landscape": "1536x1024",
        "square": "1024x1024",
        "portrait": "1024x1536"
    }
    return sizes.get(ratio, "1536x1024")


def make_prompt(user_prompt, design_type):
    return f"""
Create a professional, polished visual design.

DESIGN CATEGORY:
{design_type}

CUSTOMER'S CREATIVE BRIEF:
{user_prompt}

DESIGN REQUIREMENTS:
- Create a complete, visually attractive finished composition.
- Use professional graphic design principles.
- Pay attention to typography, colour balance, hierarchy,
  spacing, contrast and composition.
- Make the main subject visually prominent.
- Use a suitable visual style for the requested design category.
- Avoid generic, unfinished or empty-looking compositions.
- Make the result look professionally art-directed.
- If the customer specifies exact words, attempt to reproduce
  those words accurately and legibly.
- Do not add unrelated text, watermarks or random logos.

Return the finished visual design.
""".strip()


def save_image(image_data):
    try:
        binary = base64.b64decode(image_data)
    except Exception:
        raise HTTPException(
            status_code=502,
            detail="The image service returned invalid image data."
        )

    if len(binary) > 20 * 1024 * 1024:
        raise HTTPException(
            status_code=502,
            detail="Generated image exceeds the storage limit."
        )

    filename = f"{uuid.uuid4().hex}.png"
    filepath = IMAGE_DIR / filename
    filepath.write_bytes(binary)

    return filename


def record_design(design_id, prompt, design_type, filename):
    now = datetime.now(timezone.utc).isoformat()

    with connect_db() as conn:
        conn.execute(
            """
            INSERT INTO designs
            (id, prompt, design_type, image_file, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                design_id,
                prompt,
                design_type,
                filename,
                now
            )
        )


def public_image_url(filename):
    base = os.getenv("PUBLIC_API_URL", "").rstrip("/")

    if not base:
        base = "http://localhost:8000"

    return f"{base}/generated/{filename}"


async def generate_image(prompt, size, quality):
    check_api_key()

    url = "https://api.openai.com/v1/images/generations"

    headers = {
        "Authorization": f"Bearer {API_KEY}"
    }

    payload = {
        "model": IMAGE_MODEL,
        "prompt": prompt,
        "size": size,
        "quality": quality,
        "n": 1
    }

    try:
        async with httpx.AsyncClient(timeout=240) as client:
            response = await client.post(
                url,
                headers=headers,
                json=payload
            )

        if response.status_code != 200:
            try:
                error = response.json().get("error", {}).get(
                    "message", "Image generation service failed."
                )
            except Exception:
                error = "Image generation service failed."

            raise HTTPException(
                status_code=502,
                detail=error
            )

        result = response.json()
        image_data = result["data"][0].get("b64_json")

        if not image_data:
            raise HTTPException(
                status_code=502,
                detail="The image service returned no image."
            )

        return image_data

    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="Image generation took too long. Please try again."
        )
    except httpx.RequestError:
        raise HTTPException(
            status_code=502,
            detail="Could not reach the image generation service."
        )


# ----------------------------------
# HEALTH CHECK
# ----------------------------------

@app.get("/")
def home():
    return {
        "service": "Crese",
        "status": "running",
        "version": "1.0.0"
    }


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "crese",
        "generation_configured": bool(API_KEY)
    }


# ----------------------------------
# GENERATE DESIGN
# ----------------------------------

@app.post("/api/generate")
async def generate_design(request: GenerateRequest):

    prompt = make_prompt(
        request.prompt,
        request.design_type
    )

    size = get_image_size(request.aspect_ratio)

    quality = (
        "high" if request.quality == "high"
        else "medium"
    )

    image_data = await generate_image(
        prompt,
        size,
        quality
    )

    filename = save_image(image_data)
    design_id = str(uuid.uuid4())

    record_design(
        design_id,
        request.prompt,
        request.design_type,
        filename
    )

    return {
        "success": True,
        "id": design_id,
        "image_url": public_image_url(filename),
        "message": "Your design has been created."
    }


# ----------------------------------
# CORRECT EXISTING DESIGN
# ----------------------------------

@app.post("/api/correct")
async def correct_design(request: CorrectionRequest):

    check_api_key()

    # Only allow correction of images stored by this server.
    try:
        from urllib.parse import urlparse
        from urllib.parse import unquote

        parsed = urlparse(request.image_url)
        filename = Path(unquote(parsed.path)).name

        if not filename or filename != Path(filename).name:
            raise ValueError("Invalid filename")

        source_path = IMAGE_DIR / filename

        if not source_path.is_file():
            raise ValueError("Image not found")

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="The original image could not be found."
        )

    edit_prompt = f"""
You are editing an existing graphic design.

ORIGINAL DESIGN REQUEST:
{request.original_prompt}

REQUESTED DESIGN TYPE:
{request.design_type}

CUSTOMER'S CORRECTIONS:
{request.correction}

IMPORTANT:
- Preserve the parts of the original design that the customer
  did not ask to change.
- Apply the requested corrections carefully.
- Maintain professional typography, composition and quality.
- Do not introduce unrelated visual changes.
- Return the complete corrected design.
"""

    size = get_image_size(request.aspect_ratio)

    headers = {
        "Authorization": f"Bearer {API_KEY}"
    }

    url = "https://api.openai.com/v1/images/edits"

    try:
        with open(source_path, "rb") as image_file:
            files = {
                "image": (
                    source_path.name,
                    image_file,
                    "image/png"
                )
            }

            data = {
                "model": IMAGE_MODEL,
                "prompt": edit_prompt,
                "size": size,
                "n": "1"
            }

            async with httpx.AsyncClient(timeout=240) as client:
                response = await client.post(
                    url,
                    headers=headers,
                    data=data,
                    files=files
                )

        if response.status_code != 200:
            try:
                error = response.json().get(
                    "error", {}
                ).get(
                    "message",
                    "Image correction failed."
                )
            except Exception:
                error = "Image correction failed."

            raise HTTPException(
                status_code=502,
                detail=error
            )

        result = response.json()
        image_data = result["data"][0].get("b64_json")

        if not image_data:
            raise HTTPException(
                status_code=502,
                detail="No corrected image was returned."
            )

        filename = save_image(image_data)
        new_id = str(uuid.uuid4())

        record_design(
            new_id,
            request.original_prompt + " | " + request.correction,
            request.design_type,
            filename
        )

        return {
            "success": True,
            "id": new_id,
            "image_url": public_image_url(filename),
            "message": "Your corrections have been applied."
        }

    except httpx.TimeoutException:
        raise HTTPException(
            status_code=504,
            detail="Correction took too long. Please try again."
        )

    except httpx.RequestError:
        raise HTTPException(
            status_code=502,
            detail="Could not connect to the image editing service."
        )


# ----------------------------------
# SAVED DESIGNS
# ----------------------------------

@app.get("/api/designs")
def get_designs(limit: int = 30):

    limit = max(1, min(limit, 100))

    with connect_db() as conn:
        rows = conn.execute(
            """
            SELECT * FROM designs
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (limit,)
        ).fetchall()

    return {
        "designs": [
            {
                "id": row["id"],
                "prompt": row["prompt"],
                "design_type": row["design_type"],
                "image_url": public_image_url(
                    row["image_file"]
                ),
                "created_at": row["created_at"]
            }
            for row in rows
        ]
    }
