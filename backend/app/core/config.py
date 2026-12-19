"""Application settings and configuration versioning for AU Compass."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime configuration loaded from environment variables."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AU Compass API"
    app_env: Literal["local", "dev", "staging", "prod", "aws"] = "local"
    api_version: str = "v1"
    config_version: str = "2026.12.1"
    log_level: str = "INFO"

    # Pluggable infrastructure adapters
    llm_provider: Literal["local_grounded", "bedrock", "openai"] = "local_grounded"
    storage_provider: Literal["local", "s3"] = "local"
    session_provider: Literal["memory", "sqlite", "dynamodb"] = "sqlite"
    facts_provider: Literal["sqlite", "postgres"] = "sqlite"

    # Local persistence (zero cloud cost)
    local_data_dir: str = "./data/store"
    sqlite_db_path: str = "./data/au_compass.db"
    database_url: str = ""

    # AWS ap-south-1 settings
    aws_region: str = "ap-south-1"
    s3_bucket_name: str = ""
    dynamodb_sessions_table: str = "au-compass-sessions"
    dynamodb_crawl_table: str = "au-compass-crawl-jobs"
    bedrock_model_id: str = "anthropic.claude-3-5-sonnet-20240620-v1:0"
    bedrock_guardrail_id: str = ""
    bedrock_guardrail_version: str = "DRAFT"

    # Optional OpenAI-compatible settings
    openai_api_key: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = "gpt-4o-mini"

    # Hard budget & performance controls
    max_output_tokens: int = Field(default=512, ge=64, le=2048)
    max_context_passages: int = Field(default=5, ge=1, le=12)
    request_timeout_seconds: float = Field(default=15.0, ge=1.0, le=60.0)
    rate_limit_per_minute: int = Field(default=60, ge=5, le=1000)
    session_ttl_seconds: int = Field(default=1800, ge=60, le=86400)
    crawl_interval_hours: int = Field(default=24, ge=1, le=168)
    min_evidence_score: float = Field(default=0.18, ge=0.0, le=1.0)

    # Approved source controls
    allowed_domains: str = "www.au.bank.in,au.bank.in,www.aubank.in,aubank.in"
    sitemap_url: str = "https://www.au.bank.in/sitemap.xml"

    # Security & CORS
    cors_origins: str = "*"
    admin_api_token: str = "local-admin-dev-token"
    admin_token_param_name: str = ""
    snapshot_root_dir: str = "./sample-snapshot"

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        if self.app_env in {"staging", "prod", "aws"}:
            if not self.admin_api_token or self.admin_api_token == "local-admin-dev-token":
                raise ValueError(
                    "Production/staging/aws APP_ENV must set a strong non-default ADMIN_API_TOKEN."
                )
            if len(self.admin_api_token) < 16:
                raise ValueError(
                    "Production/staging/aws ADMIN_API_TOKEN must be at least 16 characters."
                )
            if "*" in self.cors_origin_list:
                raise ValueError(
                    "Production/staging/aws APP_ENV must not allow wildcard CORS_ORIGINS='*'."
                )
        return self

    @property
    def allowed_domain_list(self) -> list[str]:
        return [d.strip().lower() for d in self.allowed_domains.split(",") if d.strip()]

    @property
    def cors_origin_list(self) -> list[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        return origins or ["*"]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached singleton settings instance."""
    return Settings()
