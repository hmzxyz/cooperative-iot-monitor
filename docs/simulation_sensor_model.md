# Simulation Sensor Model

## Purpose

The Node-RED simulator generates realistic-enough industrial telemetry for development, validation, dashboard testing, alert testing, and future ML dataset export. It is not a certified physical model of industrial equipment, and the ranges are not manufacturer specifications.

The values are engineering-inspired, simulation-oriented, and chosen to produce plausible operating regimes for a cooperative Industry 4.0 prototype. They are intended to make dashboard state, alert history, predictive insight, and exportable datasets more defensible than arbitrary random numbers.

## Fixed Sensor Schema

All machines publish the same MQTT topic and sensor schema:

```text
cooperative/device/{device_id}/telemetry
```

```text
temperature
vibration
current_amp
weight_kg
level_percent
```

The fixed schema is kept intentionally because it gives the project:

- simpler backend validation
- consistent database schema
- consistent dashboard cards and charts
- easier CSV export and ML feature extraction

The meaning of each sensor is machine-specific, but the field names stay fixed for runtime stability.

## Machine Sensor Interpretation

### Hopper_01

- `temperature`: local feeder motor, ambient, or process temperature near the hopper discharge area
- `vibration`: feeder or vibrator mechanical vibration
- `current_amp`: feeder or vibrator motor current
- `weight_kg`: stored material weight inside the hopper
- `level_percent`: estimated fill level derived from weight divided by hopper capacity

### Mixer_01

- `temperature`: mixer motor or process temperature
- `vibration`: shaft or motor vibration
- `current_amp`: mixer motor current
- `weight_kg`: batch load
- `level_percent`: batch fill or load percentage derived from batch weight divided by mixer capacity

### Conveyor_01

- `temperature`: conveyor motor or bearing temperature
- `vibration`: belt, roller, or motor vibration
- `current_amp`: conveyor drive motor current
- `weight_kg`: carried load on the belt
- `level_percent`: belt occupancy or load percentage derived from carried load divided by conveyor load capacity

## Capacities And Max Values

`level_percent` is always derived from:

```text
level_percent = clamp((weight_kg / capacity_kg) * 100, 0, 100)
```

The simulator uses these capacities:

| Machine | Capacity used | Reasoning |
| --- | ---: | --- |
| Hopper_01 | 500 kg | Represents a small/medium hopper capacity suitable for a prototype production-cell scenario. |
| Mixer_01 | 300 kg | Represents a small batch mixer load capacity. |
| Conveyor_01 | 80 kg | Represents the carried load on a short conveyor belt section, not total plant throughput. |

The simulator hard-limits weight slightly above nominal capacity where needed so overflow or overload scenarios can be generated before `level_percent` is clamped at 100%.

## Normal, Warning, And Critical Ranges

These ranges are engineering-inspired simulation ranges, not manufacturer specifications.

- Normal ranges represent stable operation.
- Warning ranges represent early drift, overload, underload, obstruction, friction, or imbalance symptoms.
- Critical ranges represent severe conditions requiring intervention.

