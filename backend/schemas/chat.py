from pydantic import BaseModel, Field
from typing import Optional


class ChatRequest(BaseModel):

    document_id: str = Field(
        ...,
        min_length=24,
        max_length=24
    )

    question: str = Field(
        ...,
        min_length=1,
        max_length=5000
    )

    session_id: Optional[str] = None


class ChatSource(BaseModel):

    chunk_index: int
    similarity: float


class ChatResponse(BaseModel):

    session_id: str
    answer: str
    sources: list[ChatSource]


class ChatMessageResponse(BaseModel):

    id: str
    question: str
    answer: str
    sources: list[ChatSource]
    created_at: str


class ChatSessionResponse(BaseModel):

    id: str
    document_id: str
    title: str
    created_at: str
    updated_at: str


class ChatHistoryResponse(BaseModel):

    session_id: str
    messages: list[ChatMessageResponse]