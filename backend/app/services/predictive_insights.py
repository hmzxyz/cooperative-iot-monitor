from __future__ import annotations

from typing import Any


SENSOR_RULES = {
    "vibration": {
        "keywords": ("vibration",),
        "causes": [
            "Possible bearing wear, motor alignment issue, or mechanical imbalance.",
        ],
        "actions": [
            "Recommended check: inspect bearings, motor alignment, and rotating assemblies for imbalance.",
        ],
    },
    "current_amp": {
        "keywords": ("current", "amp"),
        "causes": [
            "Possible motor overload, unstable electrical supply, or conveyor obstruction.",
        ],
        "actions": [
            "Recommended check: inspect motor load, electrical supply, and conveyor path for obstruction.",
        ],
    },
    "temperature": {
        "keywords": ("temperature", "heat", "thermal"),
        "causes": [
            "Possible cooling issue, friction, or operating overload.",
        ],
        "actions": [
            "Recommended check: inspect cooling airflow, lubrication/friction points, and load conditions.",
        ],
    },
    "weight_kg": {
        "keywords": ("weight",),
        "causes": [
            "Possible hopper filling issue, material blockage, or sensor calibration drift.",
        ],
        "actions": [
            "Recommended check: inspect hopper filling, material flow/blockage, and weight sensor calibration.",
        ],
    },
    "level_percent": {
        "keywords": ("level",),
        "causes": [
            "Possible hopper filling issue, blockage, or level sensor calibration drift.",
        ],
        "actions": [
            "Recommended check: inspect hopper level, material blockage, and level sensor calibration.",
        ],
    },
}

STATUS_TO_SEVERITY = {
    "RUNNING": "normal",
    "WATCH": "watch",
    "WARNING": "warning",
    "CRITICAL": "critical",
}

SEVERITY_RANK = {
    "normal": 0,
    "watch": 1,
    "warning": 2,
    "critical": 3,
}


def _get_value(reading: Any, key: str, default: Any = None) -> Any:
    if isinstance(reading, dict):
        return reading.get(key, default)
    return getattr(reading, key, default)


def _as_list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _status_severity(status: Any) -> str:
    if not isinstance(status, str):
        return "normal"
    return STATUS_TO_SEVERITY.get(status.strip().upper(), "normal")


def _score_severity(anomaly_score: Any) -> str:
    try:
        score = float(anomaly_score)
    except (TypeError, ValueError):
        return "normal"
    if score >= 2.5:
        return "critical"
    if score >= 1.2:
        return "warning"
    if score >= 0.4:
        return "watch"
    return "normal"


def _max_severity(*severities: str) -> str:
    return max(severities, key=lambda severity: SEVERITY_RANK.get(severity, 0))


def _combined_sensor_severity(current: str, affected_count: int) -> str:
    if affected_count < 2:
        return current
    if current in {"normal", "watch"}:
        return "warning"
    return current


def _reason_mentions_sensor(reason_text: str, sensor_id: str) -> bool:
    lowered = reason_text.lower()
    rule = SENSOR_RULES[sensor_id]
    return sensor_id.lower() in lowered or any(keyword in lowered for keyword in rule["keywords"])


def _affected_sensors(sensors: Any, decision_reason: list[Any]) -> list[str]:
    if not isinstance(sensors, dict):
        return []

    reason_text = " ".join(str(reason) for reason in decision_reason if reason is not None)
    affected = [
        sensor_id
        for sensor_id in SENSOR_RULES
        if sensor_id in sensors and _reason_mentions_sensor(reason_text, sensor_id)
    ]

    return affected


def _dedupe(values: list[str]) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for value in values:
        if value not in seen:
            seen.add(value)
            result.append(value)
    return result


def _confidence(severity: str, affected_count: int, anomaly_score: Any, decision_reason: list[Any]) -> int:
    if severity == "normal":
        return 70 if decision_reason else 60

    base = {
        "watch": 58,
        "warning": 68,
        "critical": 78,
    }.get(severity, 55)

    try:
        score = min(abs(float(anomaly_score)), 3.0)
    except (TypeError, ValueError):
        score = 0.0

    confidence = base + int(score * 5) + max(0, affected_count - 1) * 6
    if decision_reason:
        confidence += 5
    return max(0, min(confidence, 95))


def _build_summary(device_id: str, severity: str, affected_sensors: list[str]) -> str:
    if severity == "normal":
        return f"{device_id} is currently reporting normal operating conditions."

    if affected_sensors:
        labels = ", ".join(sensor_id.replace("_", " ") for sensor_id in affected_sensors)
        return f"{device_id} may become risky because {labels} is outside the expected operating pattern."

    return f"{device_id} may become risky based on the current backend anomaly status."


def generate_predictive_insight(reading: Any) -> dict[str, Any] | None:
    sensors = _get_value(reading, "sensors")
    if not isinstance(sensors, dict) or not sensors:
        return None

    device_id = str(_get_value(reading, "device_id", "") or "").strip()
    machine = str(_get_value(reading, "sensor_id", "") or "").strip()
    status = _get_value(reading, "status")
    anomaly_score = _get_value(reading, "anomaly_score")
    decision_reason = _as_list(_get_value(reading, "decision_reason", []))

    affected = _affected_sensors(sensors, decision_reason)
    severity = _combined_sensor_severity(
        _max_severity(_status_severity(status), _score_severity(anomaly_score)),
        len(affected),
    )

    likely_causes: list[str] = []
    recommended_actions: list[str] = []
    for sensor_id in affected:
        likely_causes.extend(SENSOR_RULES[sensor_id]["causes"])
        recommended_actions.extend(SENSOR_RULES[sensor_id]["actions"])

    if severity == "normal":
        likely_causes = ["No current predictive maintenance issue is indicated by the latest backend reading."]
        recommended_actions = ["Recommended check: continue routine monitoring."]
    elif not likely_causes:
        likely_causes = ["Possible issue indicated by the backend anomaly status; no specific sensor cause was reported."]
        recommended_actions = ["Recommended check: inspect the machine and verify the latest sensor readings."]

    if severity in {"warning", "critical"} and len(affected) > 1:
        recommended_actions.append(
            "Recommended check: prioritize this machine because multiple abnormal signals are present."
        )

    return {
        "severity": severity,
        "affected_machine": machine or device_id or "Unknown machine",
        "issue_summary": _build_summary(device_id or "Selected machine", severity, affected),
        "likely_causes": _dedupe(likely_causes),
        "recommended_actions": _dedupe(recommended_actions),
        "confidence": _confidence(severity, len(affected), anomaly_score, decision_reason),
        "is_predictive": True,
    }
