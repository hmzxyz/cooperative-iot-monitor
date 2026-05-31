from __future__ import annotations

import os
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.auth import get_current_user
from app.database import get_db
from app.models.sensor_reading import SensorReading
from app.services.predictive_insights import generate_predictive_insight
from app.services.esp32_serial import get_live_sensor_reading
from app.telemetry import TelemetryValidationError, persist_canonical_telemetry, validate_telemetry_payload

router = APIRouter(prefix="/api/sensors", tags=["sensors"])
ALERT_STATUSES = ("WATCH", "WARNING", "CRITICAL")
DEFAULT_LIVE_DEVICE_ID = os.getenv("ESP32_DEVICE_ID", "Mixer_01")
DEFAULT_LIVE_MACHINE = os.getenv("ESP32_MACHINE", "Mixer")


def _build_live_snapshot_response(device_id: str, machine: str, reading: dict[str, float]) -> dict[str, dict]:
    timestamp = datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    response: dict[str, dict] = {}
    raw_line = str(reading.get("raw_line") or "")
    port = reading.get("port")
    baudrate = reading.get("baudrate")

    for sensor_key, value in reading.items():
        if sensor_key in {"raw_line", "port", "baudrate"} or not isinstance(value, (int, float)):
            continue
        response[str(sensor_key)] = {
            "device_id": device_id,
            "sensor_id": str(sensor_key),
            "machine": machine,
            "payload": {"value": float(value)},
            "timestamp": timestamp,
        }

    response["_meta"] = {
        "device_id": device_id,
        "machine": machine,
        "timestamp": timestamp,
        "raw_line": raw_line,
        "port": port,
        "baudrate": baudrate,
    }

    return response


async def _get_reading_or_404(db: AsyncSession, reading_id: int) -> SensorReading:
    result = await db.execute(select(SensorReading).where(SensorReading.id == reading_id))
    reading = result.scalar_one_or_none()
    if not reading:
        raise HTTPException(status_code=404, detail="Sensor reading not found")
    return reading


@router.get("/devices")
async def list_devices(
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    result = await db.execute(select(SensorReading.device_id).distinct().order_by(SensorReading.device_id))
    return [row[0] for row in result.all()]


@router.post("/readings", status_code=201)
async def create_sensor_reading(
    body: dict,
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    try:
        telemetry = validate_telemetry_payload(body)
    except TelemetryValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    reading = await persist_canonical_telemetry(db, telemetry)
    return reading.to_dict()


@router.get("/readings")
async def list_sensor_readings(
    device_id: str | None = Query(None, description="Machine/device id (e.g. Hopper_01)"),
    sensor_id: str | None = Query(None, description="Machine type / sensor group (e.g. Mixer)"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    stmt = select(SensorReading)
    if device_id:
        stmt = stmt.where(SensorReading.device_id == device_id)
    if sensor_id:
        stmt = stmt.where(SensorReading.sensor_id == sensor_id)

    stmt = stmt.order_by(desc(SensorReading.timestamp), desc(SensorReading.id)).limit(limit).offset(offset)
    result = await db.execute(stmt)
    return [row.to_dict() for row in result.scalars().all()]


@router.get("/readings/{reading_id}")
async def get_sensor_reading(
    reading_id: int,
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    reading = await _get_reading_or_404(db, reading_id)
    return reading.to_dict()


@router.get("/alerts")
async def get_alert_history(
    limit: int = Query(20, ge=1, le=100),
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
            SensorReading.timestamp,
        )
        .where(func.upper(SensorReading.status).in_(ALERT_STATUSES))
        .order_by(desc(SensorReading.timestamp), desc(SensorReading.id))
        .limit(limit)
    )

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
                "timestamp": row.timestamp.isoformat() if row.timestamp else None,
            }
        )
    return alerts


@router.get("/")
async def get_sensor_history(
    sensor_id: str = Query(..., min_length=1),
    device_id: str | None = Query(None, description="Machine/device id (e.g. Hopper_01)"),
    limit: int = Query(40, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _user=Depends(get_current_user),
):
    sensor_value = func.jsonb_extract_path_text(SensorReading.sensors, sensor_id)

    stmt = select(
        SensorReading.id,
        SensorReading.device_id,
        SensorReading.timestamp,
        sensor_value.label("value_text"),
    )
    if device_id:
        stmt = stmt.where(SensorReading.device_id == device_id)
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
                "timestamp": row.timestamp.isoformat() if row.timestamp else None,
            }
        )
    return response


@router.get("/latest")
async def get_latest_readings(
    device_id: str | None = Query(None, description="Machine/device id (e.g. Hopper_01)"),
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

@router.get("/live")
async def get_live_sensor_snapshot(
    device_id: str = Query(DEFAULT_LIVE_DEVICE_ID, min_length=1, description="Hardware device id (e.g. Mixer_01)"),
    machine: str = Query(DEFAULT_LIVE_MACHINE, min_length=1, description="Hardware machine type (e.g. Mixer)"),
):
    data = await run_in_threadpool(get_live_sensor_reading)

    if not data:
        raise HTTPException(status_code=503, detail="No data received from the ESP32 sensor")

    return _build_live_snapshot_response(device_id, machine, data)


@router.get("/esp32-test")
async def esp32_test(
    device_id: str = Query(DEFAULT_LIVE_DEVICE_ID, min_length=1, description="Hardware device id (e.g. Mixer_01)"),
    machine: str = Query(DEFAULT_LIVE_MACHINE, min_length=1, description="Hardware machine type (e.g. Mixer)"),
):
    return await get_live_sensor_snapshot(device_id=device_id, machine=machine)