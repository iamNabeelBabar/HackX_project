from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from slowapi import Limiter
from slowapi.util import get_remote_address


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[2] / ".env", hide_input_in_errors=True
    )
    database_url: str = Field(min_length=1, repr=False)
    session_secret: str = Field(min_length=32, repr=False)
    openai_api_key: str = Field(default="", repr=False)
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
