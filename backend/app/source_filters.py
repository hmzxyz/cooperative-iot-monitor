from __future__ import annotations

from typing import Any

from sqlalchemy import cast, func, or_
from sqlalchemy.dialects.postgresql import JSONB


SIMULATION_SOURCES = {"simulation", "simulator"}


def normalize_source_filter(source: str | None) -> str | None:
    if not source:
        return None
    normalized = source.strip().lower()
    if normalized == "hardware":
        return "hardware"
    if normalized in SIMULATION_SOURCES:
        return "simulation"
    return normalized or None


def reading_source(payload: Any) -> str:
    if not isinstance(payload, dict):
        return "simulation"
    source = payload.get("source")
    if not isinstance(source, str) or not source.strip():
        return "simulation"
    normalized = source.strip().lower()
    if normalized in SIMULATION_SOURCES:
        return "simulation"
    return normalized


def apply_source_filter(stmt: Any, model: Any, source: str | None) -> Any:
    normalized = normalize_source_filter(source)
    if not normalized:
        return stmt

    source_text = func.lower(func.jsonb_extract_path_text(cast(model.payload, JSONB), "source"))
    if normalized == "simulation":
        return stmt.where(or_(source_text.is_(None), source_text.in_(tuple(SIMULATION_SOURCES))))
    return stmt.where(source_text == normalized)
