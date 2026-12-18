import asyncio
from datetime import datetime, timezone

from bson import ObjectId

from services.embedding_service import generate_document_embedding


async def save_document_chunks(
    db,
    user_id: ObjectId,
    document_id: ObjectId,
    chunks: list[str]
):
    """
    Generate embeddings and save PDF chunks in MongoDB.
    """

    if not chunks:
        return 0

    collection = db["document_chunks"]

    documents = []

    for index, chunk in enumerate(chunks):

        # Generate Gemini embedding without blocking the event loop
        embedding = await asyncio.to_thread(
            generate_document_embedding,
            chunk
        )

        chunk_document = {
            "user_id": user_id,
            "document_id": document_id,
            "chunk_index": index,
            "text": chunk,
            "embedding": embedding,
            "created_at": datetime.now(timezone.utc)
        }

        documents.append(chunk_document)

    # Store all chunks in MongoDB
    result = await collection.insert_many(documents)

    return len(result.inserted_ids)