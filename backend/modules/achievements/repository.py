from uuid import UUID

from modules.achievements.schemas import PublishAchievement
from modules.shared.db import ActorConnection


async def catalogue(db: ActorConnection):
    return await db.fetch("""
        select achievement_id, name, description, metric, target, icon_type, icon_key,
               icon_path, status, created_at
        from app.achievements order by created_at desc, achievement_id
    """)


async def learner_progress(db: ActorConnection):
    return await db.fetch("""
        select a.achievement_id, a.name, a.description, a.metric, a.target,
               a.icon_type, a.icon_key, a.icon_path, a.status, a.created_at,
               p.current_value, a.target as required_value, p.earned_at,
               (p.earned_at is not null) as earned
        from app.own_achievement_progress() p
        join app.achievements a using (achievement_id)
        order by (p.earned_at is null), a.created_at, a.achievement_id
    """)


async def insert(db: ActorConnection, achievement_id: UUID, rule: PublishAchievement):
    return await db.fetchrow(
        """
        insert into app.achievements
          (achievement_id, name, description, metric, target, icon_type, icon_key, icon_path)
        values ($1, $2, $3, $4, $5, $6, $7, $8)
        on conflict (achievement_id) do nothing
        returning achievement_id, name, description, metric, target, icon_type, icon_key,
                  icon_path, status, created_at
    """,
        achievement_id,
        rule.name,
        rule.description,
        rule.metric,
        rule.target,
        rule.icon_type,
        rule.icon_key,
        rule.icon_path,
    )


async def previous_publication(db: ActorConnection, achievement_id: UUID):
    return await db.fetchrow(
        """
        select achievement_id, name, description, metric, target, icon_type, icon_key,
               icon_path, status, created_at
        from app.achievements where achievement_id = $1 and created_by = auth.uid()
    """,
        achievement_id,
    )
