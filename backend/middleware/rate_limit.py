"""Shared rate limiter. Apply with @limiter.limit("5/minute") on login/register (Stage 2)."""
from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)
