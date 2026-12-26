"""Account-scoped persistence of learning progress in ChartSense's private schema.

Every query is scoped to the verified Supabase user ID from `require_user`; no
route accepts a learner ID from the browser. Contract: docs/M2_CONTRACTS.md 4.5.
"""
import re
from datetime import datetime, timedelta, timezone
from typing import Annotated, Dict, Iterable, Iterator, List, Literal, Optional
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from . import catalog
from .auth import require_user
from .db import get_engine
from .db_models import (
    RECOMMENDATION_SOURCES, SESSION_SOURCES, ConceptMastery, LearnerProfile, LearnerSettings, LearningSession,
    LessonProgress, LessonRecommendation, PracticeAttempt, SaritaConversation, VoiceSession,
)
from .mastery import AttemptEvidence, estimate
from .sarvam_language import LANGUAGES

router = APIRouter(prefix="/api/me", tags=["learner"])
LessonId = Literal[catalog.LESSON_IDS]  # type: ignore[valid-type]
ConceptId = Literal[catalog.CONCEPT_IDS]  # type: ignore[valid-type]
Assessment = Literal[catalog.ASSESSMENT]  # type: ignore[valid-type]
SessionSource = Literal[SESSION_SOURCES]  # type: ignore[valid-type]
RecommendationSource = Literal[RECOMMENDATION_SOURCES]  # type: ignore[valid-type]
LooseUUID = Annotated[UUID, Field(strict=False)]  # JSON strings are the only way to send a UUID
NO_STORE = {"Cache-Control": "no-store"}
CONVERSATION_RETENTION = timedelta(days=180)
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
    # Milestone 2 (all optional, so Milestone 1 clients keep working).
    session_id: Optional[LooseUUID] = None
    concept_ids: Optional[Annotated[List[ConceptId], Field(max_length=len(catalog.CONCEPT_IDS))]] = None
    assessment: Optional[Assessment] = None
    client_attempt_id: Optional[LooseUUID] = None

    @field_validator("concept_ids")
    @classmethod
    def unique_concepts(cls, value: Optional[List[str]]) -> Optional[List[str]]:
        if value is not None and len(value) != len(set(value)):
            raise ValueError("Each concept may be listed once.")
        return value


class AttemptView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    scenario_id: str
    stance: Stance
    outcome: Optional[Outcome] = None
    hints_used: int
    session_id: Optional[UUID] = None
    concept_ids: List[str] = Field(default_factory=list)
    assessment: Optional[Assessment] = None
    client_attempt_id: Optional[UUID] = None
    created_at: datetime


class MasteryView(BaseModel):
    concept_id: ConceptId
    status: Literal["not_started", "practising", "developing", "demonstrated"]
    evidence: str
    attempt_count: int = 0
    sound_scenario_count: int = 0
    hints_used: int = 0
    is_estimate: Literal[True] = True
    updated_at: Optional[datetime] = None


class RecommendationView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    recommended_lesson: LessonId
    practice_concepts: List[str]
    topics_discussed: List[str]
    learner_proficiency: str
    confidence: str
    detected_language: Optional[str] = None
    reason: str
    source: RecommendationSource
    accepted: bool
    created_at: datetime


class ProgressSnapshot(BaseModel):
    settings: SettingsView
    lesson_progress: List[LessonView]
    practice_attempts: List[AttemptView]
    mastery: List[MasteryView]
    recent_recommendations: List[RecommendationView]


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
    mastery_rows = {
        row.concept_id: row
        for row in db.scalars(select(ConceptMastery).where(ConceptMastery.learner_id == user_id)).all()
    }
    recommendations = db.scalars(
        select(LessonRecommendation).where(LessonRecommendation.learner_id == user_id)
        .order_by(LessonRecommendation.created_at.desc(), LessonRecommendation.id.desc()).limit(5)
    ).all()
    return ProgressSnapshot(
        settings=SettingsView.model_validate(settings) if settings is not None else SettingsView(),
        lesson_progress=[LessonView.model_validate(row) for row in lessons],
        practice_attempts=[AttemptView.model_validate(row) for row in attempts],
        mastery=[_mastery_view(concept, mastery_rows.get(concept)) for concept in catalog.CONCEPT_IDS],
        recent_recommendations=[RecommendationView.model_validate(row) for row in recommendations],
    )


