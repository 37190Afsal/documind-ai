"""Application settings loaded from environment variables / backend/.env."""
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BASE_DIR / ".env", extra="ignore")

    mongodb_uri: str
    gemini_api_key: str
    db_name: str = "documind_ai"
    secret_key: str
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 30
    frontend_origin: str = "http://127.0.0.1:5500"  # comma-separated list allowed
    max_upload_mb: int = 20
    user_quota_mb: int = 200
    upload_dir: str = "uploads"
    gemini_model: str = "gemini-2.5-flash"
    gemini_thinking_budget: int = 0
    atlas_vector_index: str = ""

    @field_validator("secret_key")
    @classmethod
    def _strong_secret(cls, v: str) -> str:
        if len(v) < 32 or v.lower().startswith("change_me"):
            raise ValueError("SECRET_KEY must be a random value of at least 32 characters")
        return v

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.frontend_origin.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        p = Path(self.upload_dir)
        return (p if p.is_absolute() else BASE_DIR / p).resolve()

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def user_quota_bytes(self) -> int:
        return self.user_quota_mb * 1024 * 1024


settings = Settings()
