"""Delete rows past their retention period (contract section 5, docs/DATABASE.md).

    python -m backend.retention            # delete expired rows in DATABASE_URL
    python -m backend.retention --dry-run  # count them only

Learner-owned learning rows (sessions, attempts, mastery, recommendations) are
kept until account deletion and are not touched here.
"""
import argparse
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional

from sqlalchemy import delete, func, select
from sqlalchemy.engine import Engine

from .db_models import AnalyticsEvent, RecommendUsage, SaritaConversation, VoiceSession, WebhookEvent

RETENTION = {
    # table: (model, timestamp column, period)
    "sarita_conversations": (SaritaConversation, SaritaConversation.created_at, timedelta(days=180)),
    "analytics_events": (AnalyticsEvent, AnalyticsEvent.received_at, timedelta(days=180)),
    "voice_sessions": (VoiceSession, VoiceSession.created_at, timedelta(days=30)),
    "webhook_events": (WebhookEvent, WebhookEvent.received_at, timedelta(days=30)),
    "recommend_usage": (RecommendUsage, RecommendUsage.updated_at, timedelta(days=30)),
}
_last_run: Optional[float] = None
_lock = threading.Lock()


def purge_expired(engine: Engine, now: Optional[datetime] = None, dry_run: bool = False) -> Dict[str, int]:
    """Delete (or count) expired rows in one transaction. Returns rows per table."""
    now = now or datetime.now(timezone.utc)
    counts: Dict[str, int] = {}
    with engine.begin() as conn:
        for table, (model, column, period) in RETENTION.items():
            condition = column < now - period
            if dry_run:
                counts[table] = int(conn.execute(select(func.count()).select_from(model).where(condition)).scalar_one())
            else:
                counts[table] = conn.execute(delete(model).where(condition)).rowcount or 0
    return counts


def run_if_due(engine_factory=None, interval_seconds: int = 24 * 3600) -> Optional[Dict[str, int]]:
    """For app startup: purge at most once per interval per process; never raises.

    Serverless instances each keep their own timer, so this can run more than once
    a day across instances. That is harmless: the deletes are idempotent and indexed.
    """
    global _last_run
    with _lock:
        if _last_run is not None and time.monotonic() - _last_run < interval_seconds:
            return None
        _last_run = time.monotonic()
    try:
        if engine_factory is None:
            from .db import get_engine as engine_factory
        return purge_expired(engine_factory())
    except Exception:  # Retention must never stop the app from starting; details may hold a DSN.
        return None


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="count expired rows without deleting")
    args = parser.parse_args(argv)
    from .db import get_engine
    try:
        counts = purge_expired(get_engine(), dry_run=args.dry_run)
    except Exception as exc:
        print(f"Retention cleanup failed ({type(exc).__name__})")  # never print the URL or driver message
        return 1
    verb = "would delete" if args.dry_run else "deleted"
    for table, count in counts.items():
        print(f"{table}: {verb} {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