def _mastery_view(concept_id: str, row: Optional[ConceptMastery]) -> MasteryView:
    if row is None:
        return MasteryView(concept_id=concept_id, status="not_started", evidence=estimate([]).evidence)
    return MasteryView(
        concept_id=concept_id, status=row.status, evidence=row.evidence, attempt_count=row.attempt_count,
        sound_scenario_count=row.sound_scenario_count, hints_used=row.hints_used, updated_at=row.updated_at,
    )


def _delete_conversations(db: Session, user_id: UUID) -> int:
    """Remove saved summaries and any voice-session link that could add more later."""
    deleted = db.execute(delete(SaritaConversation).where(SaritaConversation.learner_id == user_id)).rowcount
    db.execute(update(VoiceSession).where(VoiceSession.learner_id == user_id).values(learner_id=None))
    return deleted or 0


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
        if settings.get("cloud_history_opt_in") is False:
            # Revoking consent deletes saved summaries in the same transaction (contract 4.5).
            # Settings are written first, so a concurrent summary write that locks the
            # settings row either commits before this delete or sees opt-in false.
            _delete_conversations(db, user_id)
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


def _attempt_concepts(attempt: PracticeAttemptCreate, session: Optional[LearningSession]) -> List[str]:
    """Explicit concepts win; otherwise the concepts taught by the session's lesson, or by the
    lesson named at the start of scenario_id ("support-resistance" or "support-resistance:seed-4")."""
    if attempt.concept_ids is not None:
        return list(attempt.concept_ids)
    if session is not None:
        return catalog.concepts_for_lesson(session.lesson_id)
    return catalog.concepts_for_lesson(catalog.normalize_lesson_id(attempt.scenario_id.split(":", 1)[0]))


def recompute_mastery(db: Session, user_id: UUID, concepts: Iterable[str]) -> None:
    """Rebuild concept_mastery rows for `concepts` from every attempt of this learner."""
    concepts = [c for c in concepts if c in catalog.CONCEPTS]
    if not concepts:
        return
    rows = db.execute(
        select(PracticeAttempt.scenario_id, PracticeAttempt.assessment, PracticeAttempt.hints_used, PracticeAttempt.concept_ids)
        .where(PracticeAttempt.learner_id == user_id)
        .order_by(PracticeAttempt.created_at, PracticeAttempt.id)
    ).all()
    for concept in concepts:
        evidence = [AttemptEvidence(r.scenario_id, r.assessment, r.hints_used) for r in rows if concept in (r.concept_ids or [])]
        result = estimate(evidence)
        values = dict(
            status=result.status, attempt_count=result.attempt_count, sound_scenario_count=result.sound_scenario_count,
            hints_used=result.hints_used, evidence=result.evidence,
        )
        db.execute(
            insert(ConceptMastery).values(learner_id=user_id, concept_id=concept, **values)
            .on_conflict_do_update(index_elements=["learner_id", "concept_id"], set_={**values, "updated_at": func.now()})
        )


def _not_found(what: str) -> HTTPException:
    # The same answer whether the row is missing or belongs to someone else.
    return HTTPException(status_code=404, detail=f"{what} not found.", headers=NO_STORE)


def _owned_session(db: Session, user_id: UUID, session_id: UUID) -> LearningSession:
    row = db.scalar(select(LearningSession).where(LearningSession.id == session_id, LearningSession.learner_id == user_id))
    if row is None:
        raise _not_found("Learning session")
    return row


