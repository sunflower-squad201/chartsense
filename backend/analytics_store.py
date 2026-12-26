"""`POST /api/events`: anonymous first-party analytics (contract 4.6).

No account ID, no IP address and no free text is stored: the request carries a
random per-browser install ID, and names and props are checked against
backend/analytics_events.py. Rows are deleted after 180 days (backend/retention.py).
"""
from datetime import datetime, timedelta, timezone
from typing import Annotated, Dict, List, Union
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy.orm import Session

from .analytics_events import EVENTS, SCHEMA_VERSIONS, validate_props
from .db_models import AnalyticsEvent
from .progress import get_db_session

router = APIRouter(prefix="/api", tags=["analytics"])
MAX_EVENTS = 20
MAX_PAST = timedelta(days=30)
MAX_FUTURE = timedelta(minutes=10)
PropValue = Union[bool, int, Annotated[str, StringConstraints(max_length=40)]]


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Annotated[str, StringConstraints(min_length=1, max_length=48)]
    schema_version: int
    occurred_at: datetime
    props: Annotated[Dict[Annotated[str, StringConstraints(max_length=40)], PropValue], Field(max_length=12)] = Field(default_factory=dict)

    @field_validator("name")
    @classmethod
    def known_name(cls, value: str) -> str:
        if value not in EVENTS:
            raise ValueError("Unknown event name.")
        return value

    @field_validator("schema_version")
    @classmethod
    def known_version(cls, value: int) -> int:
        if value not in SCHEMA_VERSIONS:
            raise ValueError("Unsupported schema version.")
        return value

    @field_validator("occurred_at")
    @classmethod
    def plausible_time(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("occurred_at needs a timezone.")
        now = datetime.now(timezone.utc)
        if not now - MAX_PAST <= value <= now + MAX_FUTURE:
            raise ValueError("occurred_at is out of range.")
        return value

    @model_validator(mode="after")
    def allowed_props(self):
        validate_props(self.name, self.props)
        return self


class EventBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    install_id: UUID
    events: Annotated[List[EventIn], Field(min_length=1, max_length=MAX_EVENTS)]


class Accepted(BaseModel):
    accepted: int


@router.post("/events", response_model=Accepted, status_code=202)
def record_events(batch: EventBatch, response: Response, db: Annotated[Session, Depends(get_db_session)]):
    """All or nothing: one invalid event rejects the batch with 422 and nothing is stored."""
    response.headers["Cache-Control"] = "no-store"
    db.add_all([
        AnalyticsEvent(
            id=uuid4(), install_id=batch.install_id, name=event.name, schema_version=event.schema_version,
            occurred_at=event.occurred_at, props=dict(event.props),
        )
        for event in batch.events
    ])
    db.commit()
    return Accepted(accepted=len(batch.events))
