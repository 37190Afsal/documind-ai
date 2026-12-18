from google import genai
from google.genai import types

from config import settings


# Initialize Gemini client
client = genai.Client(
    api_key=settings.gemini_api_key
)

# Embedding model
EMBEDDING_MODEL = "gemini-embedding-001"
EMBEDDING_DIMENSIONS = 768


def generate_document_embedding(text: str):
    """
    Generate embedding for PDF text chunks.
    """

    if not text or not text.strip():
        raise ValueError("Text cannot be empty")

    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=text,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_DOCUMENT",
            output_dimensionality=EMBEDDING_DIMENSIONS
        )
    )

    return response.embeddings[0].values


def generate_query_embedding(question: str):
    """
    Generate embedding for user questions (sync).
    """

    if not question or not question.strip():
        raise ValueError("Question cannot be empty")

    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=question,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_QUERY",
            output_dimensionality=EMBEDDING_DIMENSIONS
        )
    )

    return response.embeddings[0].values


async def generate_query_embedding_async(question: str):
    """
    Generate embedding for user questions asynchronously without blocking the event loop.
    """

    if not question or not question.strip():
        raise ValueError("Question cannot be empty")

    response = await client.aio.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=question,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_QUERY",
            output_dimensionality=EMBEDDING_DIMENSIONS
        )
    )

    return response.embeddings[0].values
