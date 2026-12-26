"""Account-scoped persistence of learning progress in ChartSense's private schema."""
from datetime import datetime
from typing import Annotated, Iterator, List, Literal, Optional
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .auth import require_user
from .db import get_engine
from .db_models import LearnerProfile, LearnerSettings, LessonProgress, PracticeAttempt
from .sarvam_language import LANGUAGES

router = APIRouter(prefix="/api/me", tags=["learner"])
LessonId = Literal["first", "support-resistance", "role-reversal", "failed-breakout", "insufficient-evidence", "waiting"]
Look = Literal["gallery", "slate", "sun", "sky", "clear"]
Stance = Literal["holds", "breaks", "unsure"]
Outcome = Literal["holds", "breaks", "unclear", "waiting", "open", "stop", "target"]


def get_db_session() -> Iterator[Session]:
    """Lazy DB creation: guest API requests never need a database connection."""
    try:
        with Session(get_engine(), expire_on_commit=False) as session:
            yield session
    except (SQLAlchemyError, RuntimeError):
        # Driver errors can contain a DSN or query parameters. Keep them private.
        raise HTTPException(status_code=503, detail="Learning progress is unavailable.", headers={"Cache-Control": "no-store"}) from None


class SettingsView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    language: str = "en-IN"
    look: Look = "gallery"
    voice_enabled: bool = True
    cloud_history_opt_in: bool = False


class SettingsPatch(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    language: Optional[str] = None
    look: Optional[Look] = None
    voice_enabled: Optional[bool] = None
    cloud_history_opt_in: Optional[bool] = None

    @field_validator("language")
    @classmethod
    def supported_language(cls, value: Optional[str]) -> Optional[str]:
        if value is not None and value not in LANGUAGES:
            raise ValueError("Unsupported learning language.")
        return value

    @model_validator(mode="after")
    def no_explicit_nulls(self):
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Settings cannot be null.")
        return self


class LessonUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    lesson_id: LessonId
    completed: bool


class ProgressUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    settings: Optional[SettingsPatch] = None
    lesson_progress: List[LessonUpdate] = Field(default_factory=list, max_length=6)

    @model_validator(mode="after")
    def unique_lessons(self):
        ids = [lesson.lesson_id for lesson in self.lesson_progress]
        if len(ids) != len(set(ids)):
            raise ValueError("Each lesson may be updated only once per request.")
        return self


class LessonView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    lesson_id: LessonId
    started_at: datetime
    completed_at: Optional[datetime] = None


class PracticeAttemptCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    scenario_id: Annotated[str, StringConstraints(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9][A-Za-z0-9_:/.-]*$")]
    stance: Stance
    outcome: Optional[Outcome] = None
    hints_used: Annotated[int, Field(ge=0, le=100)] = 0


class AttemptView(PracticeAttemptCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    created_at: datetime


class ProgressSnapshot(BaseModel):
    settings: SettingsView
    lesson_progress: List[LessonView]
    practice_attempts: List[AttemptView]


def _ensure_profile(db: Session, user_id: UUID) -> None:
    db.execute(insert(LearnerProfile).values(id=user_id).on_conflict_do_nothing(index_elements=["id"]))


def _snapshot(db: Session, user_id: UUID) -> ProgressSnapshot:
    settings = db.get(LearnerSettings, user_id)
    lessons = db.scalars(
        select(LessonProgress).where(LessonProgress.learner_id == user_id).order_by(LessonProgress.lesson_id)
    ).all()
    attempts = db.scalars(
        select(PracticeAttempt).where(PracticeAttempt.learner_id == user_id)
        .order_by(PracticeAttempt.created_at.desc(), PracticeAttempt.id.desc()).limit(10)
    ).all()
    return ProgressSnapshot(
        settings=SettingsView.model_validate(settings) if settings is not None else SettingsView(),
        lesson_progress=[LessonView.model_validate(row) for row in lessons],
        practice_attempts=[AttemptView.model_validate(row) for row in attempts],
    )


@router.get("/data", response_model=ProgressSnapshot)
def get_progress(
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    # Reading an account never creates rows (including the first read).
    return _snapshot(db, user_id)


@router.put("/data", response_model=ProgressSnapshot)
def save_progress(
    update: ProgressUpdate,
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    settings = update.settings.model_dump(exclude_unset=True) if update.settings else {}
    if not settings and not update.lesson_progress:
        return _snapshot(db, user_id)
    _ensure_profile(db, user_id)
    if settings:
        db.execute(
            insert(LearnerSettings).values(learner_id=user_id, **settings)
            .on_conflict_do_update(index_elements=["learner_id"], set_={**settings, "updated_at": func.now()})
        )
    for lesson in update.lesson_progress:
        statement = insert(LessonProgress).values(
            learner_id=user_id, lesson_id=lesson.lesson_id,
            completed_at=func.now() if lesson.completed else None,
        )
        if lesson.completed:
            # Local and cloud completion merge monotonically; repeats keep the
            # original completion timestamp, and a stale device cannot undo it.
            statement = statement.on_conflict_do_update(
                index_elements=["learner_id", "lesson_id"],
                set_={"completed_at": func.coalesce(LessonProgress.completed_at, func.now())},
            )
        else:
            statement = statement.on_conflict_do_nothing(index_elements=["learner_id", "lesson_id"])
        db.execute(statement)
    db.commit()
    db.expire_all()
    return _snapshot(db, user_id)


@router.post("/attempts", response_model=AttemptView, status_code=201)
def create_attempt(
    attempt: PracticeAttemptCreate,
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    _ensure_profile(db, user_id)
    row = PracticeAttempt(id=uuid4(), learner_id=user_id, **attempt.model_dump())
    db.add(row)
    db.flush()
    db.refresh(row)
    result = AttemptView.model_validate(row)
    db.commit()
    return result
