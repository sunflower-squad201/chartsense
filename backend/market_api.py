"""Read-only candle API backed by a canonical synthetic fixture."""

from functools import lru_cache
import json
import logging
from pathlib import Path
from time import perf_counter
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from .market_models import CandleSeries

router = APIRouter(prefix="/api/market", tags=["market"])
FIXTURE = Path(__file__).with_name("fixtures") / "synthetic_15m.json"
logger = logging.getLogger("uvicorn.error.chartsense.market")


@lru_cache(maxsize=1)
def load_synthetic_series() -> CandleSeries:
    series = CandleSeries.model_validate_json(FIXTURE.read_bytes())
    metadata = series.metadata
    if (metadata.instrument, metadata.timeframe, metadata.data_kind) != ("DEMO/USD", "15m", "synthetic"):
        raise ValueError("Unexpected synthetic fixture metadata.")
    return series


@router.get("/candles", response_model=CandleSeries, responses={
    404: {"description": "Unsupported instrument or timeframe"},
    503: {"description": "Dataset unavailable or invalid"},
})
def get_candles(
    instrument: Annotated[str, Query(pattern=r"^[A-Z0-9]{2,12}/[A-Z0-9]{2,12}$")] = "DEMO/USD",
    timeframe: Annotated[str, Query(pattern=r"^[1-9][0-9]{0,2}[mhdw]$")] = "15m",
    limit: Annotated[int, Query(ge=1, le=200)] = 96,
) -> CandleSeries:
    started = perf_counter()
    status = 500
    result = "internal_error"
    try:
        if instrument != "DEMO/USD" or timeframe != "15m":
            raise HTTPException(404, detail={"code": "unsupported_series", "message": "This market or timeframe is unavailable."})
        series = load_synthetic_series()
        window = CandleSeries(metadata=series.metadata, candles=series.candles[-limit:])
        status, result = 200, "ok"
        return window
    except HTTPException as error:
        status, result = error.status_code, "unsupported_series"
        raise
    except (OSError, ValueError) as error:
        status = 503
        result = "dataset_unavailable" if isinstance(error, OSError) else "invalid_dataset"
        raise HTTPException(503, detail={"code": result, "message": "Market data could not be loaded."}) from None
    finally:
        logger.info("%s", json.dumps({
            "event": "market_data_request_completed" if status == 200 else "market_data_request_failed",
            "status": status,
            "result": result,
            "duration_ms": round((perf_counter() - started) * 1000, 2),
        }))