@router.post("/attempts", response_model=AttemptView, status_code=201)
def create_attempt(
    attempt: PracticeAttemptCreate,
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    """201 for a new attempt. A repeated `client_attempt_id` returns the stored attempt with 200."""
    response.headers["Cache-Control"] = "no-store"
    if attempt.client_attempt_id is not None:
        existing = db.scalar(select(PracticeAttempt).where(
            PracticeAttempt.learner_id == user_id, PracticeAttempt.client_attempt_id == attempt.client_attempt_id))
        if existing is not None:
            response.status_code = 200
            return AttemptView.model_validate(existing)
    session = _owned_session(db, user_id, attempt.session_id) if attempt.session_id is not None else None
    _ensure_profile(db, user_id)
    concepts = _attempt_concepts(attempt, session)
    values = attempt.model_dump(exclude={"concept_ids"})
    attempt_id = db.scalar(
        # Explicit microsecond timestamp: "most recent attempt" (mastery rule) must not tie.
        insert(PracticeAttempt).values(
            id=uuid4(), learner_id=user_id, concept_ids=concepts, created_at=datetime.now(timezone.utc), **values)
        .on_conflict_do_nothing(index_elements=["learner_id", "client_attempt_id"])
        .returning(PracticeAttempt.id)
    )
    if attempt_id is None:
        # A concurrent retry with the same client_attempt_id won the insert.
        db.rollback()
        response.status_code = 200
        return AttemptView.model_validate(db.scalar(select(PracticeAttempt).where(
            PracticeAttempt.learner_id == user_id, PracticeAttempt.client_attempt_id == attempt.client_attempt_id)))
    recompute_mastery(db, user_id, concepts)
    db.commit()
    return AttemptView.model_validate(db.get(PracticeAttempt, attempt_id))


# ---- Learning sessions ---------------------------------------------------------------

class SessionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    lesson_id: LessonId
    source: SessionSource
    recommendation_id: Optional[LooseUUID] = None


class SessionFinish(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    status: Literal["completed", "abandoned"]


class SessionView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    lesson_id: LessonId
    source: SessionSource
    recommendation_id: Optional[UUID] = None
    status: Literal["started", "completed", "abandoned"]
    started_at: datetime
    ended_at: Optional[datetime] = None


@router.post("/sessions", response_model=SessionView, status_code=201)
def start_session(
    body: SessionCreate,
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    if body.recommendation_id is not None and db.scalar(select(LessonRecommendation.id).where(
            LessonRecommendation.id == body.recommendation_id, LessonRecommendation.learner_id == user_id)) is None:
        raise _not_found("Recommendation")
    _ensure_profile(db, user_id)
    session_id = uuid4()
    db.add(LearningSession(id=session_id, learner_id=user_id, **body.model_dump()))
    db.commit()
    return SessionView.model_validate(db.get(LearningSession, session_id))


@router.patch("/sessions/{session_id}", response_model=SessionView)
def finish_session(
    session_id: UUID,
    body: SessionFinish,
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    """Ends a session once; repeating the call returns the session unchanged."""
    response.headers["Cache-Control"] = "no-store"
    row = _owned_session(db, user_id, session_id)
    if row.status == "started":
        db.execute(
            update(LearningSession)
            .where(LearningSession.id == session_id, LearningSession.learner_id == user_id, LearningSession.status == "started")
            .values(status=body.status, ended_at=func.now())
        )
        db.commit()
        db.expire_all()
        row = _owned_session(db, user_id, session_id)
    return SessionView.model_validate(row)


# ---- Recommendations -----------------------------------------------------------------

IDENTIFYING = re.compile(r"@|\d{4,}|https?://", re.IGNORECASE)


class RecommendationCreate(BaseModel):
    """The contract section 2 object, plus whether the learner followed it.

    Fields that come from a model are normalised the way the shared validator does
    (unknown concepts dropped, unknown language becomes null). An unknown or null
    lesson means there is nothing to save (422)."""
    model_config = ConfigDict(extra="forbid")
    schema_version: Literal[1]
    detected_language: Optional[str] = None
    topics_discussed: List[str] = Field(default_factory=list, max_length=20)
    learner_proficiency: Literal[catalog.PROFICIENCY] = "unknown"  # type: ignore[valid-type]
    recommended_lesson: Optional[str] = None
    practice_concepts: List[str] = Field(default_factory=list, max_length=20)
    confidence: Literal[catalog.CONFIDENCE]  # type: ignore[valid-type]
    reason: Annotated[str, StringConstraints(max_length=400)] = ""
    accepted: bool
    source: RecommendationSource = "sarita_voice"

    @field_validator("detected_language")
    @classmethod
    def known_language(cls, value: Optional[str]) -> Optional[str]:
        return value if value in LANGUAGES else None

    @field_validator("topics_discussed")
    @classmethod
    def known_topics(cls, value: List[str]) -> List[str]:
        return catalog.normalize_concept_ids(value)

    @field_validator("practice_concepts")
    @classmethod
    def known_practice(cls, value: List[str]) -> List[str]:
        return catalog.normalize_concept_ids(value, max_items=3)

    @field_validator("recommended_lesson")
    @classmethod
    def known_lesson(cls, value: Optional[str]) -> str:
        lesson = catalog.normalize_lesson_id(value)
        if lesson is None:
            raise ValueError("There is no recommendation to save.")
        return lesson

    @field_validator("reason")
    @classmethod
    def plain_reason(cls, value: str) -> str:
        # Contract 2: no quotes, names or identifying numbers. We cannot detect names;
        # anything that looks like contact details or a long number is not stored.
        value = " ".join(value.split())[:160]
        return "" if IDENTIFYING.search(value) else value

    @model_validator(mode="after")
    def lesson_required(self):
        if self.recommended_lesson is None:
            raise ValueError("There is no recommendation to save.")
        return self


@router.post("/recommendations", response_model=RecommendationView, status_code=201)
def save_recommendation(
    body: RecommendationCreate,
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    _ensure_profile(db, user_id)
    rec_id = uuid4()
    db.add(LessonRecommendation(id=rec_id, learner_id=user_id, **body.model_dump(exclude={"schema_version"})))
    db.commit()
    return RecommendationView.model_validate(db.get(LessonRecommendation, rec_id))


# ---- Consented conversation summaries ------------------------------------------------

class ConversationView(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    summary: str
    topics: List[str]
    recommended_lesson: Optional[LessonId] = None
    created_at: datetime


class ConversationList(BaseModel):
    cloud_history_opt_in: bool
    conversations: List[ConversationView]


@router.get("/conversations", response_model=ConversationList)
def list_conversations(
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    settings = db.get(LearnerSettings, user_id)
    cutoff = datetime.now(timezone.utc) - CONVERSATION_RETENTION
    rows = db.scalars(
        select(SaritaConversation)
        .where(SaritaConversation.learner_id == user_id, SaritaConversation.created_at >= cutoff)
        .order_by(SaritaConversation.created_at.desc(), SaritaConversation.id.desc()).limit(20)
    ).all()
    return ConversationList(
        cloud_history_opt_in=bool(settings and settings.cloud_history_opt_in),
        conversations=[ConversationView.model_validate(row) for row in rows],
    )


class DeletedCount(BaseModel):
    deleted: int


@router.delete("/conversations", response_model=DeletedCount)
def delete_conversations(
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    response.headers["Cache-Control"] = "no-store"
    deleted = _delete_conversations(db, user_id)
    db.commit()
    return DeletedCount(deleted=deleted)


# ---- Account data deletion -----------------------------------------------------------

class AccountDataDeleted(BaseModel):
    deleted: Literal[True] = True
    sign_in_account_deleted: Literal[False] = False
    message: str = (
        "All ChartSense learning data for this account has been deleted. Your Google sign-in "
        "account itself is kept by our sign-in provider; to have it removed too, contact the "
        "ChartSense team from the email address you signed in with."
    )


@router.delete("", response_model=AccountDataDeleted)
def delete_account_data(
    response: Response,
    user_id: Annotated[UUID, Depends(require_user)],
    db: Annotated[Session, Depends(get_db_session)],
):
    """Deletes the learner profile; every owned row cascades. Voice ledger rows keep only
    their hashes (learner link set to NULL). The Supabase Auth user is not deleted."""
    response.headers["Cache-Control"] = "no-store"
    db.execute(update(VoiceSession).where(VoiceSession.learner_id == user_id).values(learner_id=None))
    db.execute(delete(LearnerProfile).where(LearnerProfile.id == user_id))
    db.commit()
    return AccountDataDeleted()
