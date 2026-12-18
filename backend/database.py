"""MongoDB Atlas connection (PyMongo async API). Wired into app startup in Stage 2."""
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import PyMongoError

from config import settings

_client: AsyncMongoClient | None = None


async def ensure_indexes() -> None:
    """Create idempotent compound indexes for fast user/document/session queries."""
    db = get_db()
    await db["documents"].create_index([("user_id", 1), ("created_at", -1)])
    await db["document_chunks"].create_index([("user_id", 1), ("document_id", 1), ("chunk_index", 1)])
    await db["chat_sessions"].create_index([("user_id", 1), ("updated_at", -1)])
    await db["chat_messages"].create_index([("session_id", 1), ("user_id", 1), ("created_at", -1)])


async def connect_db() -> None:
    global _client
    _client = AsyncMongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=5000, tz_aware=True)
    try:
        await _client.admin.command("ping")
        await ensure_indexes()
    except PyMongoError as exc:
        await _client.close()
        _client = None
        raise RuntimeError(
            "Cannot reach MongoDB Atlas. Check MONGODB_URI, the database user/password "
            "and that your IP address is in Atlas > Network Access."
        ) from exc


def get_db() -> AsyncDatabase:
    if _client is None:
        raise RuntimeError("Database is not connected")
    return _client[settings.db_name]


async def close_db() -> None:
    global _client
    if _client is not None:
        await _client.close()
        _client = None
