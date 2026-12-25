from decimal import Decimal
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from slowapi import Limiter
from slowapi.util import get_remote_address


class ModelPrices(BaseModel):
    input: Decimal | None = Field(None,ge=0, max_digits=14, decimal_places=8)
    cached_input: Decimal | None = Field(None,ge=0, max_digits=14, decimal_places=8)
    output: Decimal | None = Field(None,ge=0, max_digits=14, decimal_places=8)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env", hide_input_in_errors=True
    )
    database_url: str = Field(min_length=1, repr=False)
    session_secret: str = Field(min_length=32, repr=False)
    openai_api_key: str = Field(default="", repr=False)
    pinecone_api_key: str = Field(default="", repr=False)
    pinecone_index_name: str = Field(
        default="shadowbyte-ai-knowledge-v1",
        pattern=r"^[a-z0-9][a-z0-9-]{0,43}[a-z0-9]$",
    )
    pinecone_cloud: Literal["aws", "gcp", "azure"] = "aws"
    pinecone_region: str = Field(default="us-east-1", min_length=1)
    openai_embedding_model: Literal[
        "text-embedding-3-small", "text-embedding-3-large"
    ] = "text-embedding-3-small"
    openai_embedding_dimensions: int = Field(1536, ge=1, le=3072)
    knowledge_chunk_size: int = Field(800, ge=8, le=8191)
    knowledge_chunk_overlap: int = Field(120, ge=0)
    knowledge_max_upload_size_mb: int = Field(20, ge=1, le=100)
    knowledge_storage: Path = Path(__file__).resolve().parents[2] / ".knowledge"
    faq_generation_max_size_mb: int = Field(2, gt=0, le=2)
    openai_faq_model: str = Field("gpt-4o-mini",min_length=1,max_length=100)
    chat_model: str = Field("", max_length=100)
    chat_complex_model: str = Field("", max_length=100)
    ai_model_prices: dict[str,ModelPrices] = {}
    chat_max_input_tokens: int = Field(16000,ge=2000,le=32000)
    chat_max_requests: int = Field(8,ge=1,le=10)
    chat_refine_window_seconds: int = Field(8,ge=0,le=60)
    chat_concurrency: int = Field(4,ge=1,le=32)
    chat_rate_per_minute: int = Field(20,ge=1,le=120)
    faq_max_document_tokens: int = Field(48000,ge=100,le=150000)
    faq_max_characters: int = Field(250000,ge=100,le=1000000)
    faq_batch_tokens: int = Field(4000,ge=1000,le=12000)
    faq_max_per_job: int = Field(20,ge=1,le=20)
    faq_job_budget_usd: Decimal | None = Field(None, gt=0)
    faq_policy_version: str = "1"
    faq_timeout_seconds: int = Field(45,ge=5,le=120)
    faq_question_limit: int = Field(1000, gt=0, le=4000)
    faq_answer_limit: int = Field(16000, gt=0, le=100000)
    embedding_batch_size: int = Field(64, ge=1, le=128)
    pinecone_upsert_batch_size: int = Field(100, ge=1, le=100)
    openai_embedding_price_per_1m_tokens: Decimal | None = Field(
        None, ge=0, max_digits=14, decimal_places=8
    )

    @field_validator("openai_embedding_price_per_1m_tokens", "faq_job_budget_usd", mode="before")
    @classmethod
    def optional_price(cls, value):
        return None if value == "" else value

    @model_validator(mode="after")
    def validate_embedding(self):
        if self.knowledge_chunk_overlap >= self.knowledge_chunk_size:
            raise ValueError("Chunk overlap must be smaller than chunk size")
        if (
            self.openai_embedding_model.endswith("small")
            and self.openai_embedding_dimensions > 1536
        ):
            raise ValueError("Embedding dimensions exceed model capacity")
        return self

    google_client_id: str = ""
    google_client_secret: str = Field(default="", repr=False)
    resend_api_key: str = Field(default="", repr=False)
    email_from: str = ""
    super_admin_email: str = ""
    frontend_url: str = "http://localhost:3000"
    api_url: str = "http://localhost:8000"

    @property
    def secure(self):
        return self.api_url.startswith("https://")


settings = Settings()
limiter = Limiter(key_func=get_remote_address)
