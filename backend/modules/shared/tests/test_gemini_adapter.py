"""The Gemini adapter is advisory, and everything about it is a failure path.

Every test here asserts one of two things: the deterministic caller keeps
working when Gemini does not, or nothing sensitive leaves the process.
"""

import json
from decimal import Decimal

import httpx
import pytest
from pydantic import SecretStr

from app.config import Settings
from modules.shared.gemini_adapter import AdvisoryResult, GeminiAdapter, redact_evidence

BASE = {
    "supabase_url": "https://example.supabase.co",
    "supabase_secret_key": SecretStr("sb_secret"),
    "supabase_db_url": SecretStr("postgresql://u:p@127.0.0.1:5432/postgres"),
    "supabase_jwks_url": "https://example.supabase.co/auth/v1/.well-known/jwks.json",
    "supabase_jwt_issuer": "https://example.supabase.co/auth/v1",
}

SUCCESS_BODY = {
    "candidates": [{
        "content": {"parts": [{"text": "Try grouping the terms before multiplying."}]},
        "finishReason": "STOP",
    }],
}


def settings(**overrides) -> Settings:
    return Settings(**{**BASE, **overrides})


def enabled_settings(**overrides) -> Settings:
    return settings(
        gemini_enabled=True,
        gemini_api_key=SecretStr("gsk_do_not_leak"),
        gemini_model="test-model",
        **overrides,
    )


def client_for(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_disabled_gemini_returns_no_advice_and_makes_no_call():
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json=SUCCESS_BODY)

    adapter = GeminiAdapter(settings(), client=client_for(handler))

    assert await adapter.advise(purpose="student_feedback", evidence={"score": 40}) is None
    assert calls == []


async def test_enabled_gemini_returns_labelled_advice_with_provenance():
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(200, json=SUCCESS_BODY))
    )

    result = await adapter.advise(purpose="student_feedback", evidence={"score": 40})

    assert isinstance(result, AdvisoryResult)
    assert result.text == "Try grouping the terms before multiplying."
    assert result.provider == "gemini"
    assert result.model == "test-model"
    assert result.generated_at is not None


async def test_a_timeout_yields_no_advice_rather_than_an_error():
    def handler(request):
        raise httpx.ReadTimeout("too slow", request=request)

    adapter = GeminiAdapter(enabled_settings(), client=client_for(handler))

    assert await adapter.advise(purpose="student_feedback", evidence={}) is None


def _status_handler(status):
    return lambda request: httpx.Response(status, json={"error": "nope"})


@pytest.mark.parametrize("status", [400, 401, 429, 500, 503])
async def test_an_unhappy_response_yields_no_advice(status):
    adapter = GeminiAdapter(enabled_settings(), client=client_for(_status_handler(status)))

    assert await adapter.advise(purpose="student_feedback", evidence={}) is None


async def test_a_malformed_body_yields_no_advice():
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(200, json={"unexpected": 1}))
    )

    assert await adapter.advise(purpose="student_feedback", evidence={}) is None


async def test_a_transport_failure_yields_no_advice():
    def handler(request):
        raise httpx.ConnectError("no route", request=request)

    adapter = GeminiAdapter(enabled_settings(), client=client_for(handler))

    assert await adapter.advise(purpose="student_feedback", evidence={}) is None


async def test_the_credential_is_sent_as_a_header_and_never_returned():
    seen = {}

    def handler(request):
        seen["api_key"] = request.headers.get("x-goog-api-key")
        seen["url"] = str(request.url)
        seen["authorization"] = request.headers.get("authorization")
        seen["body"] = request.content.decode()
        return httpx.Response(200, json=SUCCESS_BODY)

    adapter = GeminiAdapter(enabled_settings(), client=client_for(handler))
    result = await adapter.advise(purpose="student_feedback", evidence={"score": 40})

    assert seen["api_key"] == "gsk_do_not_leak"
    assert seen["authorization"] is None
    assert seen["url"] == (
        "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent"
    )
    assert "gsk_do_not_leak" not in seen["url"]
    assert "gsk_do_not_leak" not in seen["body"]
    assert "gsk_do_not_leak" not in repr(result)
    assert "gsk_do_not_leak" not in repr(adapter)


async def test_the_prompt_carries_no_identifying_or_secret_evidence():
    seen = {}

    def handler(request):
        seen["body"] = request.content.decode()
        return httpx.Response(200, json=SUCCESS_BODY)

    adapter = GeminiAdapter(enabled_settings(), client=client_for(handler))
    await adapter.advise(
        purpose="teacher_insight",
        evidence={
            "full_name": "Maria Santos",
            "email": "maria@example.test",
            "access_token": "tok_123",
            "competency_code": "M6NS-IA-1",
            "current_score": 40,
        },
    )

    assert "Maria Santos" not in seen["body"]
    assert "maria@example.test" not in seen["body"]
    assert "tok_123" not in seen["body"]
    assert "M6NS-IA-1" in seen["body"]


