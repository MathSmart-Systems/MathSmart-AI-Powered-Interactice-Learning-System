from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

IconKey = Literal["flag", "book", "award", "growth", "trophy", "target", "star", "medal"]
ICON_PATH = (
    r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-"
    r"[0-9a-f]{12}\.(png|jpe?g)$"
)


class PublishAchievement(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    achievement_id: UUID | None = None
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(min_length=1, max_length=300)
    metric: Literal[
        "diagnostic_completed",
        "lessons_completed",
        "topics_mastered",
        "growth_points",
        "path_completed",
    ]
    target: int = Field(strict=True, ge=1, le=10000)
    icon_type: Literal["builtin", "image"]
    icon_key: IconKey | None = None
    icon_path: str | None = Field(
        default=None,
        pattern=ICON_PATH,
    )

    @model_validator(mode="after")
    def check_rule(self) -> Self:
        if self.metric in {"diagnostic_completed", "path_completed"} and self.target != 1:
            raise ValueError("Completion rules require a target of 1.")
        if self.metric == "growth_points" and self.target > 100:
            raise ValueError("Growth must be between 1 and 100 points.")
        if self.icon_type == "builtin" and (self.icon_key is None or self.icon_path is not None):
            raise ValueError("Choose one built-in icon.")
        if self.icon_type == "image" and (self.icon_path is None or self.icon_key is not None):
            raise ValueError("Provide one uploaded image path.")
        return self
