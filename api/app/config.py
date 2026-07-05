from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration. Source of truth for the env var contract: docs/CONFIGURATION.md."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "local"
    email_provider: str = "mailpit"
    email_from: str = "alerts@cognitive-fingerprint.local"
    email_api_key: str = ""
    email_smtp_host: str = "localhost"
    email_smtp_port: int = 1025
    demo_mode: bool = False
    feature_demo_drift: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
