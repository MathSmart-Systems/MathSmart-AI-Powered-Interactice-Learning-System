"""The operator probe prints status and field names, never credentials or text."""

import pytest

from cli import check_ai
from modules.shared.testing import fake_settings


async def test_disabled_probe_makes_no_provider_call(monkeypatch, capsys):
    def unexpected(*args, **kwargs):
        pytest.fail("A disabled probe must not construct a provider")

    monkeypatch.setattr(check_ai, "GeminiAdapter", unexpected)
    assert await check_ai.check(fake_settings()) == 2
    assert "GEMINI_ENABLED" in capsys.readouterr().out


@pytest.mark.parametrize("available", [True, False])
async def test_probe_reports_only_operational_status(monkeypatch, capsys, available):
    class FakeAdapter:
        def __init__(self, settings):
            pass

        async def advise(self, **kwargs):
            assert kwargs["evidence"] == {
                "grade": "Grade 6 mathematics", "topic": "fractions"
            }
            return object() if available else None

    settings = fake_settings()
    settings.gemini_enabled = True
    monkeypatch.setattr(check_ai, "GeminiAdapter", FakeAdapter)
    assert await check_ai.check(settings) == (0 if available else 1)
    output = capsys.readouterr().out
    assert ("succeeded" if available else "failed") in output
    assert "supabase" not in output.lower()


def test_invalid_config_does_not_render_original_inputs(monkeypatch, capsys):
    from pydantic import BaseModel, ValidationError

    class InvalidInput(BaseModel):
        gemini_timeout_seconds: float

    def invalid_settings():
        try:
            InvalidInput(gemini_timeout_seconds="credential-shaped-do-not-print")
        except ValidationError as error:
            raise error from None

    monkeypatch.setattr(check_ai, "Settings", invalid_settings)
    assert check_ai.main() == 2
    output = capsys.readouterr().out
    assert "GEMINI_TIMEOUT_SECONDS" in output
    assert "credential-shaped-do-not-print" not in output
