from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.sensor_reading import SensorReading


ALLOWED_DEVICE_IDS = {"Hopper_01", "Mixer_01", "Conveyor_01"}
ALLOWED_MACHINES = {"Hopper", "Mixer", "Conveyor"}
ALLOWED_STATUSES = {"RUNNING", "WATCH", "WARNING", "CRITICAL"}
SIMULATION_SOURCES = {"simulation", "simulator"}

SENSOR_PROFILES: dict[str, dict[str, Any]] = {
    "Hopper_01": {
        "name": "Hopper",
        "thresholds": {
            "temperature": {"label": "motor/process temperature", "unit": "C", "highWarning": 38, "highCritical": 55, "scale": 0.12, "warningText": "temperature is above normal feeder operating range", "criticalText": "temperature indicates severe feeder overheating risk"},
            "vibration": {"label": "feeder/vibrator vibration", "unit": "g", "highWarning": 1.8, "highCritical": 3.2, "scale": 1.25, "warningText": "vibration suggests feeder or vibrator mechanical drift", "criticalText": "vibration indicates possible feeder jam, looseness, or bearing damage"},
            "current_amp": {"label": "feeder/vibrator motor current", "unit": "A", "highWarning": 7.5, "highCritical": 10.5, "scale": 0.75, "warningText": "current indicates rising feeder motor load", "criticalText": "current indicates likely feeder motor overload or obstruction"},
            "weight_kg": {"label": "stored material weight", "unit": "kg", "lowWarning": 80, "lowCritical": 40, "highWarning": 430, "highCritical": 475, "scale": 0.025, "lowWarningText": "weight indicates low hopper inventory", "lowCriticalText": "weight indicates near-empty hopper", "highWarningText": "weight indicates hopper is approaching full capacity", "highCriticalText": "weight indicates hopper overflow risk"},
            "level_percent": {"label": "fill level", "unit": "%", "lowWarning": 16, "lowCritical": 8, "highWarning": 86, "highCritical": 95, "scale": 0.12, "lowWarningText": "level indicates low hopper fill", "lowCriticalText": "level indicates near-empty hopper", "highWarningText": "level indicates hopper is approaching overflow", "highCriticalText": "level indicates critical hopper overflow risk"},
        },
    },
    "Mixer_01": {
        "name": "Mixer",
        "thresholds": {
            "temperature": {"label": "motor/process temperature", "unit": "C", "highWarning": 45, "highCritical": 65, "scale": 0.12, "warningText": "temperature is above normal mixer operating range", "criticalText": "temperature indicates severe mixer overheating risk"},
            "vibration": {"label": "shaft/motor vibration", "unit": "g", "highWarning": 2.6, "highCritical": 4.2, "scale": 1.10, "warningText": "vibration suggests mixer shaft imbalance or bearing wear", "criticalText": "vibration indicates severe mixer mechanical stress"},
            "current_amp": {"label": "motor current", "unit": "A", "highWarning": 9.0, "highCritical": 13.0, "scale": 0.70, "warningText": "current indicates rising mixer load", "criticalText": "current indicates likely mixer motor overload"},
            "weight_kg": {"label": "batch load", "unit": "kg", "lowWarning": 70, "lowCritical": 40, "highWarning": 220, "highCritical": 270, "scale": 0.025, "lowWarningText": "weight indicates underloaded mixer batch", "lowCriticalText": "weight indicates critically low mixer batch load", "highWarningText": "weight indicates heavy mixer batch", "highCriticalText": "weight indicates mixer overfill risk"},
            "level_percent": {"label": "batch fill/load", "unit": "%", "lowWarning": 23, "lowCritical": 13, "highWarning": 73, "highCritical": 90, "scale": 0.12, "lowWarningText": "level indicates underloaded mixer batch", "lowCriticalText": "level indicates critically low mixer batch load", "highWarningText": "level indicates mixer batch is near maximum load", "highCriticalText": "level indicates mixer overfill risk"},
        },
    },
    "Conveyor_01": {
        "name": "Conveyor",
        "thresholds": {
            "temperature": {"label": "motor/bearing temperature", "unit": "C", "highWarning": 42, "highCritical": 60, "scale": 0.12, "warningText": "temperature is above normal conveyor motor/bearing range", "criticalText": "temperature indicates severe conveyor overheating risk"},
            "vibration": {"label": "belt/motor vibration", "unit": "g", "highWarning": 1.6, "highCritical": 3.0, "scale": 1.20, "warningText": "vibration suggests belt misalignment or bearing wear", "criticalText": "vibration indicates possible belt jam or severe mechanical stress"},
            "current_amp": {"label": "motor current", "unit": "A", "highWarning": 6.5, "highCritical": 9.5, "scale": 0.80, "warningText": "current indicates rising conveyor drive load", "criticalText": "current indicates likely conveyor motor overload or jam"},
            "weight_kg": {"label": "carried load", "unit": "kg", "highWarning": 45, "highCritical": 65, "scale": 0.035, "warningText": "weight indicates heavy material load on belt", "criticalText": "weight indicates conveyor overload risk"},
            "level_percent": {"label": "belt occupancy/load", "unit": "%", "highWarning": 56, "highCritical": 81, "scale": 0.10, "warningText": "level indicates high conveyor occupancy", "criticalText": "level indicates critical conveyor load occupancy"},
        },
    },
}


