from fastapi import APIRouter

from schemas.response import ok

router = APIRouter(tags=["health"])


@router.get("/health")
async def health():
    return ok("Service is healthy", {"status": "ok", "version": "2.0.0"})
