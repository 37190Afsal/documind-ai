import uuid
import asyncio

from pathlib import Path
from bson import ObjectId

from fastapi import (
    APIRouter,
    UploadFile,
    File,
    Depends,
    HTTPException,
    status
)

from fastapi.responses import FileResponse

from database import get_db
from config import settings

from middleware.auth import get_current_user

from models.document import create_document_document
from schemas.document import DocumentResponse

from services.pdf_service import extract_pdf_text
from services.chunk import split_text
from services.vector_store import save_document_chunks


router = APIRouter(
    prefix="/documents",
    tags=["Documents"]
)


# ==========================================
# PDF UPLOAD + TEXT EXTRACTION + EMBEDDINGS
# ==========================================

@router.post(
    "/upload",
    response_model=DocumentResponse,
    status_code=status.HTTP_201_CREATED
)
async def upload_document(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)
):

    # Check filename
    original_filename = Path(
        (file.filename or "").replace("\\", "/")
    ).name

    if not original_filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Only PDF files are allowed"
        )

    # Read first chunk
    first_chunk = await file.read(1024 * 1024)

    if not first_chunk.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=400,
            detail="Invalid PDF file"
        )

    # Get database
    db = get_db()

    user_id = ObjectId(current_user["id"])

    # Calculate existing user storage
    total_size = 0

    async for document in db["documents"].find(
        {"user_id": user_id},
        {"file_size": 1}
    ):
        total_size += document.get("file_size", 0)

    # Generate unique filename
    stored_filename = f"{uuid.uuid4().hex}.pdf"

    upload_dir = settings.upload_path

    upload_dir.mkdir(
        parents=True,
        exist_ok=True
    )

    file_path = upload_dir / stored_filename

    file_size = 0

    # Track inserted document for cleanup
    document_id = None

    try:

        # --------------------------------
        # SAVE UPLOADED PDF
        # --------------------------------

        with open(file_path, "wb") as pdf:

            chunk = first_chunk

            while chunk:

                file_size += len(chunk)

                # Maximum upload size
                if file_size > settings.max_upload_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail="PDF exceeds maximum upload size"
                    )

                # User storage quota
                if total_size + file_size > settings.user_quota_bytes:
                    raise HTTPException(
                        status_code=413,
                        detail="User storage quota exceeded"
                    )

                pdf.write(chunk)

                chunk = await file.read(1024 * 1024)

        # --------------------------------
        # EXTRACT TEXT FROM PDF
        # --------------------------------

        try:

            extracted_text, page_count = await asyncio.to_thread(
                extract_pdf_text,
                file_path
            )

        except ValueError as exc:

            raise HTTPException(
                status_code=400,
                detail=str(exc)
            )

        # Limit extracted text to 2 million characters
        text_truncated = len(extracted_text) > 2_000_000

        extracted_text = extracted_text[:2_000_000]

        # Determine extraction status
        extraction_status = (
            "completed"
            if extracted_text.strip()
            else "no_text_found"
        )

        # --------------------------------
        # SAVE DOCUMENT INFORMATION
        # --------------------------------

        document_data = create_document_document(
            user_id=user_id,
            filename=original_filename,
            stored_filename=stored_filename,
            file_size=file_size,
            extracted_text=extracted_text,
            page_count=page_count,
            extraction_status=extraction_status
        )

        document_data["text_truncated"] = text_truncated

        result = await db["documents"].insert_one(
            document_data
        )

        document_id = result.inserted_id

        # --------------------------------
        # SPLIT PDF TEXT INTO CHUNKS
        # --------------------------------

        chunks = split_text(extracted_text)

        print(f"Total PDF chunks created: {len(chunks)}")

        # --------------------------------
        # GENERATE GEMINI EMBEDDINGS
        # AND SAVE CHUNKS IN MONGODB
        # --------------------------------

        if chunks:

            total_chunks = await save_document_chunks(
                db=db,
                user_id=user_id,
                document_id=document_id,
                chunks=chunks
            )

            print(
                f"Successfully saved {total_chunks} PDF chunks!"
            )

        else:

            total_chunks = 0

            print("No text available for embedding.")

        # --------------------------------
        # RETURN RESPONSE
        # --------------------------------

        return DocumentResponse(
            id=str(document_id),
            filename=original_filename,
            file_size=file_size,
            status="uploaded",
            created_at=document_data["created_at"]
        )

    except Exception:

        # --------------------------------
        # CLEANUP IF PROCESSING FAILS
        # --------------------------------

        if document_id is not None:

            await db["document_chunks"].delete_many({
                "document_id": document_id
            })

            await db["documents"].delete_one({
                "_id": document_id
            })

        # Remove uploaded PDF
        file_path.unlink(missing_ok=True)

        raise

    finally:

        await file.close()


