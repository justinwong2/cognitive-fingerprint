from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Source of truth for the env var contract: docs/CONFIGURATION.md."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "local"
    database_url: str = ""
    ingestion_auth_secret: str = ""
    email_provider: str = "mailpit"
    email_from: str = "alerts@cognitive-fingerprint.local"
    email_aws_region: str = "us-east-1"
    email_smtp_host: str = "localhost"
    email_smtp_port: int = 1025
    email_mirror_to_mailpit: bool = False
    demo_mode: bool = False
    feature_demo_drift: bool = False
    log_level: str = "info"


@lru_cache
def get_settings() -> Settings:
    return Settings()
