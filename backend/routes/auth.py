from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.errors import DuplicateKeyError

from database import get_db
from schemas.auth import (
    SignupRequest,
    LoginRequest,
    UserResponse,
    TokenResponse
)

from models.user import create_user_document

from services.auth_service import (
    hash_password,
    verify_password,
    create_access_token
)

from middleware.auth import get_current_user


router = APIRouter(
    prefix="/auth",
    tags=["Authentication"]
)


# USER SIGNUP
@router.post(
    "/signup",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED
)
async def signup(data: SignupRequest):

    db = get_db()

    email = str(data.email).lower()

    users = db["users"]

    existing_user = await users.find_one({
        "email": email
    })

    if existing_user:

        raise HTTPException(
            status_code=409,
            detail="Email already registered"
        )

    hashed_password = hash_password(data.password)

    user_document = create_user_document(
        full_name=data.full_name.strip(),
        email=email,
        hashed_password=hashed_password
    )

    try:

        result = await users.insert_one(user_document)

    except DuplicateKeyError:

        raise HTTPException(
            status_code=409,
            detail="Email already registered"
        )

    return UserResponse(
        id=str(result.inserted_id),
        full_name=user_document["full_name"],
        email=email,
        is_active=True
    )


# USER LOGIN
@router.post(
    "/login",
    response_model=TokenResponse
)
async def login(data: LoginRequest):

    db = get_db()

    email = str(data.email).lower()

    user = await db["users"].find_one({
        "email": email
    })

    if not user or not verify_password(
        data.password,
        user["hashed_password"]
    ):

        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    if not user.get("is_active", False):

        raise HTTPException(
            status_code=403,
            detail="Account is inactive"
        )

    token = create_access_token(str(user["_id"]))

    return TokenResponse(
        access_token=token,
        user=UserResponse(
            id=str(user["_id"]),
            full_name=user["full_name"],
            email=user["email"],
            is_active=user["is_active"]
        )
    )


# GET LOGGED-IN USER
@router.get(
    "/me",
    response_model=UserResponse
)
async def get_profile(
    current_user: dict = Depends(get_current_user)
):

    return UserResponse(**current_user)