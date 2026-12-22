"""Data access for the progress module.

The per-learner rollup comes from `app.student_performance_summary`, which is a
`security_invoker` view: a learner reading it resolves only their own row, and a
Teacher/Administrator resolves the school's. The view is the same either way, so
there is no second code path to keep honest.

The trajectory is assembled from the learner's own attempt history rather than
stored, so it cannot drift from the records it describes.

The two denominators a dashboard divides by are counted here rather than taken
from the view, because the view answers a different question: it counts what the
learner has done, and a fraction also needs to know how much there was to do.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from modules.shared.db import ActorConnection

_OWN_STUDENT_SQL = """
select student_profiles.student_id
from app.student_profiles
where student_profiles.user_id = $1
"""

_SUMMARY_SQL = """
select
  student_performance_summary.student_id,
  student_performance_summary.learner_id,
  student_performance_summary.full_name,
  student_performance_summary.grade_id,
  student_performance_summary.section_id,
  student_performance_summary.monitoring_status,
  student_performance_summary.diagnostic_average,
  student_performance_summary.current_average,
  student_performance_summary.competencies_mastered,
  student_performance_summary.modules_completed,
  student_performance_summary.modules_started,
  student_performance_summary.scored_attempt_count,
  student_performance_summary.worst_unsuccessful_attempts,
  student_performance_summary.open_intervention_count,
  student_performance_summary.last_studied_at
from app.student_performance_summary
where student_performance_summary.student_id = $1
"""

_COMPETENCIES_SQL = """
select
  competency_progress.competency_id,
  competencies.code as competency_code,
  competencies.name as competency_name,
  competency_progress.diagnostic_score,
  competency_progress.current_score,
  competency_progress.mastery_band,
  competency_progress.attempt_count,
  competency_progress.unsuccessful_attempts,
  competency_progress.last_studied_at
from app.competency_progress
join app.competencies
  on competencies.competency_id = competency_progress.competency_id
where competency_progress.student_id = $1
order by competency_progress.current_score nulls first, competencies.code
"""

_PATH_SQL = """
select
  learning_path_items.path_item_id,
  learning_path_items.priority,
  learning_path_items.reason,
  learning_path_items.status,
  learning_path_items.competency_id,
  competencies.code as competency_code,
  competencies.name as competency_name,
  learning_path_items.module_id,
  learning_modules.title as module_title,
  learning_modules.estimated_minutes
from app.learning_path_items
join app.learning_modules
  on learning_modules.module_id = learning_path_items.module_id
join app.competencies
  on competencies.competency_id = learning_path_items.competency_id
where learning_path_items.student_id = $1
order by learning_path_items.priority
"""

# Two kinds of evidence, one ordered series: what the diagnostic and any later
# assessment recorded per competency, and every scored activity attempt.
_TRAJECTORY_SQL = """
select
  competency_results.competency_id,
  assessment_attempts.submitted_at as occurred_at,
  competency_results.percentage as score,
  initcap(replace(assessments.assessment_type::text, '_', ' ')) as label,
  null::uuid as activity_id,
  assessments.title
from app.competency_results
join app.assessment_attempts
  on assessment_attempts.attempt_id = competency_results.attempt_id
join app.assessments
  on assessments.assessment_id = assessment_attempts.assessment_id
where assessment_attempts.student_id = $1
union all
select
  learning_modules.competency_id,
  activity_attempts.submitted_at as occurred_at,
  activity_attempts.score_percentage as score,
  'Activity Attempt ' || activity_attempts.attempt_number as label,
  activity_attempts.activity_id,
  activities.title
from app.activity_attempts
join app.activities on activities.activity_id = activity_attempts.activity_id
join app.learning_modules on learning_modules.module_id = activities.module_id
where activity_attempts.student_id = $1
  and activity_attempts.status = 'scored'
order by occurred_at
"""

# A learner is measured against the Grade 6 competencies their school has
# published, not against the handful they have happened to attempt. Counting
# `app.competency_progress` would answer "2 of 2 mastered" to a learner who has
# opened two competencies out of twenty, which is the opposite of the truth.
# The grade comes from the learner's own profile, so the same statement is
# correct for a Teacher/Administrator reading someone else's record.
_COMPETENCY_TOTAL_SQL = """
select count(*) as total_competencies
from app.competencies
where competencies.status = 'published'
  and competencies.grade_id = (
    select student_profiles.grade_id
    from app.student_profiles
    where student_profiles.student_id = $1
  )
"""

# "1 of 40 modules" is not progress a learner can act on when only four of those
# forty were ever assigned to them. Both halves of the fraction are therefore
# taken from the learner's own path, in one statement, so a numerator can never
# be counted over a denominator it does not belong to.
#
# `settled` is the same rule `app.refresh_learning_path` applies: the progress
# row says the module is finished, or the item was already recorded as finished
# and is never downgraded. Reading it here rather than from
# `app.student_performance_summary` is deliberate — that view counts every
# module the learner has ever completed, including lessons studied outside the
# assigned path, which would let the numerator exceed the denominator.
_PATH_MODULE_TOTALS_SQL = """
select
  count(*) as total_path_modules,
  count(*) filter (
    where coalesce(student_module_progress.is_complete, false)
       or learning_path_items.status = 'completed'
  ) as completed_path_modules
