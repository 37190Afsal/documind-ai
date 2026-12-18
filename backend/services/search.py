import asyncio
import heapq
import logging
import math
import time

from bson import ObjectId
from pymongo.errors import PyMongoError

from config import settings
from services.embedding_service import generate_query_embedding_async


logger = logging.getLogger("documind.search")

# Search configuration
DEFAULT_TOP_K = 5
MIN_SIMILARITY = 0.65


def cosine_similarity(vector_a, vector_b, norm_a: float | None = None):
    """Calculate cosine similarity between two vectors, optionally reusing precomputed norm_a."""

    if len(vector_a) != len(vector_b):
        return 0.0

    dot_product = sum(a * b for a, b in zip(vector_a, vector_b))

    if norm_a is None:
        norm_a = math.sqrt(sum(a * a for a in vector_a))

    norm_b = math.sqrt(sum(b * b for b in vector_b))

    if norm_a == 0 or norm_b == 0:
        return 0.0

    return dot_product / (norm_a * norm_b)


async def _atlas_vector_search(
    db,
    user_id: ObjectId,
    document_id: ObjectId,
    query_embedding: list[float],
    top_k: int,
    min_similarity: float,
    index_name: str
) -> list[dict]:
    """Run MongoDB Atlas $vectorSearch filtered by user_id and document_id."""
    pipeline = [
        {
            "$vectorSearch": {
                "index": index_name,
                "path": "embedding",
                "queryVector": query_embedding,
                "numCandidates": max(top_k * 10, 50),
                "limit": top_k,
                "filter": {
                    "user_id": user_id,
                    "document_id": document_id
                }
            }
        },
        {
            "$project": {
                "_id": 0,
                "text": 1,
                "chunk_index": 1,
                "similarity": {"$meta": "vectorSearchScore"}
            }
        }
    ]
    cursor = await db["document_chunks"].aggregate(pipeline)
    results = await cursor.to_list(length=top_k)
    return [
        {
            "text": item["text"],
            "chunk_index": item["chunk_index"],
            "similarity": float(item["similarity"])
        }
        for item in results
        if float(item.get("similarity", 0.0)) >= min_similarity
    ]


async def _fetch_projected_chunks(
    db,
    user_id: ObjectId,
    document_id: ObjectId
) -> list[dict]:
    """Fetch only the fields needed for cosine scoring on the authenticated user's document."""
    cursor = db["document_chunks"].find(
        {
            "user_id": user_id,
            "document_id": document_id
        },
        {
            "_id": 0,
            "text": 1,
            "chunk_index": 1,
            "embedding": 1
        }
    )
    return await cursor.to_list(length=None)


async def search_relevant_chunks(
    db,
    user_id: ObjectId,
    document_id: ObjectId,
    question: str,
    top_k: int = DEFAULT_TOP_K,
    min_similarity: float = MIN_SIMILARITY,
    timings: dict | None = None
):
    """
    Search relevant PDF chunks using semantic similarity.

    - Uses Atlas $vectorSearch when ATLAS_VECTOR_INDEX is configured.
    - Otherwise generates the query embedding concurrently with fetching projected
      document chunks from MongoDB, then computes top-k matches using a precomputed
      query norm and a bounded heap.
    """

    if not question or not question.strip():
        raise ValueError("Question cannot be empty")

    if top_k <= 0:
        raise ValueError("top_k must be greater than zero")

    if not 0 <= min_similarity <= 1:
        raise ValueError("min_similarity must be between 0 and 1")

    t_search_start = time.perf_counter()

    # Optional Atlas Vector Search path when an index name is configured
    vector_index = settings.atlas_vector_index.strip()
    if vector_index:
        t_emb = time.perf_counter()
        query_embedding = await generate_query_embedding_async(question)
        if timings is not None:
            timings["embedding_ms"] = (time.perf_counter() - t_emb) * 1000
        try:
            results = await _atlas_vector_search(
                db=db,
                user_id=user_id,
                document_id=document_id,
                query_embedding=query_embedding,
                top_k=top_k,
                min_similarity=min_similarity,
                index_name=vector_index
            )
            if timings is not None:
                timings["search_ms"] = (time.perf_counter() - t_search_start) * 1000
            return results
        except PyMongoError as exc:
            logger.warning("Atlas $vectorSearch failed (%s); falling back to indexed scan.", exc)
            chunks = await _fetch_projected_chunks(db, user_id, document_id)
    else:
        # Run query embedding generation and MongoDB chunk fetch concurrently
        async def timed_embed():
            t_emb = time.perf_counter()
            vec = await generate_query_embedding_async(question)
            if timings is not None:
                timings["embedding_ms"] = (time.perf_counter() - t_emb) * 1000
            return vec

        query_embedding, chunks = await asyncio.gather(
            timed_embed(),
            _fetch_projected_chunks(db, user_id, document_id)
        )

    query_norm = math.sqrt(sum(a * a for a in query_embedding))
    if query_norm == 0:
        if timings is not None:
            timings["search_ms"] = (time.perf_counter() - t_search_start) * 1000
        return []

    scored_chunks = []
    for chunk in chunks:
        similarity = cosine_similarity(
            query_embedding,
            chunk["embedding"],
            norm_a=query_norm
        )
        if similarity < min_similarity:
            continue
        scored_chunks.append({
            "text": chunk["text"],
            "chunk_index": chunk["chunk_index"],
            "similarity": similarity
        })

    top_chunks = heapq.nlargest(top_k, scored_chunks, key=lambda item: item["similarity"])

    if timings is not None:
        timings["search_ms"] = (time.perf_counter() - t_search_start) * 1000

    return top_chunks