| Machine | Sensor | Normal range | Warning range | Critical range | Interpretation |
| --- | --- | --- | --- | --- | --- |
| Hopper_01 | temperature | 20-38 C | >38 to <55 C | >=55 C | Feeder motor/process heat; high values suggest friction, overload, or restricted discharge. |
| Hopper_01 | vibration | 0.4-1.8 g | >1.8 to <3.2 g | >=3.2 g | Feeder/vibrator mechanical condition; high values suggest looseness, imbalance, or jam formation. |
| Hopper_01 | current_amp | 2.5-7.5 A | >7.5 to <10.5 A | >=10.5 A | Feeder/vibrator motor load; high values suggest obstruction, bridging, or actuator overload. |
| Hopper_01 | weight_kg | 80-430 kg | 40-<80 kg or >430-<475 kg | <=40 kg or >=475 kg | Stored material inventory; low values indicate emptying, high values indicate near-full or overflow risk. |
| Hopper_01 | level_percent | 16-86% | 8-<16% or >86-<95% | <=8% or >=95% | Fill level derived from hopper weight and 500 kg capacity. |
| Mixer_01 | temperature | 25-45 C | >45 to <65 C | >=65 C | Mixer motor/process heat; high values suggest friction, high viscosity, or overload. |
| Mixer_01 | vibration | 0.8-2.6 g | >2.6 to <4.2 g | >=4.2 g | Shaft/motor vibration; high values suggest imbalance, bearing wear, or mechanical stress. |
| Mixer_01 | current_amp | 4.5-9.0 A | >9.0 to <13.0 A | >=13.0 A | Mixer motor load; high values suggest heavy batch, high viscosity, or motor overload. |
| Mixer_01 | weight_kg | 70-220 kg | 40-<70 kg or >220-<270 kg | <=40 kg or >=270 kg | Batch load; low values indicate underloaded operation, high values indicate overfill risk. |
| Mixer_01 | level_percent | 23-73% | 13-<23% or >73-<90% | <=13% or >=90% | Batch fill/load percentage derived from mixer weight and 300 kg capacity. |
| Conveyor_01 | temperature | 24-42 C | >42 to <60 C | >=60 C | Conveyor motor/bearing heat; high values suggest friction, overload, or bearing stress. |
| Conveyor_01 | vibration | 0.3-1.6 g | >1.6 to <3.0 g | >=3.0 g | Belt/motor vibration; high values suggest belt misalignment, roller issues, or bearing wear. |
| Conveyor_01 | current_amp | 2.5-6.5 A | >6.5 to <9.5 A | >=9.5 A | Conveyor motor load; high values suggest belt overload, drag, or jam formation. |
| Conveyor_01 | weight_kg | 5-45 kg | >45 to <65 kg | >=65 kg | Carried load on belt. Low load is normal unless combined with high current and vibration. |
| Conveyor_01 | level_percent | 6-56% | >56 to <81% | >=81% | Belt occupancy/load percentage derived from conveyor load and 80 kg capacity. |

## Anomaly Scoring

The Decision Logic node computes `anomaly_score` from the fixed sensor payload after the Sensor Simulator node generates readings.

The score increases when:

- vibration moves outside the normal range
- current moves outside the normal range
- temperature moves outside the normal range
- level moves outside the normal range
- weight or load moves outside the normal range
- multiple abnormal sensors appear together

Combined symptoms add extra score because industrial faults often appear across sensors. Examples:

- Hopper vibration plus current suggests feeder obstruction, actuator wear, or material bridging.
- Mixer vibration plus current suggests shaft imbalance, high viscosity, or mechanical overload.
- Conveyor load plus current suggests belt overload or material buildup.
- Conveyor low load plus high vibration/current suggests belt drag, dry-run friction, or bearing wear.

The simulator maps score to status as follows:

| Status | Score condition | Meaning |
| --- | --- | --- |
| RUNNING | score = 0 | All simulated values are inside normal ranges. |
| WATCH | score > 0 and < 3.0 | Early drift; technician should monitor. |
| WARNING | score >= 3.0 and < 7.0 | Abnormal condition; technician should inspect. |
| CRITICAL | score >= 7.0 | Severe simulated condition requiring intervention. |

## Why These Thresholds Are Defensible

The thresholds are defensible for a PFE prototype because they are based on common industrial monitoring principles:

- Vibration and current are useful proxies for mechanical stress, motor overload, obstruction, imbalance, bearing wear, and belt drag.
- Temperature is useful for detecting overheating, friction, insufficient cooling, high viscosity, and overload.
- Weight and level are useful for hopper overflow or empty state, mixer overfill or underload, and conveyor carried-load conditions.

The goal is not to claim exact physical calibration. The goal is to produce plausible, repeatable operating regimes that can support frontend validation, backend persistence tests, alert tests, predictive-insight demonstrations, and future dataset export.

## PFE Report Note

These values are calibrated for a simulated Industry 4.0 prototype. In a real deployment, thresholds should be calibrated from machine datasheets, historical measurements, maintenance records, and operator feedback.

Use wording such as:

- engineering-inspired ranges
- simulation-oriented thresholds
- chosen to produce plausible operating regimes
- designed to support repeatable dashboard and alert validation

Do not present these values as real manufacturer datasheet limits unless real datasheets are added to the repository and explicitly cited.

## Future Improvements

- Replace simulated thresholds with real sensor calibration.
- Store machine-specific thresholds in the database instead of hard-coding them in Node-RED.
- Add adaptive thresholds that learn seasonal or production-shift baselines.
- Add ML-based anomaly detection after enough historical data is collected and labeled.
- Export validated historical readings to CSV for model training, with machine type, status, anomaly score, and decision reasons preserved.
