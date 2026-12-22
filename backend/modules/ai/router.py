"""Gemini assistance routes.

Advisory, and only advisory. Nothing here decides correctness, a score, a
mastery band, an unlock, an intervention trigger, a role or a permission — and
the routes that do decide those never call these. That is why a failure here is
a plain 503 rather than a problem: the deterministic answer already exists, and
no learning transaction depends on this one succeeding.

The credential and the selected model are `.env` values read by the adapter. No
request can supply either, and no response returns either beyond the model name
the documentation asks for as provenance.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.dependencies import CurrentActor, TeacherAdmin
from middleware.errors import ApiError
from modules.ai import teaching_note
from modules.ai.schemas import (
    AnswerExplanationRequest,
    PatternAnalysisRequest,
    RemediationRequest,
    StudentFeedbackRequest,
    TeacherInsightRequest,
)
from modules.ai.service import (
    SHORT_ADVICE_FORMAT,
    UNAVAILABLE,
    UNAVAILABLE_MESSAGE,
    evidence_from,
    provenance_of,
    request_advice,
    short_advice,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["ai"])

__all__ = ["UNAVAILABLE", "router"]

_ANSWER_TIP_INSTRUCTIONS = (
    "Write a tip for a Grade 6 learner. Explain why the submitted answer is wrong. Then show "
    "what to do next, using the numbers from the question when helpful. If the learner's "
    "method is unclear, explain the rule their answer misses without guessing their method. "
    "Do not give away the final answer or repeat the verdict."
)


async def _short_advice(
    request: Request, *, purpose: str, body: BaseModel, actor: CurrentActor, instructions: str
) -> tuple[str, dict[str, Any]]:
    result = await request_advice(
        request,
        purpose=purpose,
        model=body,
        actor=actor,
        instructions=f"{instructions} {SHORT_ADVICE_FORMAT}",
        max_tokens=700,
    )
    tip = short_advice(result.text)
    if tip is None:
        raise ApiError(503, UNAVAILABLE_MESSAGE, code=UNAVAILABLE)
    return tip, provenance_of(result)


@router.post("/ai/pattern-analysis")
async def pattern_analysis(
    actor: TeacherAdmin, request: Request, body: PatternAnalysisRequest
) -> dict[str, Any]:
    """Advisory analysis of a learner's incorrect attempts."""
    tip, provenance = await _short_advice(
        request, purpose="pattern analysis", body=body, actor=actor,
        instructions=(
            "Tell the teacher which misconception the answers suggest and why. Give one "
            "practice step that addresses it. If evidence is thin, suggest what to check first."
        ),
    )
    return {
        "data": {
            "misconception_summary": tip,
            "root_cause": None,
            "recommended_remediation": None,
            **provenance,
        }
    }


@router.post("/ai/student-feedback")
async def student_feedback(
    actor: CurrentActor, request: Request, body: StudentFeedbackRequest
) -> dict[str, Any]:
    """Suggest a practice step from a result that has already been graded."""
    tip, provenance = await _short_advice(
        request, purpose="student feedback", body=body, actor=actor,
        instructions=(
            "Speak to a Grade 6 learner. Use the recorded results to pick one skill to "
            "practise and explain what to do. Explain a mistake only if the evidence shows it. "
            "When a wrong answer is supplied, explain the rule it misses and a next step. "
            "Never guess the learner's method or give away the final answer. "
            "If no gap is shown, give one way to stretch or check the skill. Skip generic praise."
        ),
    )
    return {
        "data": {
            "feedback_text": tip,
            "friendly_tip": None,
            "encouragement": None,
            **provenance,
        }
    }


@router.post("/ai/incorrect-answer-explanation")
async def incorrect_answer_explanation(
    actor: CurrentActor, request: Request, body: AnswerExplanationRequest
) -> dict[str, Any]:
    """A bounded explanation for a completed answer check.

    The verdict is an input, not an output: this response has no `is_correct`
    and no score, so it cannot change either.
    """
    tip, provenance = await _short_advice(
        request,
        purpose="incorrect answer explanation",
        body=body,
        actor=actor,
        instructions=_ANSWER_TIP_INSTRUCTIONS,
    )
    return {"data": {"explanation": tip, **provenance}}


@router.post("/ai/teacher-insight")
async def teacher_insight(
    actor: TeacherAdmin, request: Request, body: TeacherInsightRequest
) -> dict[str, Any]:
    """A short, structured teaching note about one learner's competency.

    The reply is validated rather than trusted: a gap of at most two
    sentences, at most two pieces of evidence that quote recorded numbers, at
    most three actions and one next check, 150 words in all, with no markup.
    Provider and model stay on the server. A teacher is told the note is an
    advisory AI suggestion, which is all they need, and the model name is
    deployment configuration.
    """
    result = await request_advice(
        request,
        purpose="teacher insight",
        model=body,
        actor=actor,
        instructions=teaching_note.INSTRUCTIONS,
        max_tokens=teaching_note.MAX_TOKENS,
    )
    note = teaching_note.parse_teaching_note(result.text, evidence_from(body))
    if note is None:
        raise ApiError(503, UNAVAILABLE_MESSAGE, code=UNAVAILABLE)

    logger.info(
        "teacher insight generated",
        extra={"provider": result.provider, "model": result.model, "words": note.word_count()},
    )
    return {
        "data": {
            "insight_summary": note.gap,
            "evidence": note.evidence,
            "recommended_actions": note.actions,
            "next_check": note.next_check,
            "learning_gaps": [],
            "suggested_intervention_type": None,
            "urgency_level": None,
        }
    }


@router.post("/ai/remediation-support")
async def remediation_support(
    actor: TeacherAdmin, request: Request, body: RemediationRequest
) -> dict[str, Any]:
    """Advisory remediation suggestions for an educator."""
    tip, provenance = await _short_advice(
        request, purpose="remediation support", body=body, actor=actor,
        instructions=(
            "Name the skill gap the evidence supports and one short practice task to address it. "
            "If evidence is thin, suggest one quick check before choosing practice."
        ),
    )
    return {
        "data": {
            "recommended_module_title": tip,
            "targeted_practice_focus": None,
            "visual_metaphor_advice": None,
            "scaffolding_steps": [],
            **provenance,
        }
    }
