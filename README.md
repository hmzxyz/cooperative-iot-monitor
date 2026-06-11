# Cooperative IoT Monitor

Dockerized industrial IoT monitoring for cooperative production.

## Stack

- `frontend/` - React 18 + Vite dashboard.
- `backend/` - FastAPI + SQLAlchemy API with Alembic migrations.
- `esp32-simulators/` - Node.js sensor simulator.
- `simulation/` - Node-RED simulation flows for the machine bundle.
- `mosquitto/` - MQTT broker config with TCP `1883` and WebSocket `9001`.

## Quick Start

1. Start the full stack: `docker-compose up -d --build`
2. Open the dashboard: `http://localhost`
3. API health check: `http://localhost:8000/health`
4. MQTT broker ports: TCP `1883`, WebSocket `9001`
5. For technician credential and anomaly emails, configure the backend SMTP variables for your provider before starting the stack.

## Data Flow

`Node-RED or simulator -> Mosquitto -> FastAPI -> PostgreSQL -> React dashboard`

Email delivery uses the configured SMTP provider through backend environment variables; no mail catcher container is part of the active Docker runtime.

## Database Contract

The active Postgres table is `sensor_readings` with bundle-style rows:

- `device_id`
- `sensor_id` as the machine type
- `tick`
- `status`
- `anomaly_score`
- `decision_reason` JSONB
- `sensors` JSONB
- `timestamp`

Simulation and hardware telemetry are stored in this same canonical
`sensor_readings` table. The `source` field inside the persisted payload
separates hardware rows from simulation rows. This avoids duplicating backend
logic and lets the same dashboard, diagnostic, alert, and history mechanisms
work for both data origins. For database inspection, optional read-only views
expose source-specific rows:

- `hardware_sensor_readings` filters rows where `source = hardware`
- `simulation_sensor_readings` filters rows where `source = simulation` or a
  legacy row has no source

## Important Endpoints

- `GET /api/sensors/devices`
- `GET /api/sensors/latest?device_id=...`
- `GET /api/sensors/?sensor_id=...&device_id=...&limit=40`

## Docs

- `backend/README.md`
- `designDocs/README.md`
- `docs/sprints.md`
