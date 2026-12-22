import pytest

from modules.shared.testing import ADVISER_HEADERS, LEARNER_HEADERS, FakeConnection, build_client

TEACHER = "/api/v1/teacher-admin/achievements"
STUDENT = "/api/v1/achievements/me"
RULE = {
    "achievement_id": "a7000000-0000-4000-8000-000000000222",
    "name": "Bookworm",
    "description": "Complete three lessons.",
    "metric": "lessons_completed",
    "target": 3,
    "icon_type": "builtin",
    "icon_key": "book",
    "icon_path": None,
}
ROW = {**RULE, "status": "published", "created_at": "2026-12-19T00:00:00Z"}


@pytest.mark.parametrize(
    "method,path,headers,status",
    [
        ("get", TEACHER, {}, 401),
        ("get", TEACHER, LEARNER_HEADERS, 403),
        ("post", TEACHER, LEARNER_HEADERS, 403),
        ("get", STUDENT, ADVISER_HEADERS, 403),
    ],
)
def test_route_permissions(method, path, headers, status):
    response = build_client().request(method, path, headers=headers, json=RULE)
    assert response.status_code == status


def test_teacher_publishes_and_lists_rules():
    client = build_client(FakeConnection(rows=[ROW], row=ROW))
    published = client.post(TEACHER, headers=ADVISER_HEADERS, json=RULE)
    assert published.status_code == 201
    assert published.json()["data"] == ROW
    assert client.get(TEACHER, headers=ADVISER_HEADERS).json() == {"data": [ROW]}


def test_learner_reads_current_and_earned_values():
    progress = {**ROW, "earned": False, "earned_at": None, "current_value": 2, "required_value": 3}
    client = build_client(FakeConnection(rows=[progress]))
    assert client.get(STUDENT, headers=LEARNER_HEADERS).json() == {"data": [progress]}


def test_retry_requires_matching_existing_rule():
    client = build_client(FakeConnection(results={"and created_by = auth.uid()": ROW}))
    assert client.post(TEACHER, headers=ADVISER_HEADERS, json=RULE).status_code == 201
    changed = {**RULE, "name": "Different award"}
    assert client.post(TEACHER, headers=ADVISER_HEADERS, json=changed).status_code == 409
    assert build_client().post(TEACHER, headers=ADVISER_HEADERS, json=RULE).status_code == 409


@pytest.mark.parametrize(
    "change",
    [
        {"name": "   "},
        {"description": "x" * 301},
        {"metric": "points"},
        {"target": 0},
        {"target": True},
        {"target": 10001},
        {"metric": "growth_points", "target": 101},
        {"metric": "path_completed", "target": 2},
        {"icon_type": "image"},
        {"icon_type": "image", "icon_path": "../photo.png", "icon_key": None},
        {"icon_key": None},
        {"icon_key": "unrecognised"},
        {"earned": True},
    ],
)
def test_rejects_invalid_publications_before_writing(change):
    connection = FakeConnection()
    response = build_client(connection).post(TEACHER, headers=ADVISER_HEADERS, json=RULE | change)
    assert response.status_code == 422
    assert not connection.calls
