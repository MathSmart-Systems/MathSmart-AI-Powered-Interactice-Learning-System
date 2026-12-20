"""Exercise the history SQL and HTTP contract offline, including empty SQL pages."""

import json
import sqlite3
from uuid import UUID

import pytest

from modules.shared.testing import ADVISER_HEADERS, LEARNER_HEADERS, FakeConnection, build_client

OWN = str(UUID(int=1))
OTHER = str(UUID(int=2))
RESOURCE = str(UUID(int=3))
DATE = "2026-12-18T09:00:00+08:00"
PATH = "/api/v1/progress/me/history"


class HistoryConnection(FakeConnection):
    """Execute the actual aggregate query over disposable, learner-visible fixtures."""

    def __init__(self):
        super().__init__(value=OWN)
        self.db = sqlite3.connect(":memory:", check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            attach database ':memory:' as app;
            create table app.assessments (assessment_id, assessment_type, title);
            create table app.assessment_attempts (attempt_id, assessment_id, student_id,
                assessment_type_snapshot, assessment_payload, submitted_at, overall_score, status);
            create table app.activities (activity_id, title);
            create table app.activity_attempts (attempt_id, activity_id, student_id, submitted_at,
                score_percentage, status);
            create table app.learning_modules (module_id, title);
            create table app.student_module_progress (progress_id, module_id, student_id,
                completed_at, is_complete);
        """)

    async def fetch(self, query, *args):
        self.calls.append((query, args))
        # SQLite accepts the same numbered parameters as named bindings.
        bindings = {str(i): str(arg) if isinstance(arg, UUID) else arg
                    for i, arg in enumerate(args, start=1)}
        return [dict(row) for row in self.db.execute(query, bindings)]


@pytest.fixture
def history():
    connection = HistoryConnection()
    db = connection.db
    db.execute("insert into app.activities values (?, 'Fraction practice')", (RESOURCE,))
    db.executemany("insert into app.activity_attempts values (?, ?, ?, ?, ?, ?)", [
        (str(UUID(int=i)), RESOURCE, OWN, DATE, 60 + i, "scored") for i in range(10, 22)
    ] + [
        (str(UUID(int=30)), RESOURCE, OWN, None, None, "in_progress"),
        (str(UUID(int=31)), RESOURCE, OTHER, DATE, 100, "scored"),
        (str(UUID(int=32)), RESOURCE, OWN, DATE, 50, "voided"),
    ])
    db.execute("insert into app.assessments values (?, 'diagnostic', 'Current title')", (RESOURCE,))
    db.executemany("insert into app.assessment_attempts values (?, ?, ?, ?, ?, ?, ?, ?)", [
        (str(UUID(int=40)), RESOURCE, OWN, "unit_quiz", json.dumps({"title": "Original quiz"}),
         DATE, 92.25, "scored"),
        (str(UUID(int=41)), RESOURCE, OWN, None, None, DATE, None, "submitted"),
        (str(UUID(int=42)), RESOURCE, OTHER, "diagnostic", None, DATE, 100, "scored"),
    ])
    db.executemany("insert into app.student_module_progress values (?, ?, ?, ?, ?)", [
        (str(UUID(int=50)), RESOURCE, OWN, DATE, True),
        (str(UUID(int=51)), RESOURCE, OTHER, DATE, True),
        (str(UUID(int=52)), str(UUID(int=4)), OWN, None, False),
    ])
    yield build_client(connection)
    db.close()


def test_full_history_paginates_stably_and_keeps_every_repeated_attempt(history):
    data = history.get(PATH, headers=LEARNER_HEADERS).json()["data"]
    next_data = history.get(PATH, params={"page": 2}, headers=LEARNER_HEADERS).json()["data"]
    assert data["student_id"] == OWN
    assert data["counts"] == next_data["counts"] == {
        "all": 15, "lessons": 1, "activities": 12, "quizzes": 1, "assessments": 1,
    }
    assert len(data["records"]) == 8
    assert len(next_data["records"]) == 7
    ids = [row["id"] for row in data["records"] + next_data["records"]]
    assert set(ids) == {str(UUID(int=i)) for i in [*range(10, 22), 40, 41, 50]}
    assert ids == [row["id"] for row in history.get(
        PATH, params={"page_size": 50}, headers=LEARNER_HEADERS
    ).json()["data"]["records"]]


def test_filter_uses_frozen_assessment_type_and_score_and_never_a_supplied_learner_id(history):
    data = history.get(PATH, params={"type": "quizzes", "student_id": OTHER},
                       headers=LEARNER_HEADERS).json()["data"]
    assert data["records"] == [{
        "id": str(UUID(int=40)), "resource_id": RESOURCE, "category": "quizzes",
        "kind": "unit_quiz", "title": "Original quiz", "date": DATE,
        "score": 92.25, "status": "scored",
    }]
    result = history.get(PATH, params={"type": "assessments"}, headers=LEARNER_HEADERS)
    [row] = result.json()["data"]["records"]
    assert (row["kind"], row["title"], row["score"], row["status"]) == (
        "diagnostic", "Current title", None, "submitted",
    )


def test_completed_lesson_with_hidden_title_and_without_a_current_path_still_appears(history):
    [lesson] = history.get(PATH, params={"type": "lessons"}, headers=LEARNER_HEADERS
                           ).json()["data"]["records"]
    assert lesson["id"] == str(UUID(int=50))
    assert lesson["title"] is None
    assert lesson["score"] is None
    assert lesson["status"] == "completed"


def test_out_of_range_page_still_has_counts(history):
    data = history.get(PATH, params={"page": 3}, headers=LEARNER_HEADERS).json()["data"]
    assert data["records"] == []
    assert data["counts"]["all"] == 15


@pytest.mark.parametrize("params", [{"page": 0}, {"page_size": 101}, {"type": "made-up"}])
def test_invalid_history_parameters(history, params):
    assert history.get(PATH, headers=LEARNER_HEADERS, params=params).status_code == 422


def test_history_requires_a_session_and_own_student_profile(history):
    assert history.get(PATH).status_code == 401
    assert history.get(PATH, headers=ADVISER_HEADERS).status_code == 403
    client = build_client(FakeConnection(value=None))
    assert client.get(PATH, headers=LEARNER_HEADERS).status_code == 403
