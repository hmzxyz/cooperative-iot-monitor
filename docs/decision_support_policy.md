# Decision Support Policy

## Operational Baseline

The Diagnostic Panel is the operational baseline. It displays the rule-based diagnostic status, anomaly score, decision reasons, likely causes, and recommended checks.

Official operational priority remains:

```text
Diagnostic status remains the operational priority.
```

## Archived ML Experiment

ML was evaluated as a prototype experiment, but it is not part of the final runtime dashboard. The prototype dataset uses simulated telemetry and weak labels, and the future-state experiment was not reliable enough for operational use.

The final dashboard uses the rule-based Diagnostic Panel as the active decision-support section. If ML is revisited later, it should be introduced only after real data collection and calibration.

## Email Alert Policy

Official WARNING and CRITICAL anomaly emails come from the rule-based diagnostic logic, not from ML predictions.

Operational anomaly email recipients are enabled technician accounts only. Blocked technicians are excluded. Admin accounts do not receive operational anomaly emails unless explicitly configured in a future policy.

Technician credential emails remain separate from anomaly emails. Admin-created technician accounts still receive the intended credential email flow.

Email logging is limited to recipient count, `device_id`, status, and safe delivery errors. SMTP secrets and passwords must not be logged.

## Confidence Policy

If ML is revisited later, its confidence should be treated as model probability from the classifier, not certainty and not proof of a real factory failure.

If ML is revisited later, agreement with diagnostic status can support review confidence. Disagreement should still be reviewed against current sensor values, diagnostic decision reasons, and technician judgment.

## Notification Policy

There are no sound alerts in the final dashboard.

The archived ML experiment does not send emails, browser notifications, or official alerts. Official alerts remain tied to rule-based WARNING and CRITICAL diagnostic status.

## Control Policy

This prototype does not provide machine stop, shutdown, or actuator commands. It is a monitoring and decision-support system, not a certified machine-control system.

Machine control would require real actuator integration, safety validation, authorization rules, audit trails, and industrial operating procedures.

## Future Work

- Train and validate with real factory telemetry.
- Add maintenance outcome labels.
- Revisit ML only after collecting real sequential failure data.
- Calibrate model confidence and operational thresholds.
- Add acknowledgement or mark-for-inspection workflows with a proper database-backed audit trail.
- Add online/session tracking only if the backend explicitly supports it.