class TelemetryValidationError(ValueError):
    pass


@dataclass(frozen=True)
class CanonicalTelemetry:
    device_id: str
    machine: str
    tick: int
    timestamp: datetime
    timestamp_text: str
    sensors: dict[str, Any]
    status: str
    anomaly_score: float
    decision_reason: list[Any]
    payload: dict[str, Any]


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(float(value))


def _normalize_source(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        return "simulation"
    normalized = value.strip().lower()
    if normalized == "hardware":
        return "hardware"
    if normalized in SIMULATION_SOURCES:
        return "simulation"
    return normalized


def _normalize_machine(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    normalized = value.strip()
    for allowed in ALLOWED_MACHINES:
        if normalized.lower() == allowed.lower():
            return allowed
    return None


def _coerce_tick(value: Any) -> int:
    if isinstance(value, bool):
        raise TelemetryValidationError("tick must be an integer")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        stripped = value.strip()
        if stripped.isdigit():
            return int(stripped)
    raise TelemetryValidationError("tick must be an integer")


def _parse_timestamp(value: Any) -> tuple[datetime, str]:
    if value is None:
        now = datetime.now(timezone.utc).replace(microsecond=0)
        return now.replace(tzinfo=None), now.isoformat().replace("+00:00", "Z")

    if not isinstance(value, str) or not value.strip():
        raise TelemetryValidationError("timestamp must be an ISO 8601 string")

    normalized = value.strip()
    parse_value = normalized.replace("Z", "+00:00") if normalized.endswith("Z") else normalized
    try:
        parsed = datetime.fromisoformat(parse_value)
    except ValueError as exc:
        raise TelemetryValidationError("timestamp must be an ISO 8601 string") from exc

    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)

    return parsed, normalized


def _normalize_sensors(value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise TelemetryValidationError("sensors must be an object")

    sensors: dict[str, Any] = {}
    for key, sensor_value in value.items():
        if not isinstance(key, str) or not key.strip():
            raise TelemetryValidationError("sensor keys must be non-empty strings")
        if sensor_value is None:
            sensors[key] = None
            continue
        if not _is_number(sensor_value):
            raise TelemetryValidationError(f"sensor {key} must be numeric or null")
        sensors[key] = float(sensor_value)
    return sensors


def _available_number(sensors: dict[str, Any], key: str) -> float | None:
    value = sensors.get(key)
    return float(value) if _is_number(value) else None


def _hardware_bool(hardware: Any, key: str) -> bool:
    return isinstance(hardware, dict) and hardware.get(key) is True


def _status_from_score(score: float) -> str:
    if score >= 7.0:
        return "CRITICAL"
    if score >= 3.0:
        return "WARNING"
    if score > 0:
        return "WATCH"
    return "RUNNING"


def _add_reason(
    *,
    reasons: list[str],
    profile_name: str,
    cfg: dict[str, Any],
    sensor_key: str,
    value: float,
    amount: float,
    text: str,
) -> None:
    reasons.append(
        f"{profile_name} {cfg['label']}: {text}; {sensor_key}={value:.2f} {cfg.get('unit', '')} (+{amount:.2f})"
    )


def _score_profiled_telemetry(
    *,
    device_id: str,
    sensors: dict[str, Any],
    source: str,
    hardware: Any = None,
) -> tuple[str, float, list[str]]:
    profile = SENSOR_PROFILES.get(device_id)
    if not profile:
        raise TelemetryValidationError("Unknown machine profile")

    score = 0.0
    reasons: list[str] = []
    missing_required: list[str] = []
    values = dict(sensors)

    if source == "hardware" and device_id == "Mixer_01" and isinstance(hardware, dict) and hardware.get("motor_running") is False:
        values["current_amp"] = 0.0

    for sensor_key, cfg in profile["thresholds"].items():
        value = _available_number(values, sensor_key)
        if value is None:
            if source != "hardware":
                missing_required.append(sensor_key)
            continue

        if cfg.get("highCritical") is not None and value >= cfg["highCritical"]:
            amount = 3.0 + (value - cfg["highCritical"]) * cfg["scale"]
            score += amount
            _add_reason(
                reasons=reasons,
                profile_name=profile["name"],
                cfg=cfg,
                sensor_key=sensor_key,
                value=value,
                amount=amount,
                text=cfg.get("criticalText") or cfg.get("highCriticalText"),
            )
            continue

        if cfg.get("lowCritical") is not None and value <= cfg["lowCritical"]:
            amount = 3.0 + (cfg["lowCritical"] - value) * cfg["scale"]
            score += amount
            _add_reason(
                reasons=reasons,
                profile_name=profile["name"],
                cfg=cfg,
                sensor_key=sensor_key,
                value=value,
                amount=amount,
                text=cfg["lowCriticalText"],
            )
            continue

        if cfg.get("highWarning") is not None and value > cfg["highWarning"]:
            amount = 1.0 + (value - cfg["highWarning"]) * cfg["scale"]
            score += amount
            _add_reason(
                reasons=reasons,
                profile_name=profile["name"],
                cfg=cfg,
                sensor_key=sensor_key,
                value=value,
                amount=amount,
                text=cfg.get("warningText") or cfg.get("highWarningText"),
            )

        if cfg.get("lowWarning") is not None and value < cfg["lowWarning"]:
            amount = 1.0 + (cfg["lowWarning"] - value) * cfg["scale"]
            score += amount
            _add_reason(
                reasons=reasons,
                profile_name=profile["name"],
                cfg=cfg,
                sensor_key=sensor_key,
                value=value,
                amount=amount,
                text=cfg["lowWarningText"],
            )

    if missing_required:
        return "CRITICAL", 100.0, [f"Invalid simulation sensor data: missing {', '.join(missing_required)}"]

    hardware_overcurrent_fault = source == "hardware" and _hardware_bool(hardware, "overcurrent_fault")
    if hardware_overcurrent_fault:
        score += 4.0
        reasons.append("Mixer ESP32 reports overcurrent_fault=true; motor protection fault is active (+4.00)")

    if hardware_overcurrent_fault:
        status = "CRITICAL"
    elif source == "hardware" and len(reasons) >= 3:
        status = "CRITICAL"
    elif source == "hardware" and len(reasons) >= 2 and score < 7.0:
        status = "WARNING"
    else:
        status = _status_from_score(score)

    if status == "RUNNING":
        reasons.append(f"{profile['name']} operating within {'hardware' if source == 'hardware' else 'simulation'} normal range")

    return status, round(score, 2), reasons


def _normalize_diagnostics(payload: dict[str, Any], device_id: str, sensors: dict[str, Any], source: str) -> tuple[str, float, list[Any]]:
    return _score_profiled_telemetry(
        device_id=device_id,
        sensors=sensors,
        source=source,
        hardware=payload.get("hardware"),
    )


def validate_telemetry_payload(payload: Any, expected_device_id: str | None = None) -> CanonicalTelemetry:
    if not isinstance(payload, dict):
        raise TelemetryValidationError("payload must be a JSON object")

    device_id = payload.get("device_id") or payload.get("machine_id")
    if device_id not in ALLOWED_DEVICE_IDS:
        raise TelemetryValidationError("device_id is not allowed")
    if expected_device_id and device_id != expected_device_id:
        raise TelemetryValidationError("topic device_id does not match payload device_id")

    machine = _normalize_machine(payload.get("machine") or payload.get("machine_type"))
    if machine not in ALLOWED_MACHINES:
        raise TelemetryValidationError("machine is not allowed")

    tick = _coerce_tick(payload.get("tick"))

    sensors = _normalize_sensors(payload.get("sensors"))
    source = _normalize_source(payload.get("source"))

    status, anomaly_score, decision_reason = _normalize_diagnostics(payload, device_id, sensors, source)

    timestamp, timestamp_text = _parse_timestamp(payload.get("timestamp"))
    normalized_payload = dict(payload)
    normalized_payload.update(
        {
            "device_id": device_id,
            "machine": machine,
            "machine_type": payload.get("machine_type") or machine,
            "source": source,
            "tick": tick,
            "timestamp": timestamp_text,
            "sensors": sensors,
            "status": status,
            "anomaly_score": anomaly_score,
            "decision_reason": decision_reason,
        }
    )

    return CanonicalTelemetry(
        device_id=device_id,
        machine=machine,
        tick=tick,
        timestamp=timestamp,
        timestamp_text=timestamp_text,
        sensors=sensors,
        status=status,
        anomaly_score=float(anomaly_score),
        decision_reason=decision_reason,
        payload=normalized_payload,
    )


def make_sensor_reading(
    *,
    device_id: str,
    sensor_id: str,
    tick: int | None = None,
    status: str | None = None,
    anomaly_score: float | None = None,
    decision_reason: Any = None,
    sensors: dict[str, Any] | None = None,
    payload: dict[str, Any] | None = None,
    timestamp: datetime | None = None,
) -> SensorReading:
    return SensorReading(
        device_id=device_id,
        sensor_id=sensor_id,
        tick=tick,
        status=status,
        anomaly_score=anomaly_score,
        decision_reason=decision_reason,
        sensors=sensors,
        payload=payload,
        timestamp=timestamp or datetime.utcnow(),
    )


async def persist_sensor_readings(db: AsyncSession, readings: list[SensorReading]) -> list[SensorReading]:
    for reading in readings:
        db.add(reading)
    await db.commit()
    for reading in readings:
        await db.refresh(reading)
    return readings


async def persist_canonical_telemetry(db: AsyncSession, telemetry: CanonicalTelemetry) -> SensorReading:
    reading = make_sensor_reading(
        device_id=telemetry.device_id,
        sensor_id=telemetry.machine,
        tick=telemetry.tick,
        status=telemetry.status,
        anomaly_score=telemetry.anomaly_score,
        decision_reason=telemetry.decision_reason,
        sensors=telemetry.sensors,
        payload=telemetry.payload,
        timestamp=telemetry.timestamp,
    )
    created = await persist_sensor_readings(db, [reading])
    return created[0]


async def broadcast_readings(manager: Any, readings: list[SensorReading]) -> None:
    if not manager:
        return
    await manager.broadcast_json(
        {
            "type": "reading_batch",
            "data": [reading.to_dict() for reading in readings],
        }
    )
