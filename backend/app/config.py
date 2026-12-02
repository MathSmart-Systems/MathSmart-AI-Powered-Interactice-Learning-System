"""Validated server environment settings.

Read from the process environment only. There is deliberately no `env_file`:
the deployment is responsible for loading `.env` into the environment, and this
module never opens that file.

Every credential is a `SecretStr`, so it cannot be rendered by accident into a
log line, a traceback, an error response, or a debugger frame. Reading a
credential is always an explicit `.get_secret_value()` call, which is greppable.
"""

from __future__ import annotations

import re
from functools import lru_cache

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Server-side configuration for the MathSmart backend."""

    model_config = SettingsConfigDict(
        case_sensitive=False, extra="ignore", hide_input_in_errors=True
    )

    # Supabase, as the backend sees it.
    supabase_url: str
    supabase_secret_key: SecretStr
    supabase_db_url: SecretStr
    supabase_jwks_url: str
    supabase_jwt_issuer: str
    supabase_jwt_audience: str = "authenticated"

    # Gemini is advisory. Grading, mastery, progression and intervention triggers
    # are deterministic and must work with this disabled, so the credential and
    # the model are optional until it is switched on.
    gemini_enabled: bool = False
    gemini_api_key: SecretStr | None = None
    gemini_model: str | None = None
    gemini_timeout_seconds: float = Field(default=8.0, gt=0, le=120)

    # CORS allowed origins. Deliberately explicit: credentials and authorization
    # headers must not be accepted from arbitrary origins.
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    @property
    def allowed_origins(self) -> list[str]:
        """Parse allowed origins from a comma-delimited string or a JSON array string.

        The wildcard ``*`` is never permitted: this API uses explicit
        ``Authorization: Bearer`` headers and the CORS middleware is configured
        with ``allow_credentials=True``, so accepting every origin would
        violate the repository's explicit-origin contract.
        """
        raw = self.cors_origins.strip()
        if raw.startswith("[") and raw.endswith("]"):
            import json

            try:
                parsed = json.loads(raw)
            except (json.JSONDecodeError, TypeError):
                pass
            else:
                if isinstance(parsed, list):
                    origins = [
                        item
                        for o in parsed
                        if (item := str(o).strip()) and item != "*"
                    ]
                    if not origins:
                        raise ValueError("CORS_ORIGINS must not be empty or contain only wildcards")
                    return origins
        origins = [o.strip() for o in raw.split(",") if o.strip() and o.strip() != "*"]
        if not origins:
            raise ValueError("CORS_ORIGINS must not be empty or contain only wildcards")
        return origins

    @model_validator(mode="after")
    def _gemini_is_completely_configured_or_off(self) -> Settings:
        if not self.gemini_enabled:
            return self
        if self.gemini_api_key is None or not self.gemini_api_key.get_secret_value().strip():
            raise ValueError("GEMINI_ENABLED is true but GEMINI_API_KEY is not set")
        if not self.gemini_model:
            raise ValueError("GEMINI_ENABLED is true but GEMINI_MODEL is not set")
        return self

    @field_validator("gemini_model")
    @classmethod
    def validate_gemini_model(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        model = value.strip().removeprefix("models/")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", model):
            raise ValueError("GEMINI_MODEL must be a model ID, not a URL or path")
        return model


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """The process-wide settings, resolved once."""
    return Settings()
