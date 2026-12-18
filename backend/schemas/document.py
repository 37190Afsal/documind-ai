from datetime import datetime
from pydantic import BaseModel


class DocumentResponse(BaseModel):

    id: str
    filename: str
    file_size: int
    status: str
    created_at: datetime