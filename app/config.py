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
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
