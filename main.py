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
