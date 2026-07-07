from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Source of truth for the env var contract: docs/CONFIGURATION.md."""

    app_env: str = "demo"
    database_url: str = ""
    ingestion_auth_secret: str = ""
    email_provider: str = "ses"
    email_from: str = "alerts@cognitive-fingerprint.work.gd"
    email_aws_region: str = "ap-southeast-1"
    email_smtp_host: str = "localhost"
    email_smtp_port: int = 1025
    email_mirror_to_mailpit: bool = False
    caregiver_base_url: str = "https://cognitive-fingerprint.work.gd"
    caregiver_token_ttl_days: int = 30
    auth_session_ttl_hours: int = 720
    demo_mode: bool = False
    feature_demo_drift: bool = False
    log_level: str = "info"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
