"""Provider-independent OHLCV records and series validation."""

from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

# Last whole Unix second representable by Python's UTC datetime.
MAX_TIMESTAMP = 253_402_300_799
INTERVAL_SECONDS = 15 * 60

FiniteNumber = Annotated[float, Field(strict=True, allow_inf_nan=False)]
NonemptyText = Annotated[str, StringConstraints(strict=True, min_length=1, pattern=r"\S")]


class Candle(BaseModel):
    """One bucket, timestamped at its opening in UTC Unix seconds."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    timestamp: Annotated[int, Field(strict=True, ge=0, le=MAX_TIMESTAMP)]
    open: FiniteNumber
    high: FiniteNumber
    low: FiniteNumber
    close: FiniteNumber
    volume: Optional[Annotated[FiniteNumber, Field(ge=0)]]

    @model_validator(mode="after")
    def validate_price_range(self) -> "Candle":
        if self.high < self.low:
            raise ValueError("high must be greater than or equal to low")
        if self.high < max(self.open, self.close):
            raise ValueError("high must cover both open and close")
        if self.low > min(self.open, self.close):
            raise ValueError("low must cover both open and close")
        return self


class MarketMetadata(BaseModel):
    """Instrument, interval, units and provenance shared by a series."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    instrument: NonemptyText
    timeframe: Literal["15m"]
    currency: Optional[NonemptyText] = None
    source: NonemptyText
    data_kind: Literal["synthetic", "historical", "delayed", "live"]
    volume_unit: Optional[NonemptyText] = None


class CandleSeries(BaseModel):
    """An ordered series for one instrument, timeframe and source."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    metadata: MarketMetadata
    candles: tuple[Candle, ...]

    @model_validator(mode="after")
    def validate_series(self) -> "CandleSeries":
        previous_timestamp = -1
        for index, candle in enumerate(self.candles):
            if candle.timestamp == previous_timestamp:
                raise ValueError(f"candle at index {index} repeats the previous timestamp")
            if candle.timestamp < previous_timestamp:
                raise ValueError(f"candle at index {index} is out of chronological order")
            if candle.timestamp % INTERVAL_SECONDS != 0:
                raise ValueError(f"candle at index {index} must open on a 15-minute UTC boundary")
            if candle.volume is not None and self.metadata.volume_unit is None:
                raise ValueError(f"candle at index {index} has volume but no volume unit in metadata")
            previous_timestamp = candle.timestamp
        return self
