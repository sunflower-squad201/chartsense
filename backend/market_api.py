"""Read-only candle API: the synthetic fixture, and real instruments when it is switched on."""

from functools import lru_cache
import json
import logging
from pathlib import Path
from time import perf_counter
from typing import Annotated, List, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from . import kraken_market
from .market_models import TIMEFRAME_SECONDS, Candle, CandleSeries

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


def aggregate(series: CandleSeries, timeframe: str) -> CandleSeries:
    """Group 15-minute candles into a longer UTC interval. A bucket opens on its own boundary."""
    if timeframe == "15m":
        return series
    step = TIMEFRAME_SECONDS[timeframe]
    buckets = []
    for candle in series.candles:
        start = candle.timestamp - candle.timestamp % step
        if buckets and buckets[-1][0] == start:
            buckets[-1][1].append(candle)
        else:
            buckets.append((start, [candle]))
    candles = tuple(
        Candle(
            timestamp=start, open=rows[0].open, close=rows[-1].close,
            high=max(r.high for r in rows), low=min(r.low for r in rows),
            volume=None if any(r.volume is None for r in rows) else round(sum(r.volume for r in rows), 8),
        )
        for start, rows in buckets
    )
    return CandleSeries(metadata=series.metadata.model_copy(update={"timeframe": timeframe}), candles=candles)


class Instrument(BaseModel):
    id: str
    data_kind: Literal["synthetic", "historical"]
    available: bool


@router.get("/instruments")
def get_instruments() -> List[Instrument]:
    """Every instrument the workspace knows, and whether its prices can be loaded right now."""
    on = kraken_market.enabled()
    real = [Instrument(id=name, data_kind="historical", available=on) for name in kraken_market.INSTRUMENTS]
    return [*real, Instrument(id="DEMO/USD", data_kind="synthetic", available=True)]


@router.get("/candles", response_model=CandleSeries, responses={
    404: {"description": "Unsupported instrument or timeframe"},
    503: {"description": "Dataset unavailable or invalid"},
})
def get_candles(
    instrument: Annotated[str, Query(pattern=r"^[A-Z0-9]{2,12}/[A-Z0-9]{2,12}$")] = "DEMO/USD",
    timeframe: Annotated[str, Query(pattern=r"^[1-9][0-9]{0,2}[mhdw]$")] = "15m",
    limit: Annotated[int, Query(ge=1, le=2000)] = 96,
) -> CandleSeries:
    started = perf_counter()
    status = 500
    result = "internal_error"
    try:
        real = instrument in kraken_market.INSTRUMENTS and kraken_market.enabled()
        if (instrument != "DEMO/USD" and not real) or timeframe not in TIMEFRAME_SECONDS:
            raise HTTPException(404, detail={"code": "unsupported_series", "message": "This market or timeframe is unavailable."})
        series = kraken_market.load(instrument, timeframe) if real else aggregate(load_synthetic_series(), timeframe)
        window = CandleSeries(metadata=series.metadata, candles=series.candles[-limit:])
        status, result = 200, "ok"
        return window
    except HTTPException as error:
        status, result = error.status_code, "unsupported_series"
        raise
    except kraken_market.MarketUnavailable:
        status, result = 503, "provider_unavailable"
        raise HTTPException(503, detail={"code": result, "message": "Real prices could not be loaded."}) from None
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
