# Rule-Based Diagnostic Logic

## Purpose

The diagnostic logic converts machine telemetry into a current machine status, anomaly score, decision reasons, and maintenance recommendations. It is designed to be transparent, easy to explain, and suitable for a prototype industrial monitoring system.

## Runtime Position

The runtime pipeline is:

```text
Node-RED -> Mosquitto MQTT -> FastAPI -> PostgreSQL -> React
```

- Node-RED generates telemetry and initial machine conditions.
- FastAPI receives, validates, persists, and exposes readings.
- React displays the Diagnostic Panel and alert history.

## Canonical MQTT Topic

```text
cooperative/device/{device_id}/telemetry
```

## Canonical Payload Fields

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

## Status Levels

- `RUNNING`: normal operating condition
- `WATCH`: early deviation or weak abnormal signal
- `WARNING`: abnormal condition requiring maintenance attention
- `CRITICAL`: severe abnormal condition requiring priority inspection

## Sensor Interpretation Per Machine

### Hopper

- `temperature`: feeder or motor area temperature
- `vibration`: feeder or vibrator vibration
- `current_amp`: feeder or vibrator motor current
- `weight_kg`: stored material weight
- `level_percent`: hopper fill level

### Mixer

- `temperature`: motor or process temperature
- `vibration`: shaft or motor vibration
- `current_amp`: mixer motor current
- `weight_kg`: batch load
- `level_percent`: batch fill or load level

### Conveyor

- `temperature`: motor or bearing temperature
- `vibration`: belt or motor vibration
- `current_amp`: conveyor motor current
- `weight_kg`: carried load
- `level_percent`: belt occupancy or load level

## Rule Categories

- temperature deviation
- vibration increase
- current overload
- load or fill abnormality
- combined abnormal indicators

## Anomaly Score

`anomaly_score` increases when sensor values leave normal ranges. Several abnormal sensors increase severity further. The score contributes to status classification and downstream diagnostic reasoning.

The score is simulation-oriented. It is not a manufacturer-certified risk score.

## Decision Reason

`decision_reason` is a human-readable explanation of which sensor or rule contributed to the status. It appears in the Diagnostic Panel and alert history so technicians can see why the system classified a reading as `WATCH`, `WARNING`, or `CRITICAL`.

## Likely Causes

Likely causes are generated as explanatory guidance, not as a claim of physical proof.

- Vibration can indicate bearing wear, misalignment, or imbalance.
- Current can indicate overload or obstruction.
- Temperature can indicate overheating, friction, or load-related stress.
- Weight or level can indicate overfill, underfill, blockage, or abnormal load behavior.

## Recommended Checks

Recommended checks are concise technician actions derived from the rule-based insight service:

- inspect the machine visually
- check the sensor trend
- verify load and material flow
- inspect motor, bearing, belt, or shaft depending on the machine
- plan technician intervention for `WARNING` and `CRITICAL`

## Email Alert Policy

Official anomaly emails follow the diagnostic logic:

- `WARNING` and `CRITICAL` statuses can trigger emails.
- Emails are sent to enabled technicians only.
- Admins do not receive operational anomaly emails.
- Blocked technicians are excluded.
- Email sending does not block telemetry persistence.

## Why The Rule-Based Logic Is Defensible

- It is transparent.
- It is easy to explain to technicians.
- It is suitable for prototype validation.
- It avoids black-box decisions in a safety-relevant context.
- Thresholds can later be calibrated from real data.

## Limitations

- Thresholds are simulation-oriented.
- Thresholds are not manufacturer datasheet values.
- The logic is not certified industrial safety logic.
- Real deployment needs sensor calibration, historical records, and operator feedback.

## Future Work

- real dataset collection
- threshold calibration
- optional ML after real data exists
- acknowledgement or inspection workflow
- real actuator or control integration only after safety validation
