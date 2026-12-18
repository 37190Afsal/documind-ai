# ==========================================
# DOCUMIND AI - CHAT ROUTES
# ==========================================

import asyncio
import json
import logging
import time
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from database import get_db
from middleware.auth import get_current_user
from schemas.chat import (
    ChatRequest,
    ChatResponse,
    ChatSource,
    ChatMessageResponse,
    ChatSessionResponse,
    ChatHistoryResponse
)
from services.chat_memory import get_recent_chat_history
from services.rag import (
    NO_CONTEXT_ANSWER,
    generate_answer_async,
    generate_answer_stream,
    prepare_rag_payload
)
from services.search import search_relevant_chunks


logger = logging.getLogger("documind.chat")

router = APIRouter(
    prefix="/chat",
    tags=["Chat"]
)


def _sse_event(event: str, payload: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


async def _prepare_chat_context(
    request: ChatRequest,
    db,
    current_user: dict
) -> tuple[ObjectId, ObjectId, ObjectId | None, list[dict], list[dict], dict]:
    """
    Validate IDs and ownership, then retrieve chat history and relevant chunks concurrently.
    Returns (user_id, document_id, session_id, conversation_history, relevant_chunks, timings).
    """

    timings: dict[str, float] = {}

    if not ObjectId.is_valid(request.document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")

    document_id = ObjectId(request.document_id)
    user_id = ObjectId(current_user["id"])
    session_id: ObjectId | None = None

    if request.session_id:
        if not ObjectId.is_valid(request.session_id):
            raise HTTPException(status_code=400, detail="Invalid session ID")
        session_id = ObjectId(request.session_id)

    # Verify document ownership (and session ownership concurrently if session_id is supplied)
    doc_query = db["documents"].find_one(
        {"_id": document_id, "user_id": user_id},
        {"_id": 1}
    )

    if session_id is not None:
        session_query = db["chat_sessions"].find_one(
            {"_id": session_id, "user_id": user_id, "document_id": document_id},
            {"_id": 1}
        )
        document, existing_session = await asyncio.gather(doc_query, session_query)
        if not document:
            raise HTTPException(status_code=404, detail="Document not found or access denied")
        if not existing_session:
            raise HTTPException(status_code=404, detail="Chat session not found")
    else:
        document = await doc_query
        if not document:
            raise HTTPException(status_code=404, detail="Document not found or access denied")

    # Fetch conversation memory and run semantic search concurrently
    async def timed_history() -> list[dict]:
        if session_id is None:
            timings["history_ms"] = 0.0
            return []
        t0 = time.perf_counter()
        try:
            history = await get_recent_chat_history(
                db=db,
                session_id=session_id,
                user_id=user_id
            )
            timings["history_ms"] = (time.perf_counter() - t0) * 1000
            return history
        except Exception as exc:
            logger.error("Chat memory retrieval error: %s", exc)
            raise HTTPException(status_code=500, detail="Unable to retrieve conversation history")

    async def timed_search() -> list[dict]:
        try:
            return await search_relevant_chunks(
                db=db,
                user_id=user_id,
                document_id=document_id,
                question=request.question,
                top_k=5,
                timings=timings
            )
        except Exception as exc:
            logger.error("Search error: %s", exc)
            raise HTTPException(status_code=502, detail="Unable to search PDF content")

    conversation_history, relevant_chunks = await asyncio.gather(
        timed_history(),
        timed_search()
    )

    return user_id, document_id, session_id, conversation_history, relevant_chunks, timings


async def _persist_chat_turn(
    db,
    user_id: ObjectId,
    document_id: ObjectId,
    session_id: ObjectId | None,
    question: str,
    answer: str,
    sources: list[dict]
) -> ObjectId:
    """Create session if needed and persist the Q&A turn in MongoDB."""

    now = datetime.now(timezone.utc)
    is_new = session_id is None

    if is_new:
        session_result = await db["chat_sessions"].insert_one({
            "user_id": user_id,
            "document_id": document_id,
            "title": question[:60],
            "created_at": now,
            "updated_at": now
        })
        session_id = session_result.inserted_id

    message_doc = {
        "session_id": session_id,
        "user_id": user_id,
        "document_id": document_id,
        "question": question,
        "answer": answer,
        "sources": sources,
        "created_at": now
    }

    if is_new:
        await db["chat_messages"].insert_one(message_doc)
    else:
        await asyncio.gather(
            db["chat_messages"].insert_one(message_doc),
            db["chat_sessions"].update_one(
                {"_id": session_id, "user_id": user_id},
                {"$set": {"updated_at": now}}
            )
        )

    return session_id


# ==========================================
# 1. ASK QUESTION AND SAVE CONVERSATION
# ==========================================

@router.post(
    "/ask",
    response_model=ChatResponse
)
async def ask_question(
    request: ChatRequest,
    db=Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    t_total_start = time.perf_counter()

    (
        user_id,
        document_id,
        session_id,
        conversation_history,
        relevant_chunks,
        timings
    ) = await _prepare_chat_context(request, db, current_user)

    t_gemini = time.perf_counter()
    try:
        result = await generate_answer_async(
            question=request.question,
            relevant_chunks=relevant_chunks,
            conversation_history=conversation_history
        )
    except Exception as exc:
        logger.error("Gemini error: %s", exc)
        raise HTTPException(status_code=502, detail="AI answer generation failed")
    timings["gemini_ms"] = (time.perf_counter() - t_gemini) * 1000

    session_id = await _persist_chat_turn(
        db=db,
        user_id=user_id,
        document_id=document_id,
        session_id=session_id,
        question=request.question,
        answer=result["answer"],
        sources=result["sources"]
    )

    timings["total_ms"] = (time.perf_counter() - t_total_start) * 1000
    logger.info(
        "POST /chat/ask timings: history=%.1fms embed=%.1fms search=%.1fms gemini=%.1fms total=%.1fms",
        timings.get("history_ms", 0.0),
        timings.get("embedding_ms", 0.0),
        timings.get("search_ms", 0.0),
        timings.get("gemini_ms", 0.0),
        timings["total_ms"]
    )

    return ChatResponse(
        session_id=str(session_id),
        answer=result["answer"],
        sources=[ChatSource(**source) for source in result["sources"]]
    )


# ==========================================
# 1B. STREAMING ASK QUESTION (SSE)
# ==========================================

@router.post("/ask/stream")
async def ask_question_stream(
    request: ChatRequest,
    db=Depends(get_db),
    current_user: dict = Depends(get_current_user)
):
    t_total_start = time.perf_counter()

    (
        user_id,
        document_id,
        session_id,
        conversation_history,
        relevant_chunks,
        timings
    ) = await _prepare_chat_context(request, db, current_user)

    prompt, sources = prepare_rag_payload(
        question=request.question,
        relevant_chunks=relevant_chunks,
        conversation_history=conversation_history
    )

    async def event_stream():
        nonlocal session_id

        # No relevant PDF chunks met MIN_SIMILARITY: stream fallback message and persist turn
        if prompt is None:
            saved_session_id = await _persist_chat_turn(
                db=db,
                user_id=user_id,
                document_id=document_id,
                session_id=session_id,
                question=request.question,
                answer=NO_CONTEXT_ANSWER,
                sources=[]
            )
            yield _sse_event("meta", {"session_id": str(saved_session_id), "sources": []})
            yield _sse_event("delta", {"text": NO_CONTEXT_ANSWER})
            yield _sse_event("done", {"session_id": str(saved_session_id), "sources": []})
            timings["total_ms"] = (time.perf_counter() - t_total_start) * 1000
            logger.info(
                "POST /chat/ask/stream (no-context) timings: history=%.1fms embed=%.1fms search=%.1fms total=%.1fms",
                timings.get("history_ms", 0.0),
                timings.get("embedding_ms", 0.0),
                timings.get("search_ms", 0.0),
                timings["total_ms"]
            )
            return

        yield _sse_event(
            "meta",
            {
                "session_id": str(session_id) if session_id is not None else None,
                "sources": sources
            }
        )

        chunks_out: list[str] = []
        t_gemini = time.perf_counter()
        ttft_ms: float | None = None

        try:
            async for delta in generate_answer_stream(prompt):
                if ttft_ms is None:
                    ttft_ms = (time.perf_counter() - t_gemini) * 1000
                chunks_out.append(delta)
                yield _sse_event("delta", {"text": delta})

            full_answer = "".join(chunks_out).strip()
            if not full_answer:
                raise RuntimeError("Gemini returned an empty streamed response.")

            timings["gemini_ms"] = (time.perf_counter() - t_gemini) * 1000

            saved_session_id = await _persist_chat_turn(
                db=db,
                user_id=user_id,
                document_id=document_id,
                session_id=session_id,
                question=request.question,
                answer=full_answer,
                sources=sources
            )

            timings["total_ms"] = (time.perf_counter() - t_total_start) * 1000
            logger.info(
                "POST /chat/ask/stream timings: history=%.1fms embed=%.1fms search=%.1fms ttft=%.1fms gemini=%.1fms total=%.1fms",
                timings.get("history_ms", 0.0),
                timings.get("embedding_ms", 0.0),
                timings.get("search_ms", 0.0),
                ttft_ms or 0.0,
                timings.get("gemini_ms", 0.0),
                timings["total_ms"]
            )

            yield _sse_event(
                "done",
                {
                    "session_id": str(saved_session_id),
                    "sources": sources
                }
            )
        except Exception as exc:
            logger.error("Gemini streaming error: %s", exc)
            yield _sse_event("error", {"message": "AI answer generation failed"})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no"
        }
    )


# ==========================================
# 2. GET ALL CHAT SESSIONS
# ==========================================

@router.get(
    "/sessions",
    response_model=list[ChatSessionResponse]
)
async def get_chat_sessions(
    db=Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = ObjectId(current_user["id"])

    cursor = db["chat_sessions"].find({
        "user_id": user_id
    }).sort("updated_at", -1)

    sessions = []

    async for session in cursor:

        sessions.append(

            ChatSessionResponse(

                id=str(session["_id"]),

                document_id=str(session["document_id"]),

                title=session["title"],

                created_at=session["created_at"].isoformat(),

                updated_at=session["updated_at"].isoformat()

            )

        )

    return sessions


# ==========================================
# 3. GET MESSAGES FROM A CHAT SESSION
# ==========================================

@router.get(
    "/history/{session_id}",
    response_model=ChatHistoryResponse
)
async def get_chat_history(
    session_id: str,
    db=Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = ObjectId(current_user["id"])

    if not ObjectId.is_valid(session_id):

        raise HTTPException(
            status_code=400,
            detail="Invalid session ID"
        )

    session_object_id = ObjectId(session_id)

    # ======================================
    # VERIFY SESSION OWNERSHIP
    # ======================================

    session = await db["chat_sessions"].find_one({

        "_id": session_object_id,

        "user_id": user_id

    })

    if not session:

        raise HTTPException(
            status_code=404,
            detail="Chat session not found"
        )

    # ======================================
    # RETRIEVE CHAT MESSAGES
    # ======================================

    cursor = db["chat_messages"].find({

        "session_id": session_object_id,

        "user_id": user_id

    }).sort("created_at", 1)

    messages = []

    async for message in cursor:

        messages.append(

            ChatMessageResponse(

                id=str(message["_id"]),

                question=message["question"],

                answer=message["answer"],

                sources=[
                    ChatSource(**source)
                    for source in message["sources"]
                ],

                created_at=message["created_at"].isoformat()

            )

        )

    return ChatHistoryResponse(

        session_id=session_id,

        messages=messages

    )


# ==========================================
# 4. DELETE CHAT SESSION
# ==========================================

@router.delete(
    "/sessions/{session_id}"
)
async def delete_chat_session(
    session_id: str,
    db=Depends(get_db),
    current_user: dict = Depends(get_current_user)
):

    user_id = ObjectId(current_user["id"])

    if not ObjectId.is_valid(session_id):

        raise HTTPException(
            status_code=400,
            detail="Invalid session ID"
        )

    session_object_id = ObjectId(session_id)

    # ======================================
    # VERIFY SESSION OWNERSHIP
    # ======================================

    session = await db["chat_sessions"].find_one({

        "_id": session_object_id,

        "user_id": user_id

    })

    if not session:

        raise HTTPException(
            status_code=404,
            detail="Chat session not found"
        )

    # ======================================
    # DELETE ALL MESSAGES AND SESSION
    # ======================================

    await asyncio.gather(
        db["chat_messages"].delete_many({
            "session_id": session_object_id,
            "user_id": user_id
        }),
        db["chat_sessions"].delete_one({
            "_id": session_object_id,
            "user_id": user_id
        })
    )

    return {

        "message": "Chat history deleted successfully"

    }
