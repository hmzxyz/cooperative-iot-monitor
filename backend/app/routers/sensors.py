from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from sqlalchemy import cast, desc, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models.sensor_reading import SensorReading
from app.source_filters import apply_source_filter, reading_source
from app.services.predictive_insights import generate_predictive_insight

router = APIRouter(prefix="/api/sensors", tags=["sensors"])
ALERT_STATUSES = ("WATCH", "WARNING", "CRITICAL")


@router.get("/devices")
async def list_devices(
    source: str | None = Query(None, description="Optional telemetry source: hardware, simulation, or simulator"),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    stmt = select(SensorReading.device_id).distinct().order_by(SensorReading.device_id)
    stmt = apply_source_filter(stmt, SensorReading, source)
    result = await db.execute(stmt)
    return [row[0] for row in result.all()]


@router.get("/alerts")
async def get_alert_history(
    limit: int = Query(20, ge=1, le=100),
    source: str | None = Query(None, description="Optional telemetry source: hardware, simulation, or simulator"),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    stmt = (
        select(
            SensorReading.id,
            SensorReading.device_id,
            SensorReading.sensor_id,
            SensorReading.tick,
            SensorReading.status,
            SensorReading.anomaly_score,
            SensorReading.decision_reason,
            SensorReading.sensors,
            SensorReading.payload,
            SensorReading.timestamp,
        )
        .where(func.upper(SensorReading.status).in_(ALERT_STATUSES))
    )
    stmt = apply_source_filter(stmt, SensorReading, source)
    stmt = stmt.order_by(desc(SensorReading.timestamp), desc(SensorReading.id)).limit(limit)

    result = await db.execute(stmt)
    alerts = []
    for row in result.all():
        alerts.append(
            {
                "id": row.id,
                "device_id": row.device_id,
                "machine_name": row.sensor_id,
                "tick": row.tick,
                "status": row.status,
                "anomaly_score": row.anomaly_score,
                "decision_reason": row.decision_reason,
                "predictive_insight": generate_predictive_insight(row),
                "source": reading_source(row.payload),
                "timestamp": row.timestamp.isoformat() if row.timestamp else None,
            }
        )
    return alerts


@router.get("/")
async def get_sensor_history(
    sensor_id: str = Query(..., min_length=1),
    device_id: str | None = Query(None, description="Machine/device id (e.g. Hopper_01)"),
    source: str | None = Query(None, description="Optional telemetry source: hardware, simulation, or simulator"),
    limit: int = Query(40, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    sensor_value = func.jsonb_extract_path_text(cast(SensorReading.sensors, JSONB), sensor_id)

    stmt = select(
        SensorReading.id,
        SensorReading.device_id,
        SensorReading.timestamp,
        SensorReading.payload,
        sensor_value.label("value_text"),
    )
    if device_id:
        stmt = stmt.where(SensorReading.device_id == device_id)
    stmt = apply_source_filter(stmt, SensorReading, source)
    stmt = (
        stmt.where(SensorReading.sensors.is_not(None))
        .where(sensor_value.is_not(None))
        .order_by(desc(SensorReading.timestamp), desc(SensorReading.id))
        .limit(limit)
    )

    result = await db.execute(stmt)
    rows = result.all()
    response = []
    for row in rows:
        try:
            value = float(row.value_text)
        except (TypeError, ValueError):
            continue
        response.append(
            {
                "id": row.id,
                "device_id": row.device_id,
                "sensor_id": sensor_id,
                "payload": {"value": value},
                "source": reading_source(row.payload),
                "timestamp": row.timestamp.isoformat() if row.timestamp else None,
            }
        )
    return response


@router.get("/latest-readings")
async def get_latest_full_readings(
    device_id: str | None = Query(None, description="Machine/device id (e.g. Hopper_01)"),
    source: str | None = Query(None, description="Optional telemetry source: hardware, simulation, or simulator"),
    limit: int = Query(50, ge=1, le=300),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    stmt = select(SensorReading).where(SensorReading.sensors.is_not(None))
    if device_id:
        stmt = stmt.where(SensorReading.device_id == device_id)
    stmt = apply_source_filter(stmt, SensorReading, source)
    stmt = stmt.order_by(desc(SensorReading.timestamp), desc(SensorReading.id)).limit(limit)

    result = await db.execute(stmt)
    latest_by_device: dict[str, dict] = {}
    for reading in result.scalars().all():
        if reading.device_id not in latest_by_device:
            latest_by_device[reading.device_id] = reading.to_dict()
    return list(latest_by_device.values())


@router.get("/latest")
async def get_latest_readings(
    device_id: str | None = Query(None, description="Machine/device id (e.g. Hopper_01)"),
    source: str | None = Query(None, description="Optional telemetry source: hardware, simulation, or simulator"),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    # Select only the columns we need so this endpoint remains compatible even
    # if older deployments are missing optional columns (e.g. legacy `payload`).
    stmt = select(
        SensorReading.id,
        SensorReading.device_id,
        SensorReading.timestamp,
        SensorReading.sensors,
    ).where(SensorReading.sensors.is_not(None))
    if device_id:
        stmt = stmt.where(SensorReading.device_id == device_id)
    stmt = apply_source_filter(stmt, SensorReading, source)
    stmt = stmt.order_by(desc(SensorReading.timestamp), desc(SensorReading.id)).limit(1)
    result = await db.execute(stmt)
    latest_row = result.first()
    if not latest_row:
        return {}

    sensors = latest_row.sensors or {}
    response: dict[str, dict] = {}
    for key, value in sensors.items():
        if isinstance(value, (int, float)):
            response[str(key)] = {
                "device_id": latest_row.device_id,
                "sensor_id": str(key),
                "payload": {"value": float(value)},
                "timestamp": latest_row.timestamp.isoformat() if latest_row.timestamp else None,
            }
    return response