from app.learning_path_items
left join app.student_module_progress
  on student_module_progress.student_id = learning_path_items.student_id
 and student_module_progress.module_id = learning_path_items.module_id
where learning_path_items.student_id = $1
"""


_OWN_SUPPORT_SQL = "select app.own_open_intervention_count()"


async def own_support_count(connection: ActorConnection) -> int:
    """How many of the caller's own cases are open, and nothing else.

    Learners cannot read `app.interventions`, so the performance view's count
    is always 0 for them. This function answers the one question the learner
    dashboard asks, for the caller only; the caller is `auth.uid()`, never an
    argument.
    """
    return await connection.fetchval(_OWN_SUPPORT_SQL) or 0


async def own_student_id(connection: ActorConnection, user_id: UUID) -> Any:
    return await connection.fetchval(_OWN_STUDENT_SQL, user_id)


async def summary(connection: ActorConnection, student_id: UUID) -> Any:
    return await connection.fetchrow(_SUMMARY_SQL, student_id)


async def competencies(connection: ActorConnection, student_id: UUID) -> list[Any]:
    return await connection.fetch(_COMPETENCIES_SQL, student_id)


async def path(connection: ActorConnection, student_id: UUID) -> list[Any]:
    return await connection.fetch(_PATH_SQL, student_id)


async def trajectory(connection: ActorConnection, student_id: UUID) -> list[Any]:
    return await connection.fetch(_TRAJECTORY_SQL, student_id)


async def published_competency_total(connection: ActorConnection, student_id: UUID) -> int:
    return await connection.fetchval(_COMPETENCY_TOTAL_SQL, student_id) or 0


async def path_module_totals(connection: ActorConnection, student_id: UUID) -> tuple[int, int]:
    """How many modules the learner's path holds, and how many of them are finished."""
    row = await connection.fetchrow(_PATH_MODULE_TOTALS_SQL, student_id)
    if row is None:
        return 0, 0
    return int(row["total_path_modules"] or 0), int(row["completed_path_modules"] or 0)


# Each branch starts with evidence owned by this learner. Content RLS can hide
# an archived resource's current title, so a missing title must not hide the
# learner's attempt. Assessment snapshots preserve the title and type at start.
_HISTORY_EVIDENCE_SQL = """
with evidence as (
  select attempt.attempt_id as id, attempt.assessment_id as resource_id,
    cast(coalesce(attempt.assessment_type_snapshot, assessment.assessment_type) as text) as kind,
    coalesce(attempt.assessment_payload ->> 'title', assessment.title) as title,
    attempt.submitted_at as date, attempt.overall_score as score,
    cast(attempt.status as text) as status
  from app.assessment_attempts attempt
  left join app.assessments assessment on assessment.assessment_id = attempt.assessment_id
  where attempt.student_id = $1 and attempt.status in ('submitted', 'scored')
  union all
  select attempt.attempt_id, attempt.activity_id, 'activity', activity.title,
    attempt.submitted_at, attempt.score_percentage, cast(attempt.status as text)
  from app.activity_attempts attempt
  left join app.activities activity on activity.activity_id = attempt.activity_id
  where attempt.student_id = $1 and attempt.status in ('submitted', 'scored')
  union all
  select progress.progress_id, progress.module_id, 'lesson', lesson.title,
    progress.completed_at, null, 'completed'
  from app.student_module_progress progress
  left join app.learning_modules lesson on lesson.module_id = progress.module_id
  where progress.student_id = $1 and progress.is_complete
), records as (
  select evidence.*, case kind when 'unit_quiz' then 'quizzes'
    when 'lesson' then 'lessons' when 'activity' then 'activities'
    else 'assessments' end as category
  from evidence
)
"""

_HISTORY_PAGE_SQL = """
, totals as (
  select count(*) as total,
    count(*) filter (where category = 'lessons') as lessons,
    count(*) filter (where category = 'quizzes') as quizzes,
    count(*) filter (where category = 'activities') as activities,
    count(*) filter (where category = 'assessments') as assessments
  from records
), selected as (
  select * from records where $2 = 'all' or category = $2
  order by date desc, category, id
  limit $3 offset $4
)
select totals.*, selected.* from totals left join selected on true
order by date desc, category, id
"""

_RECENT_HISTORY_PAGE_SQL = """
select resource_id, kind, title, date, score from records
where status in ('scored', 'completed')
order by date desc, category, id
limit $2
"""

_HISTORY_SQL = _HISTORY_EVIDENCE_SQL + _HISTORY_PAGE_SQL
_RECENT_HISTORY_SQL = _HISTORY_EVIDENCE_SQL + _RECENT_HISTORY_PAGE_SQL


async def recent_history(connection: ActorConnection, student_id: UUID, limit: int) -> list[Any]:
    """Recent completed records use attempt-level scores, never topic-level projections."""
    return await connection.fetch(_RECENT_HISTORY_SQL, student_id, limit)


async def learning_history(
    connection: ActorConnection, student_id: UUID, category: str, page: int, page_size: int
) -> list[Any]:
    """Counts and page come from one snapshot, including for an empty page."""
    return await connection.fetch(
        _HISTORY_SQL, student_id, category, page_size, (page - 1) * page_size
    )
