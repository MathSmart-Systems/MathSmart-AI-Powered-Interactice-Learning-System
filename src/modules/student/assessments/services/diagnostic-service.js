/**
 * Diagnostic assessment service.
 *
 * Speaks the canonical MathSmart REST contract in `docs/API_ROUTES.md` section 5.
 *
 * No student identifier is ever sent from the browser. The backend derives the
 * caller from the verified `sub` claim on the access token, so ownership is a
 * server-side decision. `student_id` is only ever read back from the API.
 */

import diagnosticMock from "@/data/diagnostic.mock.json";
import submitMock from "@/data/submit.mock.json";
import { getApiUrl, USE_MOCK } from "./api-config.js";
import { createClient } from "@/lib/supabase/client";
import { newIdempotencyKey } from "../utils/reconciliation.js";
import {
  buildFeedbackPayload,
  fallbackMessage,
  getMockFeedback,
} from "./diagnostic-feedback.js";
import { previewFromSummary } from "../utils/catalogue.js";

export { fallbackMessage, newIdempotencyKey };
/** `mastery_band` vocabulary from the canonical enum table. */
export const MASTERY_BAND = Object.freeze({
  MASTERED: "Mastered",
  DEVELOPING: "Developing",
  NEEDS_IMPROVEMENT: "Needs Improvement",
});

/** Published `question_type` values supported by the canonical diagnostic UI. */
export const QUESTION_TYPE = Object.freeze({
  MULTIPLE_CHOICE: "multiple_choice",
  NUMBER_INPUT: "number_input",
  FILL_BLANK: "fill_blank",
});

const SUPPORTED_QUESTION_TYPES = new Set(Object.values(QUESTION_TYPE));

/** Error carrying a message that is safe to show a learner. */
export class AssessmentError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message);
    this.name = "AssessmentError";
    this.status = status;
    this.code = code;
  }
}

const REQUEST_TIMEOUT_MS = 10_000;
const delay = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the current access token so it can be forwarded to FastAPI.
 *
 * This is a transport concern, not an authorization one: nothing here trusts the
 * token's contents. The backend verifies the signature and derives the actor,
 * and the route is already gated by the workspace layout and the session proxy.
 */
async function accessToken() {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getSession();

  if (error || !data?.session?.access_token) {
    throw new AssessmentError("Your session has expired. Please sign in again.", {
      status: 401,
    });
  }

  return data.session.access_token;
}

