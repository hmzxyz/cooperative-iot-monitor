# Current Repository State - 22/05/2026

This document is a repository-grounded audit snapshot for the PFE report rewrite. It describes what is currently implemented in the codebase and flags obsolete claims to avoid. It is documentation only.

## 1. CURRENT RUNTIME ARCHITECTURE

The current implemented runtime is:

```text
Node-RED -> Mosquitto MQTT -> FastAPI MQTT subscriber -> PostgreSQL -> React dashboard
```

It is not Node-RED direct-to-PostgreSQL anymore, and it is not browser-MQTT-first.

Real flow:

- `simulation/flow.json` generates machine telemetry.
- Node-RED publishes MQTT to `cooperative/device/{device_id}/telemetry`.
- `backend/app/mqtt_subscriber.py` subscribes to `cooperative/device/+/telemetry`.
- `backend/app/telemetry.py` validates and persists readings.
- PostgreSQL stores readings in `sensor_readings`.
- React hydrates and displays data through FastAPI REST plus backend WebSocket `/ws/live`.

Supporting files: `docker-compose.yml`, `simulation/flow.json`, `backend/app/main.py`, `backend/app/mqtt_subscriber.py`, `backend/app/telemetry.py`, `frontend/src/App.jsx`, `frontend/src/hooks/useLiveReadings.js`.

## 2. MQTT CONTRACT

Current topic:

```text
cooperative/device/{device_id}/telemetry
```

Backend subscription wildcard:

```text
cooperative/device/+/telemetry
```

The current topic is `cooperative/device/{device_id}/telemetry`, not `cooperative/device/{device_id}/sensor/{sensor_id}`.

Payload fields:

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

Allowed devices:

- `Hopper_01`
- `Mixer_01`
- `Conveyor_01`

Allowed machines:

- `Hopper`
- `Mixer`
- `Conveyor`

Allowed statuses:

- `RUNNING`
- `WATCH`
- `WARNING`
- `CRITICAL`

Supporting files: `simulation/flow.json`, `backend/app/mqtt_subscriber.py`, `backend/app/telemetry.py`, `docs/mqtt_contract.md`.

## 3. DATA PERSISTENCE

FastAPI is the persistence authority.

Node-RED does not currently write directly to PostgreSQL in the active flow. It publishes MQTT; FastAPI consumes MQTT and inserts into PostgreSQL through SQLAlchemy.

Main tables/entities:

`sensor_readings`

- `id`
- `device_id`
- `sensor_id` stores machine type, e.g. `Hopper`
- `tick`
- `status`
- `anomaly_score`
- `decision_reason` JSONB
- `sensors` JSONB
- `payload` JSONB legacy/canonical copy
- `timestamp`

`users`

- `id`
- `email`
- `username`
- `hashed_password`
- `role`
- `is_blocked`
- `security_question`
- `security_answer_hash`
- `phone`
- `last_login`
- `created_at`

There is also a legacy/compatibility write path: `POST /v1/analyze` can persist readings if called, but it is not the active Node-RED Docker flow.

Supporting files: `backend/app/models/sensor_reading.py`, `backend/app/models/user.py`, `backend/app/telemetry.py`, `backend/app/routers/analyze.py`, `backend/alembic/versions/*.py`.

## 4. FRONTEND DATA PATH

React gets live data from the backend, not directly from Mosquitto.

Current frontend data path:

- REST hydration: `GET /api/sensors/devices`, `GET /api/sensors/latest`, `GET /api/sensors/alerts`, `GET /api/predict/insights`.
- History polling: `GET /api/sensors/?sensor_id=...&device_id=...&limit=40`.
- Live updates: browser WebSocket to `/ws/live?token=...`.
- Nginx proxies `/api/` and `/ws/` to the backend.

There is no active `frontend/src/MqttManager.js`, no `mqtt` frontend dependency, and no production browser MQTT path. Mock/fallback sensor generation has also been removed from the active frontend; waiting states show placeholders instead.

Supporting files: `frontend/src/App.jsx`, `frontend/src/hooks/useLiveReadings.js`, `frontend/src/hooks/useSensorHistory.js`, `frontend/src/api.js`, `frontend/nginx.conf`, `frontend/package.json`.

## 5. AUTHENTICATION AND ROLES

Implemented runtime roles are:

- `admin`
- `technician`

No `viewer` role is currently accepted by backend runtime validation or frontend role normalization.

Technicians are created and managed by admins through:

- Backend: `/api/admin/users`
- Frontend: `UserManagementPanel.jsx`

Admin management supports:

- list users
- create technician
- update technician email/username
- block technician
- unblock technician
- delete technician

Self-registration still exists as a backend endpoint: `POST /api/auth/register`, but it only allows `role: "technician"`. The current Login UI does not expose registration. OTP endpoints also exist, and `verify-otp` can auto-provision a technician if one does not exist. For the report, describe admin-created technicians as the intended UI workflow, and mention backend self-registration only if discussing residual/legacy API surface.

