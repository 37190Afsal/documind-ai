from datetime import datetime, timedelta, timezone

import jwt
from pwdlib import PasswordHash

from config import settings


password_hash = PasswordHash.recommended()


# Hash password
def hash_password(password: str) -> str:

    return password_hash.hash(password)


# Verify password
def verify_password(
    plain_password: str,
    hashed_password: str
) -> bool:

    return password_hash.verify(
        plain_password,
        hashed_password
    )


# Generate JWT token
def create_access_token(user_id: str) -> str:

    now = datetime.now(timezone.utc)

    expire = now + timedelta(
        minutes=settings.access_token_minutes
    )

    payload = {
        "sub": user_id,
        "iat": now,
        "exp": expire
    }

    token = jwt.encode(
        payload,
        settings.secret_key,
        algorithm=settings.jwt_algorithm
    )

    return token