async function request(path, { method = "GET", body, idempotencyKey, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  let apiUrl;

  try {
    apiUrl = getApiUrl(path);
  } catch {
    throw new AssessmentError(
      "MathSmart is not configured for this environment. Please tell your teacher.",
      { code: "api_not_configured" },
    );
  }

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${await accessToken()}`,
  };

  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  let response;

  try {
    response = await fetch(apiUrl, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new AssessmentError(
      "We could not reach MathSmart. Check your connection and try again.",
    );
  }

  // A body is optional on some responses, and an error page may not be JSON.
  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    throw new AssessmentError(
      payload?.error?.message || fallbackMessage(response.status),
      { status: response.status, code: payload?.error?.code ?? null },
    );
  }

  return payload?.data ?? null;
}

/**
 * Answer choices reach us either as plain strings (the fixture) or as objects
 * (the API). The UI only ever sees `{ key, label }`.
 */
function toOptions(choices) {
  if (!Array.isArray(choices)) return [];

  return choices
    .map((choice) => {
      if (choice === null || choice === undefined) return null;

      if (typeof choice === "string" || typeof choice === "number") {
        return { key: String(choice), label: String(choice) };
      }

      const key = choice.key ?? choice.id ?? choice.value ?? null;
      const label = choice.label ?? choice.text ?? choice.value ?? null;

      if (key === null || label === null) return null;

      return { key: String(key), label: String(label) };
    })
    .filter(Boolean);
}

/** Canonical question delivery shape -> the domain-grouped shape the UI renders. */
function toDiagnosticView(attempt) {
  const questions = Array.isArray(attempt?.questions) ? attempt.questions : [];
  const groups = new Map();

  for (const question of questions) {
    const competencyId = question?.competency_id ?? "uncategorised";

    if (!groups.has(competencyId)) {
      groups.set(competencyId, {
        domain: question?.competency_name ?? "General",
        competency_id: competencyId,
        questions: [],
      });
    }

    const group = groups.get(competencyId);
    const questionType = question?.type ?? QUESTION_TYPE.MULTIPLE_CHOICE;

    if (!SUPPORTED_QUESTION_TYPES.has(questionType)) {
      throw new AssessmentError(
        "This diagnostic contains a question format that is not supported yet. Please tell your teacher.",
        { code: "unsupported_question_type" },
      );
    }

    group.questions.push({
      question_id: question?.id,
      question_text: question?.text ?? "",
      question_type: questionType,
      options: toOptions(question?.choices),
      order_index: Number(question?.position) || questions.indexOf(question) + 1,
    });
  }

  const domains = [...groups.values()];

  return {
    attempt_id: attempt?.attempt_id ?? null,
    total_questions: attempt?.assessment?.total_questions ?? questions.length,
    time_limit_minutes: attempt?.assessment?.duration_minutes ?? 60,
    domains,
    started_at: attempt?.started_at ?? null,
    saved_answers: attempt?.saved_answers ?? {},
  };
}

function bandFor(value) {
  const band = String(value ?? "").trim().toLowerCase();

  if (band === "mastered") return MASTERY_BAND.MASTERED;
  if (band === "developing") return MASTERY_BAND.DEVELOPING;
  if (band === "needs improvement") return MASTERY_BAND.NEEDS_IMPROVEMENT;

  return null;
}

/**
 * Safely parses an integer count, returning ``null`` when the value is absent.
 *
 * Using ``|| 0`` would swallow a genuine zero; ``Number(null)`` is 0 but
 * should be treated as unknown. The DB schema enforces ``max_score >= 1``, so
 * a 0 here always means the field was not populated.
 */
function toInt(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** Canonical scored-attempt shape -> the report shape the UI renders. */
function toReportView(result) {
  const competencies = Array.isArray(result?.competency_results)
    ? result.competency_results
    : [];

  // Sum integer counts from each competency. If competency_results is empty
  // (e.g. the attempt was read back before the grading function populated the
  // table, or RLS is blocking the join), fall through to null so the UI can
  // display "—" rather than a misleading 0/0.
  let totalScore = null;
  let maxScore = null;
  if (competencies.length > 0) {
    totalScore = competencies.reduce((sum, entry) => sum + (toInt(entry?.raw_score) ?? 0), 0);
    maxScore = competencies.reduce((sum, entry) => sum + (toInt(entry?.max_score) ?? 0), 0);
    // If the sums are still 0 (DB returned zeros for all rows), treat as unknown.
    if (maxScore === 0) {
      totalScore = null;
      maxScore = null;
    }
  }

  // overall_score is a 0–100 percentage stored as numeric(5,2) by the DB.
  // Prefer it as the canonical percentage; fall back to computing from the
  // integer counts only when overall_score is absent.
  const percentage =
    typeof result?.overall_score === "number"
      ? result.overall_score
      : maxScore != null && maxScore > 0
        ? Math.round((totalScore / maxScore) * 1000) / 10
        : 0;

  return {
    attempt_id: result?.attempt_id ?? null,
    status: result?.status ?? null,
    total_score: totalScore,
    max_score: maxScore,
    percentage,
    domain_scores: competencies.map((entry) => {
      const band = bandFor(entry?.mastery_band);
      const entryRaw = toInt(entry?.raw_score);
      const entryMax = toInt(entry?.max_score);

      return {
        domain: entry?.competency_name ?? "Competency",
        competency_id: entry?.competency_id ?? null,
        score: entryRaw,
        max_score: entryMax,
        percentage: Number(entry?.percentage) || 0,
        mastery_band: band,
        // Null band (unknown mastery) is also treated as a gap.
        gap_identified: band !== MASTERY_BAND.MASTERED,
      };
    }),
    recommended_learning_path: Array.isArray(result?.recommended_learning_path)
      ? result.recommended_learning_path
      : [],
    next_action: result?.next_action ?? null,
  };
}

const MOCK_ASSESSMENT_ID = "mock-diagnostic";
let mockAttempt = null;
let mockResult = null;

function mockDiagnosticPreview() {
  return {
    assessment_id: MOCK_ASSESSMENT_ID,
    title: "Grade 6 Mathematics Diagnostic Assessment",
    total_questions: diagnosticMock.total_questions,
    time_limit_minutes: diagnosticMock.time_limit_minutes,
    latest_attempt_id: mockAttempt?.attempt_id ?? mockResult?.attempt_id ?? null,
    latest_status: mockResult?.status ?? (mockAttempt ? "in_progress" : null),
    diagnostic_status: mockResult ? "completed" : mockAttempt ? "in_progress" : "not_started",
    reassessment_eligible: false,
    reassessment_reason: null,
  };
}

function mockDiagnosticView() {
  if (!mockAttempt) {
    mockAttempt = {
      attempt_id: `mock-attempt-${Date.now()}`,
      started_at: new Date().toISOString(),
      saved_answers: {},
    };
  }

  return {
    ...mockAttempt,
    total_questions: diagnosticMock.total_questions,
    time_limit_minutes: diagnosticMock.time_limit_minutes,
    domains: diagnosticMock.domains.map((domain) => ({
      domain: domain.domain,
      competency_id: domain.competency_id,
      questions: domain.questions.map((question) => ({
        question_id: question.question_id,
        question_text: question.question_text,
        question_type: QUESTION_TYPE.MULTIPLE_CHOICE,
        options: toOptions(question.options),
        order_index: question.order_index,
      })),
    })),
  };
}

function mockReportView(attemptId) {
  return {
    attempt_id: attemptId ?? `mock-attempt-${Date.now()}`,
    status: "scored",
    total_score: submitMock.total_score,
    max_score: submitMock.max_score,
    percentage: submitMock.percentage,
    domain_scores: submitMock.domain_scores.map((entry) => {
      const band = bandFor(entry.mastery_level);

      return {
        domain: entry.domain,
        competency_id: entry.competency_id,
        score: entry.score,
        max_score: entry.max_score,
        percentage: entry.percentage,
        mastery_band: band,
        gap_identified: band !== MASTERY_BAND.MASTERED,
      };
    }),
    recommended_learning_path: [],
    next_action: { type: "dashboard", label: "Return to Dashboard" },
  };
}

/**
 * Selects the single best published diagnostic from a list of candidates.
 *
 * Priority:
 *  1. The one the caller has an in-progress attempt on (resume).
 *  2. The one the caller has already scored (show report).
 *  3. The first in the list (alphabetical by title from the API).
 *
 * When more than one candidate exists a console warning is emitted so the
 * Teacher/Administrator knows to archive the extras, but the learner is not
 * blocked — the system is designed to have exactly one published diagnostic
 * per grade, and this is a graceful degradation.
 */
function selectDiagnostic(matching) {
  if (matching.length === 0) return null;

  if (matching.length > 1) {
    console.warn(
      `[MathSmart] ${matching.length} published diagnostics found for this grade. ` +
        "Only one should be published at a time. " +
        "The Teacher/Administrator should archive the extras.",
    );
  }

  // Resume an in-progress attempt if one exists.
  const inProgress = matching.filter((e) => e?.latest_status === "in_progress");
  if (inProgress.length > 0) return inProgress[0];

  // Prefer one already scored over a fresh one.
  const scored = matching.filter((e) => e?.latest_status === "scored");
  if (scored.length > 0) return scored[0];

  return matching[0];
}

/** Load the learner's one published diagnostic without starting its clock. */
export async function loadDiagnostic() {
  if (USE_MOCK) {
    await delay(300);
    return mockDiagnosticPreview();
  }

  const me = await request("/students/me");
  const gradeId = me?.grade_id ?? null;

  if (!gradeId) {
    throw new AssessmentError(
      "Your learner profile does not have a grade yet. Please ask your teacher to update it.",
      { code: "learner_grade_missing" },
    );
  }

  const query = new URLSearchParams({
    type: "diagnostic",
    grade_id: gradeId,
    status: "published",
    page_size: "100",
  });
  const assessments = await request(`/assessments?${query.toString()}`);
  const matching = (Array.isArray(assessments) ? assessments : []).filter(
    (entry) =>
      entry?.type === "diagnostic" &&
      String(entry?.grade_id) === String(gradeId) &&
      entry?.status === "published",
  );

  const diagnostic = selectDiagnostic(matching);
  if (!diagnostic?.id) {
    throw new AssessmentError(
      "No diagnostic assessment has been published for your grade yet.",
      { status: 404 },
    );
  }

  // Fetch the learner's diagnostic standing. The /me endpoint returns the
  // standing for their grade's diagnostic regardless of assessment_id, so no
  // query parameter is needed or accepted.
  let status = null;
  try {
    status = await request("/diagnostic-status/me");
  } catch (error) {
    if (error instanceof AssessmentError && (error.status === 404 || error.code === "not_found")) {
      // No learner profile yet or no diagnostic row — treat as not_started.
      status = null;
    } else {
      throw error;
    }
  }

  // Scope status and attempt ID to the selected diagnostic assessment
  const diagnosticStatus =
    diagnostic.latest_status === "scored"
      ? "completed"
      : diagnostic.latest_status === "in_progress"
        ? "in_progress"
        : status?.status ??
          me?.diagnostic_status ??
          "not_started";

  return {
    assessment_id: diagnostic.id,
    title: diagnostic.title,
    // The same field `previewFromSummary` carries for a named paper. Absent
    // on a payload from before the API sent it, which reads as ready — the
    // start route still refuses what it must.
    is_ready: diagnostic.is_ready !== false && diagnostic.availability !== "not_ready",
    total_questions: diagnostic.total_questions ?? 0,
    time_limit_minutes: diagnostic.duration_minutes ?? 60,
    latest_attempt_id: diagnostic.latest_attempt_id ?? status?.latest_attempt_id ?? null,
    latest_status: diagnostic.latest_status ?? null,
    diagnostic_status: diagnosticStatus,
    reassessment_eligible: status?.reassessment_eligible === true,
    reassessment_reason: status?.reassessment_reason ?? null,
  };
}

/**
 * The standing of one named assessment, for the dynamic route.
 *
 * `loadDiagnostic` above answers a different question — "which diagnostic is
 * mine?" — by searching the catalogue for the learner's grade. That is right
 * for `/student/assessments/diagnostic`, and useless for a unit quiz, which
 * the learner has already chosen by the time they arrive.
 *
 * The two produce the same shape, so the player does not have to know which
 * one it was given. The teacher's written reason for a retake is only ever
 * attached to a diagnostic, so the standing endpoint is consulted for that
 * alone, and a failure there costs the sentence rather than the paper.
 */
export async function loadAssessmentPreview(assessmentId) {
  if (!assessmentId) {
    throw new AssessmentError("This assessment could not be found.", { status: 404 });
  }

  const summary = await request(`/assessments/${assessmentId}`);
  if (!summary?.id) {
    throw new AssessmentError("This assessment could not be found.", { status: 404 });
  }

  let status = null;
  if (summary.type === "diagnostic") {
    try {
      status = await request("/diagnostic-status/me");
    } catch (error) {
      if (!(error instanceof AssessmentError)) throw error;
      // The reason a teacher typed is a courtesy, not a gate. Losing it must
      // not stop a learner sitting a paper the catalogue says is open.
      status = null;
    }
  }

  const preview = previewFromSummary(summary, status);
  if (!preview) {
    throw new AssessmentError("This assessment could not be found.", { status: 404 });
  }
  return preview;
}


/** Reads a completed attempt so its report remains available after navigation/reload. */
export async function loadDiagnosticResult(attemptId) {
  if (USE_MOCK) {
    await delay(200);
    if (mockResult?.attempt_id === attemptId) return mockResult;
    throw new AssessmentError("Your completed diagnostic result could not be found.", {
      status: 404,
    });
  }

  if (!attemptId) {
    throw new AssessmentError("Your completed diagnostic result could not be found.", {
      status: 404,
    });
  }

  const result = await request(`/assessment-attempts/${attemptId}`);
  return toReportView(result);
}

/** Starts a new attempt or resumes the already-open attempt. */
export async function startDiagnostic(assessmentId = MOCK_ASSESSMENT_ID) {
  if (USE_MOCK) {
    await delay(400);
    return mockDiagnosticView();
  }

  if (!assessmentId) {
    throw new AssessmentError("The diagnostic assessment is not available yet.", {
      status: 404,
    });
  }

  const attempt = await request(`/assessments/${assessmentId}/attempts`, {
    method: "POST",
  });

  return toDiagnosticView(attempt);
}

/** Persist partial answers without grading the attempt. */
export async function saveDiagnosticAnswers({ attemptId, answers }) {
  if (USE_MOCK) {
    await delay(150);
    if (mockAttempt?.attempt_id === attemptId) {
      mockAttempt.saved_answers = {
        ...mockAttempt.saved_answers,
        ...Object.fromEntries(answers.map((entry) => [entry.question_id, entry.answer])),
      };
    }
    return { attempt_id: attemptId, saved: answers.length };
  }

  if (!attemptId) {
    throw new AssessmentError("This attempt is no longer active. Reload the page.");
  }

  return request(`/assessment-attempts/${attemptId}`, {
    method: "PATCH",
    body: { answers },
  });
}

/**
 * Finalizes an attempt. Scoring, persistence, and learning-path generation all
 * happen server-side; nothing here grades anything.
 */
export async function submitDiagnostic({ attemptId, answers, idempotencyKey }) {
  if (USE_MOCK) {
    await delay(600);
    if (mockResult?.attempt_id === attemptId) return mockResult;
    if (mockAttempt?.attempt_id !== attemptId) {
      throw new AssessmentError("This attempt is no longer active. Reload the page.");
    }
    mockResult = mockReportView(attemptId);
    mockAttempt = null;
    return mockResult;
  }

  if (!attemptId) {
    throw new AssessmentError(
      "This attempt is no longer active. Reload the page and start again.",
    );
  }

  const result = await request(`/assessment-attempts/${attemptId}/submit`, {
    method: "POST",
    idempotencyKey,
    body: { answers },
  });

  return toReportView(result);
}

/**
 * Advisory Gemini AI student feedback on a scored diagnostic assessment.
 *
 * Calls POST /api/v1/ai/student-feedback.
 * Only advisory: scores and mastery are determined deterministically
 * in the database and passed as inputs. Never throws on Gemini errors or
 * 503 unavailability; falls back cleanly.
 */
export async function getStudentFeedback({
  competencyId = null,
  score = null,
  masteryBand = null,
  displayContext = null,
} = {}) {
  if (USE_MOCK) {
    await delay(350);
    return getMockFeedback({ score });
  }

  const payload = buildFeedbackPayload({
    competencyId,
    score,
    masteryBand,
    displayContext,
  });

  try {
    const data = await request("/ai/student-feedback", {
      method: "POST",
      body: payload,
    });
    return data;
  } catch (error) {
    console.warn("[MathSmart] AI student feedback unavailable:", error?.message || error);
    return null;
  }
}


/**
 * The per-question verdicts for a closed attempt.
 *
 * A score on its own teaches nothing: told 6 out of 10 and shown no item, a
 * learner has no way to know what to study. This is deliberately read from the
 * server rather than reassembled from whatever the player still has in memory,
 * because the report is also reachable from the history list days later, when
 * the player holds nothing at all.
 *
 * What comes back is the question, the learner's own answer, and the verdict
 * the database recorded at submission. It does not include the correct answer,
 * and cannot: the column that holds it is not granted to the API connection.
 */
export async function loadAttemptReview(attemptId, { timeoutMs } = {}) {
  if (!attemptId) {
    throw new AssessmentError("This attempt could not be found.", { status: 404 });
  }

  if (USE_MOCK) {
    await delay(200);
    return [];
  }

  const data = await request(`/assessment-attempts/${attemptId}/review`, { timeoutMs });
  return Array.isArray(data) ? data : [];
}

/**
 * Advisory Gemini wording for one question the learner got wrong.
 *
 * Calls POST /api/v1/ai/incorrect-answer-explanation, and only ever after the
 * deterministic verdict already exists — correctness is an input to this call,
 * never an output of it. The endpoint returns an explanation and no verdict
 * field at all, so nothing it says can change what the learner was scored.
 *
 * Never throws. Gemini disabled, switched off in settings, timed out, rate
 * limited or answering with a shape we did not expect all arrive as the same
 * 503, and all of them mean the same thing here: the learner keeps their
 * result and loses an optional sentence.
 */
export async function getAnswerExplanation({
  questionText = null,
  submittedAnswer = null,
  isCorrect = null,
  competencyId = null,
} = {}) {
  if (!questionText) return null;

  if (USE_MOCK) {
    await delay(300);
    return {
      explanation:
        "Sample explanation: check each step again and compare it with the worked example in your lesson.",
      provider: "mock",
      model: "mock-gemini-model",
    };
  }

  try {
    return await request("/ai/incorrect-answer-explanation", {
      method: "POST",
      body: {
        question_text: String(questionText).slice(0, 2000),
        submitted_answer: submittedAnswer ?? null,
        is_correct: isCorrect,
        competency_id: competencyId ?? null,
      },
    });
  } catch (error) {
    console.warn("[MathSmart] AI answer explanation unavailable:", error?.message || error);
    return null;
  }
}