def test_redaction_strips_identity_and_secrets_but_keeps_evidence():
    redacted = redact_evidence(
        {
            "full_name": "Maria Santos",
            "email": "maria@example.test",
            "avatar_url": "https://example.test/a.png",
            "api_key": "gsk_x",
            "password": "hunter2",
            "refresh_token": "tok",
            "competency_code": "M6NS-IA-1",
            "current_score": Decimal("40"),
            "incorrect_patterns": ["subtracts before multiplying"],
        }
    )

    assert set(redacted) == {"competency_code", "current_score", "incorrect_patterns"}


def test_redaction_reaches_into_nested_evidence():
    redacted = redact_evidence({"learner": {"full_name": "Maria", "current_score": 40}})

    assert redacted == {"learner": {"current_score": 40}}


def test_redaction_reaches_into_lists_of_evidence():
    """Evidence leaves the process, so a name inside a list is still a leak."""
    redacted = redact_evidence(
        {"incorrect_attempts": [{"full_name": "Maria", "competency_code": "M6NS-IA-1"}]}
    )

    assert redacted == {"incorrect_attempts": [{"competency_code": "M6NS-IA-1"}]}


def test_redaction_reaches_through_tuples_and_deeper_nesting():
    redacted = redact_evidence({"groups": ({"members": [{"email": "a@b.test", "score": 40}]},)})

    assert redacted == {"groups": [{"members": [{"score": 40}]}]}


def test_redaction_leaves_a_list_of_scalars_alone():
    redacted = redact_evidence({"incorrect_patterns": ["subtracts first", "regroups twice"]})

    assert redacted == {"incorrect_patterns": ["subtracts first", "regroups twice"]}


async def test_gemini_request_carries_system_instructions_and_token_budget():
    seen = {}

    def handler(request):
        seen["body"] = json.loads(request.content)
        seen["timeout"] = request.extensions["timeout"]
        return httpx.Response(200, json=SUCCESS_BODY)

    adapter = GeminiAdapter(enabled_settings(), client=client_for(handler))
    await adapter.advise(
        purpose="student feedback", evidence={"score": 40},
        instructions="Keep it brief.", max_tokens=600,
    )
    body = seen["body"]
    system = body["systemInstruction"]["parts"][0]["text"]
    assert "never authoritative" in system
    assert "Keep it brief." in system
    assert body["contents"][0]["role"] == "user"
    assert "40" in body["contents"][0]["parts"][0]["text"]
    assert body["generationConfig"]["maxOutputTokens"] == 600
    assert seen["timeout"]["read"] == 8


@pytest.mark.parametrize("body", [
    None, [], {"candidates": None}, {"candidates": []},
    {"candidates": [None]}, {"candidates": [{"finishReason": "STOP", "content": None}]},
    {"candidates": [{"finishReason": "STOP", "content": {"parts": [None]}}]},
    {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": 12}]}}]},
    {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": " "}]}}]},
    {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"functionCall": {}}]}}]},
    {"promptFeedback": {"blockReason": "SAFETY"}, **SUCCESS_BODY},
    {"promptFeedback": None, **SUCCESS_BODY},
])
async def test_invalid_or_blocked_content_yields_no_advice(body):
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(200, json=body))
    )
    assert await adapter.advise(purpose="student feedback", evidence={}) is None


@pytest.mark.parametrize("finish_reason", [None, "MAX_TOKENS", "SAFETY", "RECITATION", "OTHER"])
async def test_incomplete_or_refused_candidates_are_not_displayed(finish_reason):
    body = {"candidates": [{
        "finishReason": finish_reason,
        "content": {"parts": [{"text": "Partial or refused content"}]},
    }]}
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(200, json=body))
    )
    assert await adapter.advise(purpose="student feedback", evidence={}) is None


async def test_visible_parts_are_joined_without_exposing_thinking():
    body = {"candidates": [{
        "finishReason": "STOP",
        "content": {"parts": [
            {"text": "Private reasoning", "thought": True},
            {"text": "Try grouping "}, {"text": "the terms."},
        ]},
    }]}
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(200, json=body))
    )
    result = await adapter.advise(purpose="student feedback", evidence={})
    assert result.text == "Try grouping the terms."


async def test_upstream_error_body_never_reaches_logs(caplog):
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(
            401, text="gsk_do_not_leak learner@example.test"
        )),
    )
    assert await adapter.advise(purpose="student feedback", evidence={}) is None
    assert "gsk_do_not_leak" not in caplog.text
    assert "learner@example.test" not in caplog.text


async def test_candidate_safety_block_overrides_visible_text():
    candidate = {**SUCCESS_BODY["candidates"][0], "safetyRatings": [{"blocked": True}]}
    adapter = GeminiAdapter(
        enabled_settings(), client=client_for(lambda r: httpx.Response(
            200, json={"candidates": [candidate]}
        )),
    )
    assert await adapter.advise(purpose="student feedback", evidence={}) is None
