"""
CRESE — Graphic Design Maker API
No AI and no image-generation services.
Stores browser-rendered design records in SQLite.
"""

import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

DATA_DIR = Path(os.getenv("CRESE_DATA_DIR", "./crese_data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "crese.db"

app = FastAPI(
    title="Crese Design Maker API",
    version="2.1.0",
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
        "description": "Professional Graphic Design Maker",
        "status": "online",
        "version": "2.1.0"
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
