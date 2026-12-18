from datetime import datetime, timezone


def create_user_document(
    full_name: str,
    email: str,
    hashed_password: str
):
    return {
        "full_name": full_name,
        "email": email,
        "hashed_password": hashed_password,
        "is_active": True,
        "created_at": datetime.now(timezone.utc)
    }