Supporting files: `backend/app/auth.py`, `backend/app/routers/auth.py`, `backend/app/routers/admin.py`, `backend/app/seed.py`, `frontend/src/context/AuthContext.jsx`, `frontend/src/pages/LoginPage.jsx`, `frontend/src/components/UserManagementPanel.jsx`.

## 6. ALERTING AND ANOMALY LOGIC

Current anomaly detection is rule/threshold/scoring based, not ML based.

Node-RED computes:

- `status`
- `anomaly_score`
- `decision_reason`

Rules check temperature, vibration, current, weight, and level thresholds per machine. Combined symptoms add extra score.

Status mapping in Node-RED:

- `RUNNING`: score `0`
- `WATCH`: score `> 0` and `< 3`
- `WARNING`: score `>= 3` and `< 7`
- `CRITICAL`: score `>= 7`

Backend predictive insight is rule-derived from persisted status, score, sensors, and decision reasons. It returns likely causes, recommended actions, confidence, and severity.

Email alerts exist. They are triggered after MQTT ingestion for `WARNING` and `CRITICAL` readings only, sent to active non-blocked technicians, with a default cooldown of 300 seconds per device/status. SMTP is configured through backend environment variables and uses the configured SMTP provider; the active Docker runtime does not include a mail catcher service.

Supporting files: `simulation/flow.json`, `backend/app/services/predictive_insights.py`, `backend/app/services/anomaly_email_alerts.py`, `backend/app/utils/email_utils.py`, `docker-compose.yml`.

## 7. NODE-RED SIMULATION

Current Node-RED simulates three machines:

- `Hopper_01`
- `Mixer_01`
- `Conveyor_01`

Sensor fields:

- `temperature`
- `vibration`
- `current_amp`
- `weight_kg`
- `level_percent`

The active inject node is named `TICK 1S`, but its `repeat` value is `"10"`, so the visible runtime tick frequency is every 10 seconds.

Outputs:

- MQTT output to `cooperative/device/{device_id}/telemetry`
- Debug output named `Monitor`

No active PostgreSQL node or file output was found in `simulation/flow.json`.

Supporting files: `simulation/flow.json`, `simulation/README.md`, `simulation/settings.js`.

## 8. DOCKER SERVICES

`docker-compose.yml` defines:

`mosquitto`

- Purpose: MQTT broker.
- Host port: `1883:1883`.
- Config enables MQTT `1883` and WebSocket listener `9001`, but Compose does not publish `9001` to the host.
- Volumes: Mosquitto config, `mosquitto_data`, `mosquitto_log`.

`postgres`

- Purpose: PostgreSQL persistence.
- Port: `5432:5432`.
- Env: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`.
- Volume: `postgres_data`.
- Healthcheck with `pg_isready`.

`nodered`

- Purpose: Node-RED simulation engine.
- Port: `1880:1880`.
- Env: `TZ`, `FLOWS=flow.json`.
- Volume: `./simulation:/data`.
- Depends on Mosquitto and Postgres.

`backend`

- Purpose: FastAPI API, MQTT subscriber, persistence, WebSocket, auth, email alert dispatch.
- Port: `8000:8000`.
- Env: `DATABASE_URL`, `MQTT_BROKER_HOST`, `MQTT_BROKER_PORT`, `MQTT_TOPIC`, `JWT_SECRET_KEY`, `SEED_SUPERUSER_*`, SMTP vars, `PREDICTIVE_ALERT_COOLDOWN_SECONDS`.
- Depends on Postgres health and Mosquitto.

`frontend`

- Purpose: React dashboard served by Nginx.
- Port: `80:80`.
- Build arg: `VITE_API_BASE_URL`, default `/api`.
- Depends on backend health.

There is no root `.env.example`; the env example present is `backend/env.example`.

## 9. API ENDPOINTS

Main implemented endpoints:

Auth:

- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/register`
- `POST /api/auth/send-otp`
- `POST /api/auth/verify-otp`

Admin:

- `GET /api/admin/users`
- `POST /api/admin/users`
- `PATCH /api/admin/users/{user_id}`
- `PATCH /api/admin/users/{user_id}/block`
- `PATCH /api/admin/users/{user_id}/unblock`
- `DELETE /api/admin/users/{user_id}`

Sensors/history/alerts:

- `GET /api/sensors/devices`
- `GET /api/sensors/latest`
- `GET /api/sensors/`
- `GET /api/sensors/alerts`

Prediction/insight:

- `GET /api/predict/analytics`
- `GET /api/predict/insights`

WebSocket:

- `GET /ws/live` as WebSocket route, with token query parameter when auth is required.

Health:

- `GET /health`

Legacy ingest:

- `POST /v1/analyze`

Supporting files: `backend/app/main.py`, `backend/app/routers/auth.py`, `backend/app/routers/admin.py`, `backend/app/routers/sensors.py`, `backend/app/routers/predict.py`, `backend/app/routers/analyze.py`, `backend/app/ws.py`.

## 10. CURRENT DASHBOARD FEATURES

Implemented frontend features:

- Login page.
- Authenticated dashboard shell.
- Navbar with backend live connection state.
- User menu and sign out.
- Admin-only user management panel.
- Machine selector.
- Live sensor cards for selected machine.
- Machine-aware sensor labels.
- Diagnostic Panel showing status, anomaly score, tick, timestamp, decision reasons, likely causes, and recommended checks.
- Latest Alerts panel.
- Recent alert history panel.
- Native SVG history charts for the five sensor keys.
- REST hydration and backend WebSocket live updates.

Supporting files: `frontend/src/App.jsx`, `frontend/src/pages/LoginPage.jsx`, `frontend/src/components/Navbar.jsx`, `frontend/src/components/UserManagementPanel.jsx`, `frontend/src/components/SensorCard.jsx`, `frontend/src/components/MachineStatusPanel.jsx`, `frontend/src/components/PredictiveInsightPanel.jsx`, `frontend/src/components/AlertHistoryPanel.jsx`, `frontend/src/components/HistoryChart.jsx`.

## 11. OBSOLETE OR MISLEADING REPORT CLAIMS TO AVOID

Do not say:

- The active topic is `cooperative/device/{device_id}/sensor/{sensor_id}`.
- The current sensors are `temperature`, `humidity`, `weight`, and `flow`.
- React production dashboard consumes Mosquitto directly through browser MQTT.
- `frontend/src/MqttManager.js` is active.
- Mock/fallback data is part of the current production dashboard.
- Node-RED writes directly to PostgreSQL.
- There is an active Viewer actor.
- ML was evaluated as a prototype experiment and is not part of the final runtime.
- The archived ESP32 firmware/simulator is the active deployed runtime.
- Mosquitto WebSocket `9001` is exposed to the host by Compose; the config listens on it, but Compose only maps `1883`.
- The backend default database is SQLite; current code defaults to PostgreSQL.
- The WebSocket endpoint is `/ws`; the implemented endpoint is `/ws/live`.
- Password reset UI is implemented in the current frontend.

Docs with stale claims include parts of `docs/implementation_gap_analysis.md`, `docs/deletion_plan.md`, `docs/frontend_alignment_plan.md`, `docs/admin_management_gap_plan.md`, and `docs/admin_technician_email_plan.md`. `docs/report_alignment_todo.md` is closer to the current runtime.

## 12. RECOMMENDED PFE REPORT TRUTH

Use this truth statement:

> The implemented prototype is a Dockerized Industry 4.0 monitoring platform where a Node-RED simulator generates telemetry for Hopper, Mixer, and Conveyor machines, publishes bundled JSON readings to Mosquitto on `cooperative/device/{device_id}/telemetry`, and a FastAPI backend subscribes to MQTT, validates readings, persists them in PostgreSQL, broadcasts live updates through `/ws/live`, and exposes authenticated REST APIs for current values, history, alerts, diagnostic guidance, authentication, and admin technician management. The human actors are Administrator and Technician. Anomaly detection is threshold/rule/scoring based, not ML based. The React dashboard consumes FastAPI REST and backend WebSocket data, not browser MQTT. The system is a functional prototype with simulated machines and email alert support through the configured SMTP provider; real ESP32 deployment and ML training remain future or archived work.

## 13. FILES THAT SUPPORT YOUR FINDINGS

Core architecture:

- `docker-compose.yml`
- `README.md`
- `backend/app/main.py`
- `backend/app/mqtt_subscriber.py`
- `backend/app/telemetry.py`

MQTT and simulation:

- `simulation/flow.json`
- `simulation/README.md`
- `mosquitto/mosquitto.conf`
- `docs/mqtt_contract.md`
- `docs/simulation_sensor_model.md`

Persistence:

- `backend/app/database.py`
- `backend/app/models/sensor_reading.py`
- `backend/app/models/user.py`
- `backend/alembic/versions/001_initial_schema.py`
- `backend/alembic/versions/004_add_sensor_readings_bundle_columns.py`
- `backend/alembic/versions/006_add_user_is_blocked.py`

Auth/admin:

- `backend/app/auth.py`
- `backend/app/routers/auth.py`
- `backend/app/routers/admin.py`
- `backend/app/seed.py`
- `frontend/src/context/AuthContext.jsx`
- `frontend/src/components/UserManagementPanel.jsx`

REST/WebSocket/dashboard:

- `backend/app/routers/sensors.py`
- `backend/app/routers/predict.py`
- `backend/app/ws.py`
- `backend/app/realtime.py`
- `frontend/src/App.jsx`
- `frontend/src/hooks/useLiveReadings.js`
- `frontend/src/hooks/useSensorHistory.js`
- `frontend/nginx.conf`

Alerts/email:

- `backend/app/services/anomaly_email_alerts.py`
- `backend/app/services/predictive_insights.py`
- `backend/app/utils/email_utils.py`
- `backend/env.example`

Obsolete/archive evidence:

- `archive/esp32-firmware/`
- `archive/esp32-simulators/`
- `archive/iot-ai-system-ml-prototype/`
- `docs/implementation_gap_analysis.md`
- `docs/frontend_alignment_plan.md`
- `docs/admin_management_gap_plan.md`
