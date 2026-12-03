from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
import secrets


class Settings(BaseSettings):
    secret_key: str = secrets.token_urlsafe(48)
    database_url: str = "sqlite:///./library.db"
    upload_dir: str = "./data/softcopies"
    access_token_minutes: int = 30
    loan_days: int = 14
    fine_rate_per_day: float = 1.0
    fine_cap: float = 50.0
    max_upload_mb: int = 20
    ai_api_key: str = ""
    ai_base_url: str = ""
    ai_model: str = ""
    public_base_url: str = "http://127.0.0.1:8000"
    # Optional contact details shown on the public help page.
    library_help_email: str = ""
    library_help_phone: str = ""
    # Allow members to borrow and return copies from the QR/copy page.
    self_service_enabled: bool = True
    # Secure is the safe default. Plain-HTTP local development may opt out explicitly.
    cookie_secure: bool = True
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @model_validator(mode="after")
    def secure_cookie_on_public_https(self) -> "Settings":
        if self.public_base_url.lower().startswith("https://") and not self.cookie_secure:
            raise ValueError("COOKIE_SECURE cannot be false when PUBLIC_BASE_URL uses HTTPS")
        return self


settings = Settings()
