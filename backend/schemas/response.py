"""Consistent JSON envelope used by every endpoint."""
from typing import Any


def ok(message: str = "Operation completed successfully", data: Any = None) -> dict:
    return {"success": True, "message": message, "data": data if data is not None else {}}


def fail(message: str, errors: list[dict] | None = None) -> dict:
    body: dict[str, Any] = {"success": False, "message": message}
    if errors:
        body["errors"] = errors
    return body
