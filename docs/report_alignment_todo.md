# Report And Runtime Alignment Checklist

This checklist aligns the written report with the current implemented runtime. Use it before final submission to remove outdated architecture claims and make sure the report describes the system that actually runs.

## 1. Current Final Architecture Summary

The implemented production-style local runtime is:

```text
Node-RED simulator
  -> Mosquitto MQTT broker
  -> FastAPI MQTT subscriber and API
  -> PostgreSQL
  -> React dashboard through FastAPI REST and /ws/live
```

Node-RED generates canonical telemetry payloads and publishes them to Mosquitto. FastAPI subscribes to the canonical MQTT topic, validates payloads, persists readings to PostgreSQL, generates backend-facing telemetry records, broadcasts live updates through `/ws/live`, and exposes authenticated REST endpoints for latest readings, history, predictions, alerts, authentication, and admin technician management. React consumes FastAPI REST and backend WebSocket updates.

## 2. Final Service Responsibilities

### Node-RED

- Generates simulated telemetry for `Hopper_01`, `Mixer_01`, and `Conveyor_01`.
- Publishes canonical JSON payloads to Mosquitto.
- Computes simulation-oriented `status`, `anomaly_score`, and `decision_reason`.
- Does not write directly to PostgreSQL.
- Does not provide the production dashboard UI.

### Mosquitto

- Acts as the MQTT broker between Node-RED and FastAPI.
- Receives telemetry on the canonical device telemetry topic.
- Exposes TCP MQTT on `1883`.
- WebSocket support on `9001` may remain documented only as optional/development broker support, not the production dashboard path.

### FastAPI

- Owns MQTT ingestion from Mosquitto.
- Validates canonical telemetry payloads.
- Persists readings to PostgreSQL.
- Exposes authenticated REST endpoints for dashboard data, historical charts, predictions, alert history, authentication, and admin workflows.
- Broadcasts live readings through `/ws/live`.
- Generates diagnostic maintenance guidance from persisted telemetry.
- Sends predictive anomaly email alerts with cooldown.

### PostgreSQL

- Stores users and sensor readings.
- Stores the canonical sensor bundle in JSON form alongside status, anomaly score, decision reasons, device ID, machine, tick, and timestamp.
- Serves as the durable source for dashboard REST hydration, history charts, alert history, and prediction endpoints.

### React

- Provides the authenticated dashboard UI.
- Consumes FastAPI REST endpoints for hydration, history charts, alert history, and diagnostic guidance.
- Consumes FastAPI `/ws/live` for live updates.
- Does not consume Mosquitto directly in the production data path.
- Displays live sensor values, historical charts, the Diagnostic Panel, alert history, and admin technician management.

### Configured SMTP Provider

- Email is sent through the SMTP provider configured by backend environment variables.
- Gmail SMTP or another external SMTP provider can be configured for real email delivery.
- Email behavior covers technician credential emails and predictive anomaly alert notifications.

## 3. Current MQTT Topic

The current canonical MQTT topic is:

```text
cooperative/device/{device_id}/telemetry
```

Report text should use this topic as the final implemented contract.

## 4. Current Payload Fields

The current telemetry payload fields are:

- `device_id`
- `machine`
- `tick`
- `timestamp`
- `sensors.temperature`
- `sensors.vibration`
- `sensors.current_amp`
- `sensors.weight_kg`
- `sensors.level_percent`
- `status`
- `anomaly_score`
- `decision_reason`

The sensor schema is fixed across all machines, while interpretation is machine-specific.

## 5. Replace Old MQTT Topic Wording

If the report still mentions the older per-sensor topic form, replace it:

```text
cooperative/device/{device_id}/sensor/{sensor_id}
```

with the current canonical topic:

```text
cooperative/device/{device_id}/telemetry
```

The report should describe payloads as bundled machine telemetry, not one MQTT message per sensor.

## 6. Browser MQTT And Port 9001 Wording

React does not consume Mosquitto directly in production. The dashboard consumes:

- FastAPI REST endpoints
- FastAPI `/ws/live`

Mosquitto WebSocket port `9001` can remain in the report only as optional/development broker WebSocket support. It should not be described as the main dashboard live-data path.

## 7. Actor Model

The final actor model is:

- Administrator
- Technician

There is no Viewer role in the implemented runtime. Any report references to Viewer should be removed or rewritten.

## 8. Implemented Admin Workflows

Administrator workflows currently implemented:

- Login.
- Create technician.
- Update technician.
- Block technician.
- Unblock technician.
- Delete technician.
- Send technician credential email.
- Access admin-only technician management UI.

Admin user management is restricted to administrators.

## 9. Implemented Technician Workflows

Technician workflows currently implemented:

- Login.
- Dashboard monitoring.
- Live sensor values.
- Historical charts.
- Diagnostic Panel.
- Latest Alerts.
- Alert history.
- Receive predictive anomaly email alerts.

Technicians cannot access admin user management.

## 10. Implemented Monitoring Workflows

The monitoring pipeline currently implemented:

1. Node-RED generates machine telemetry.
2. Node-RED publishes telemetry to Mosquitto.
3. FastAPI subscribes to Mosquitto.
4. FastAPI validates canonical payloads.
5. FastAPI persists readings to PostgreSQL.
6. FastAPI broadcasts live readings through `/ws/live`.
7. React receives REST hydration and WebSocket updates.
8. React displays live values, history, diagnostic guidance, and alert history.

## 11. Implemented Alert Workflows

The alert and prediction workflow currently implemented:

1. Node-RED computes rule-based anomaly signals.
2. Telemetry includes `status`, `anomaly_score`, and `decision_reason`.
3. FastAPI validates and persists abnormal readings.
4. Backend diagnostic guidance is generated from the latest persisted telemetry.
5. Predictive anomaly email alerts are sent to active technicians with cooldown behavior.
6. Alert history displays recent `WATCH`, `WARNING`, and `CRITICAL` readings.

Implemented status values:

- `RUNNING`
- `WATCH`
- `WARNING`
- `CRITICAL`

## 12. Sensor Model Note

The fixed sensor schema is intentional for backend validation, database consistency, dashboard charts, CSV export, and future analytics feature extraction.

Machine-specific interpretation:

- Hopper `current_amp` means feeder/vibrator motor current.
- Mixer `current_amp` means mixer motor current.
- Conveyor `current_amp` means conveyor motor current.
- `level_percent` is meaningful for Hopper, Mixer, and Conveyor.
- Thresholds are simulation-oriented and engineering-inspired.
- Thresholds are not manufacturer datasheet values.

Report wording should be honest: use phrases such as "simulation-oriented thresholds", "engineering-inspired ranges", and "chosen to produce plausible operating regimes".

## 13. Chapter 4 Implementation Should Include

Chapter 4 should describe the implemented system in this order:

- Dockerized deployment topology.
- Node-RED simulator and machine profiles.
- Canonical MQTT topic and payload contract.
- Mosquitto broker role.
- FastAPI MQTT subscriber, validation, persistence, and API routes.
- PostgreSQL schema and persisted readings.
- React dashboard architecture using REST and `/ws/live`.
- Live sensor cards and machine-aware labels.
- Historical charts from backend data.
- Diagnostic Panel.
- Latest Alerts panel.
- Alert history panel.
- Predictive anomaly email alert workflow and cooldown.
- Authentication and role model.
- Admin technician management and credential emails.

Avoid presenting planned features as implemented unless they are in the runtime.

## 14. Chapter 5 Validation Should Include

Chapter 5 should validate the implemented runtime with evidence such as:

- `docker compose config` succeeds.
- `docker compose up --build -d` starts all services.
- Node-RED starts with no missing node types.
- Mosquitto shows Node-RED and backend clients connected.
- PostgreSQL receives fresh `Hopper_01`, `Mixer_01`, and `Conveyor_01` rows.
- REST latest-reading endpoint returns all five canonical sensor keys.
- Historical chart endpoints return persisted data.
- `/ws/live` provides backend live updates.
- Alert history returns `WATCH`, `WARNING`, and `CRITICAL` events.
- Predictive insight endpoint returns an insight for selected machines.
- Predictive alert email workflow can be observed through the configured SMTP provider and recipient mailbox.
- Admin can create, update, block/unblock, and delete technicians.
- Technician can log in and view dashboard workflows.
- Technician cannot access admin management.

Validation screenshots should match the final runtime and final labels.

## 15. Report Sections Likely Needing Edits

Review and update these sections if they exist:

- MQTT topic wording.
- Browser MQTT / Mosquitto `9001` wording.
- Actor roles.
- Sensor schema explanation.
- Node-RED to PostgreSQL wording.
- Dashboard data path wording.
- Predictive insight addition.
- Predictive email alert addition.
- Alert history addition.
- Admin technician management addition.
- Sensor ranges and threshold explanation.
- Machine-specific sensor interpretation.

## 16. Remaining Future Work

Future work should be clearly marked as future work, not implemented runtime:

- Dataset export.
- ML experiment after enough historical data is collected, if ever reintroduced.
- Password-change and password-reset improvements.
- Real hardware calibration.
- Machine-specific thresholds stored in the database.
- Adaptive thresholds.
- Calibration from machine datasheets, historical measurements, maintenance records, and operator feedback.

## 17. Final Consistency Checklist

- [ ] Report uses `cooperative/device/{device_id}/telemetry`.
- [ ] Report does not describe the old per-sensor topic as current runtime.
- [ ] Report states React uses FastAPI REST and `/ws/live`.
- [ ] Report does not state React uses browser MQTT as the production data path.
- [ ] Mosquitto `9001` is described only as optional/development WebSocket support.
- [ ] Report actors are Administrator and Technician only.
- [ ] Report contains no Viewer runtime role.
- [ ] Report states Node-RED does not write directly to PostgreSQL.
- [ ] Report includes backend MQTT ingestion and PostgreSQL persistence.
- [ ] Report includes diagnostic maintenance guidance.
- [ ] Report includes predictive anomaly email alerts.
- [ ] Report includes alert history.
- [ ] Report includes admin technician management.
- [ ] Report explains fixed sensor schema and machine-specific interpretation.
- [ ] Report explains thresholds as simulation-oriented, not datasheet-derived.
- [ ] Future work is separated from implemented features.