# ==========================================
# GET ALL USER DOCUMENTS
# ==========================================

@router.get(
    "/",
    response_model=list[DocumentResponse]
)
async def get_documents(
    current_user: dict = Depends(get_current_user)
):

    db = get_db()

    user_id = ObjectId(current_user["id"])

    documents = []

    async for document in db["documents"].find(
        {"user_id": user_id}
    ).sort("created_at", -1):

        documents.append(
            DocumentResponse(
                id=str(document["_id"]),
                filename=document["filename"],
                file_size=document["file_size"],
                status=document["status"],
                created_at=document["created_at"]
            )
        )

    return documents


# ==========================================
# GET SINGLE DOCUMENT DETAILS
# ==========================================

@router.get(
    "/{document_id}",
    response_model=DocumentResponse
)
async def get_document(
    document_id: str,
    current_user: dict = Depends(get_current_user)
):

    if not ObjectId.is_valid(document_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid document ID"
        )

    db = get_db()

    document = await db["documents"].find_one({
        "_id": ObjectId(document_id),
        "user_id": ObjectId(current_user["id"])
    })

    if not document:
        raise HTTPException(
            status_code=404,
            detail="Document not found"
        )

    return DocumentResponse(
        id=str(document["_id"]),
        filename=document["filename"],
        file_size=document["file_size"],
        status=document["status"],
        created_at=document["created_at"]
    )


# ==========================================
# DOWNLOAD PDF
# ==========================================

@router.get(
    "/{document_id}/download"
)
async def download_document(
    document_id: str,
    current_user: dict = Depends(get_current_user)
):

    if not ObjectId.is_valid(document_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid document ID"
        )

    db = get_db()

    document = await db["documents"].find_one({
        "_id": ObjectId(document_id),
        "user_id": ObjectId(current_user["id"])
    })

    if not document:
        raise HTTPException(
            status_code=404,
            detail="Document not found"
        )

    file_path = settings.upload_path / document["stored_filename"]

    if not file_path.is_file():
        raise HTTPException(
            status_code=404,
            detail="PDF file not found"
        )

    return FileResponse(
        path=file_path,
        filename=document["filename"],
        media_type="application/pdf"
    )


# ==========================================
# DELETE PDF + ASSOCIATED CHUNKS
# ==========================================

@router.delete(
    "/{document_id}"
)
async def delete_document(
    document_id: str,
    current_user: dict = Depends(get_current_user)
):

    if not ObjectId.is_valid(document_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid document ID"
        )

    db = get_db()

    document = await db["documents"].find_one({
        "_id": ObjectId(document_id),
        "user_id": ObjectId(current_user["id"])
    })

    if not document:
        raise HTTPException(
            status_code=404,
            detail="Document not found"
        )

    file_path = settings.upload_path / document["stored_filename"]

    # Delete uploaded PDF
    file_path.unlink(missing_ok=True)

    # Delete associated PDF chunks
    await db["document_chunks"].delete_many({
        "document_id": document["_id"]
    })

    # Delete document metadata
    await db["documents"].delete_one({
        "_id": document["_id"]
    })

    return {
        "success": True,
        "message": "Document and associated chunks deleted successfully"
    }