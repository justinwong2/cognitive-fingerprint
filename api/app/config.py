from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "local"
    database_url: str = ""
    ingestion_auth_secret: str = ""
    log_level: str = "info"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
