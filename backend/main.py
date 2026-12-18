"""DocuMind AI backend entry point."""

import logging
from contextlib import asynccontextmanager
from routes import chat
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from database import connect_db, close_db

from middleware.errors import register_error_handlers
from middleware.rate_limit import limiter
from middleware.security_headers import SecurityHeadersMiddleware

from routes import health, auth, documents


logging.basicConfig(level=logging.INFO)


# Database connection lifecycle
@asynccontextmanager
async def lifespan(app: FastAPI):

    logging.info("Connecting to MongoDB...")

    await connect_db()

    logging.info("MongoDB connected successfully!")

    yield

    logging.info("Closing MongoDB connection...")

    await close_db()

    logging.info("MongoDB connection closed.")


# Create FastAPI application
app = FastAPI(
    title="DocuMind AI API",
    version="2.0.0",
    description="AI-powered document management and chatbot API",
    lifespan=lifespan
)


# Rate limiter
app.state.limiter = limiter


# Security middleware
app.add_middleware(SecurityHeadersMiddleware)


# CORS configuration
cors_origins = list(dict.fromkeys([
    *settings.cors_origins,
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "http://127.0.0.1:8080",
    "http://localhost:8080",
]))

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Content-Disposition"],
)


# Error handlers
register_error_handlers(app)


# API routes
app.include_router(health.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(documents.router, prefix="/api")
app.include_router(chat.router, prefix="/api")
@app.get("/")
async def root():
    return {
        "message": "Welcome to DocuMind AI API",
        "status": "running"
    }