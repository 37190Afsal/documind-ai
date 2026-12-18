from datetime import datetime, timezone


def create_document_document(
    user_id,
    filename,
    stored_filename,
    file_size,
    extracted_text="",
    page_count=0,
    extraction_status="pending"
):
    return {
        "user_id": user_id,
        "filename": filename,
        "stored_filename": stored_filename,
        "file_size": file_size,

        # PDF extraction information
        "extracted_text": extracted_text,
        "page_count": page_count,
        "extraction_status": extraction_status,

        "status": "uploaded",
        "created_at": datetime.now(timezone.utc)
    }