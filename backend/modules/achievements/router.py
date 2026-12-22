from uuid import uuid4

from fastapi import APIRouter

from app.dependencies import ActorDb, CurrentActor, TeacherAdmin
from middleware.auth import MathSmartRole
from middleware.errors import ApiError
from modules.achievements import repository
from modules.achievements.schemas import PublishAchievement

router = APIRouter(tags=["achievements"])


@router.get("/teacher-admin/achievements")
async def list_achievements(_actor: TeacherAdmin, connection: ActorDb):
    return {"data": [dict(row) for row in await repository.catalogue(connection)]}


@router.post("/teacher-admin/achievements", status_code=201)
async def publish_achievement(rule: PublishAchievement, _actor: TeacherAdmin, connection: ActorDb):
    achievement_id = rule.achievement_id or uuid4()
    row = await repository.insert(connection, achievement_id, rule)
    if row is None:
        row = await repository.previous_publication(connection, achievement_id)
        fields = rule.model_dump(exclude={"achievement_id"})
        if row is None or any(row[field] != value for field, value in fields.items()):
            raise ApiError(409, "This achievement ID already belongs to another publication.")
    return {"data": dict(row)}


@router.get("/achievements/me")
async def read_my_achievements(actor: CurrentActor, connection: ActorDb):
    if actor.role is not MathSmartRole.STUDENT:
        raise ApiError(403, "This action requires a student account.")
    return {"data": [dict(row) for row in await repository.learner_progress(connection)]}
