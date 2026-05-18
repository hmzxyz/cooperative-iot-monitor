from __future__ import annotations

import asyncio
import logging
import os
import smtplib
import threading
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import AsyncSessionLocal
from app.models.user import User
from app.services.predictive_insights import generate_predictive_insight
from app.utils.email_utils import send_email_sync


logger = logging.getLogger("uvicorn.error")

ALERT_STATUSES = {"WARNING", "CRITICAL"}
DEFAULT_COOLDOWN_SECONDS = 300

_cooldown_lock = threading.Lock()
_last_alert_sent_at: dict[tuple[str, str], datetime] = {}


def _cooldown_seconds() -> int:
    raw_value = os.getenv("PREDICTIVE_ALERT_COOLDOWN_SECONDS", str(DEFAULT_COOLDOWN_SECONDS))
    try:
        seconds = int(raw_value)
    except ValueError:
        return DEFAULT_COOLDOWN_SECONDS
    return max(0, seconds)


def _status(value: Any) -> str:
    return str(value or "").strip().upper()


def _should_attempt_alert(device_id: str, status: str) -> bool:
    key = (device_id, status)
    now = datetime.now(timezone.utc)
    cooldown = timedelta(seconds=_cooldown_seconds())

    with _cooldown_lock:
        last_sent_at = _last_alert_sent_at.get(key)
        if last_sent_at and now - last_sent_at < cooldown:
            return False
        _last_alert_sent_at[key] = now
        return True


def _safe_email_error(exc: Exception) -> str:
    if isinstance(exc, TimeoutError):
        return "email delivery timed out"
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "smtp authentication failed"
    if isinstance(exc, smtplib.SMTPException):
        return "smtp delivery failed"
    if isinstance(exc, OSError):
        return "email service unavailable"
    return "email delivery failed"


def _list_text(label: str, values: Any) -> str:
    if not isinstance(values, list) or not values:
        return f"{label}:\n- None reported."
    lines = [f"{label}:"]
    lines.extend(f"- {value}" for value in values if value)
    return "\n".join(lines)


def _format_timestamp(value: Any) -> str:
    return str(value or "Not reported")


def _format_score(value: Any) -> str:
    try:
        return f"{float(value):.2f}"
    except (TypeError, ValueError):
        return "Not reported"


def _build_alert_subject(reading: dict[str, Any], status: str) -> str:
    return f"[IoT Cooperative Monitor] {status} alert for {reading.get('device_id') or 'unknown machine'}"


def _build_alert_body(reading: dict[str, Any], insight: dict[str, Any] | None, status: str) -> str:
    decision_reason = reading.get("decision_reason")
    if isinstance(decision_reason, list) and decision_reason:
        decision_reason_text = "\n".join(f"- {reason}" for reason in decision_reason if reason)
    else:
        decision_reason_text = "- None reported."

    return (
        "Project: IoT Cooperative Monitor\n\n"
        f"Affected machine / device_id: {reading.get('device_id') or 'Not reported'}\n"
        f"Machine name: {reading.get('sensor_id') or 'Not reported'}\n"
        f"Status: {status}\n"
        f"Anomaly score: {_format_score(reading.get('anomaly_score'))}\n"
        f"Timestamp: {_format_timestamp(reading.get('timestamp'))}\n\n"
        "Decision reason:\n"
        f"{decision_reason_text}\n\n"
        "Predictive issue summary:\n"
        f"{(insight or {}).get('issue_summary') or 'No predictive issue summary reported.'}\n\n"
        f"{_list_text('Likely causes', (insight or {}).get('likely_causes'))}\n\n"
        f"{_list_text('Recommended actions', (insight or {}).get('recommended_actions'))}\n\n"
        "Dashboard URL: http://localhost\n\n"
        "This alert is generated from the latest backend telemetry and rule-based predictive insight."
    )


async def _active_technician_emails(db: AsyncSession) -> list[str]:
    result = await db.execute(
        select(User.email)
        .where(func.lower(User.role) == "technician")
        .where(User.is_blocked.is_(False))
        .order_by(User.email)
    )
    return [email for email in result.scalars().all() if email]


async def send_predictive_alerts_for_reading(reading: dict[str, Any]) -> None:
    status = _status(reading.get("status"))
    device_id = str(reading.get("device_id") or "").strip()

    if status not in ALERT_STATUSES or not device_id:
        return
    if not _should_attempt_alert(device_id, status):
        logger.info("Predictive alert suppressed by cooldown device_id=%s status=%s", device_id, status)
        return

    insight = reading.get("predictive_insight") or generate_predictive_insight(reading)
    async with AsyncSessionLocal() as db:
        recipients = await _active_technician_emails(db)

    if not recipients:
        logger.info("Predictive alert skipped; no active technicians device_id=%s status=%s", device_id, status)
        return

    subject = _build_alert_subject(reading, status)
    body = _build_alert_body(reading, insight, status)
    sent_count = 0

    for recipient in recipients:
        try:
            await asyncio.to_thread(
                send_email_sync,
                to_addr=recipient,
                subject=subject,
                body_text=body,
            )
            sent_count += 1
        except Exception as exc:
            logger.warning(
                "Predictive alert email failed device_id=%s status=%s recipient=%s error=%s",
                device_id,
                status,
                recipient,
                _safe_email_error(exc),
            )

    logger.info(
        "Predictive alert email dispatch complete device_id=%s status=%s recipients=%s sent=%s",
        device_id,
        status,
        len(recipients),
        sent_count,
    )
