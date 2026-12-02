"""Configuration is the first place a secret can leak, so it is the first thing tested."""

import pytest
from pydantic import ValidationError

from app.config import Settings

BASE_ENV = {
    "SUPABASE_URL": "https://example.supabase.co",
    "SUPABASE_SECRET_KEY": "sb_secret_do_not_render_me",
    "SUPABASE_DB_URL": "postgresql://user:pw@127.0.0.1:5432/postgres",
    "SUPABASE_JWKS_URL": "https://example.supabase.co/auth/v1/.well-known/jwks.json",
    "SUPABASE_JWT_ISSUER": "https://example.supabase.co/auth/v1",
}


def build(monkeypatch, **overrides):
    """Construct a clean Settings instance with isolated environment overrides."""
    for key in (
        *BASE_ENV,
        "SUPABASE_JWT_AUDIENCE",
        "GEMINI_API_KEY",
        "GEMINI_MODEL",
        "GEMINI_ENABLED",
        "GEMINI_TIMEOUT_SECONDS",
        "CORS_ORIGINS",
    ):
        monkeypatch.delenv(key, raising=False)
    for key, value in {**BASE_ENV, **overrides}.items():
        monkeypatch.setenv(key, value)
    return Settings()


def test_secret_key_never_renders(monkeypatch):
    settings = build(monkeypatch)

    assert "sb_secret_do_not_render_me" not in repr(settings)
    assert "sb_secret_do_not_render_me" not in str(settings)


def test_database_url_never_renders(monkeypatch):
    settings = build(monkeypatch)

    assert "pw" not in repr(settings.supabase_db_url)
    assert "postgresql://user:pw" not in str(settings)


def test_secret_key_is_readable_deliberately(monkeypatch):
    settings = build(monkeypatch)

    assert settings.supabase_secret_key.get_secret_value() == "sb_secret_do_not_render_me"


def test_gemini_is_disabled_by_default_and_needs_no_credential(monkeypatch):
    settings = build(monkeypatch)

    assert settings.gemini_enabled is False
    assert settings.gemini_api_key is None


def test_enabling_gemini_without_a_credential_is_rejected(monkeypatch):
    with pytest.raises(ValidationError):
        build(monkeypatch, GEMINI_ENABLED="true", GEMINI_MODEL="some-model")


def test_enabling_gemini_without_a_model_is_rejected(monkeypatch):
    with pytest.raises(ValidationError):
        build(monkeypatch, GEMINI_ENABLED="true", GEMINI_API_KEY="gsk_example")


def test_gemini_credential_never_renders(monkeypatch):
    """Verify Gemini API credentials are masked and never leak in repr or str formats."""
    settings = build(
        monkeypatch, GEMINI_ENABLED="true", GEMINI_API_KEY="gsk_example", GEMINI_MODEL="m"
    )

    assert "gsk_example" not in repr(settings)
    assert "gsk_example" not in str(settings)


def test_gemini_model_resource_name_is_normalized(monkeypatch):
    settings = build(monkeypatch, GEMINI_MODEL=" models/test-model ")
    assert settings.gemini_model == "test-model"


@pytest.mark.parametrize("model", ["../other", "test?key=secret", "https://example.test/model"])
def test_gemini_model_cannot_change_the_request_destination(monkeypatch, model):
    with pytest.raises(ValidationError):
        build(monkeypatch, GEMINI_MODEL=model)


@pytest.mark.parametrize("timeout", ["0", "-1", "121", "nan"])
def test_gemini_timeout_is_bounded(monkeypatch, timeout):
    with pytest.raises(ValidationError):
        build(monkeypatch, GEMINI_TIMEOUT_SECONDS=timeout)


def test_enabling_gemini_with_an_empty_key_is_rejected_without_leaking_inputs(monkeypatch):
    with pytest.raises(ValidationError) as caught:
        build(monkeypatch, GEMINI_ENABLED="true", GEMINI_API_KEY="  ", GEMINI_MODEL="m")
    assert "input_value" not in str(caught.value)


def test_cors_origins_defaults_to_local_nextjs_ports(monkeypatch):
    """Verify default CORS allowed origins target local Next.js ports 3000."""
    settings = build(monkeypatch)

    assert settings.allowed_origins == ["http://localhost:3000", "http://127.0.0.1:3000"]


def test_cors_origins_parses_comma_separated_env(monkeypatch):
    """Verify comma-separated CORS_ORIGINS string is parsed into a list of origins."""
    settings = build(
        monkeypatch,
        CORS_ORIGINS="http://localhost:3000, https://staging.mathsmart.dev",
    )

    assert settings.allowed_origins == [
        "http://localhost:3000",
        "https://staging.mathsmart.dev",
    ]


def test_cors_origins_parses_json_list_env(monkeypatch):
    """Verify JSON array formatted CORS_ORIGINS is parsed into a list of origins."""
    settings = build(
        monkeypatch,
        CORS_ORIGINS='["http://localhost:3000", "https://app.mathsmart.dev"]',
    )

    assert settings.allowed_origins == [
        "http://localhost:3000",
        "https://app.mathsmart.dev",
    ]


def test_cors_origins_rejects_wildcard_in_comma_separated(monkeypatch):
    """Verify that a bare wildcard in comma-separated CORS_ORIGINS is rejected."""
    with pytest.raises(ValueError, match="wildcard"):
        _ = build(monkeypatch, CORS_ORIGINS="*").allowed_origins


def test_cors_origins_rejects_wildcard_in_json_array(monkeypatch):
    """Verify that a bare wildcard inside a JSON-array CORS_ORIGINS is rejected."""
    with pytest.raises(ValueError, match="wildcard"):
        _ = build(monkeypatch, CORS_ORIGINS='["*"]').allowed_origins


def test_cors_origins_filters_wildcard_mixed_with_explicit_origins(monkeypatch):
    """Verify that a wildcard mixed with explicit origins is silently dropped."""
    settings = build(
        monkeypatch,
        CORS_ORIGINS="http://localhost:3000, *, https://staging.mathsmart.dev",
    )

    assert settings.allowed_origins == [
        "http://localhost:3000",
        "https://staging.mathsmart.dev",
    ]
