# Archived ML Experiment

This document is kept as an archive of the ML experiment work that was evaluated and later removed from the runtime.

The final application does not use ML in the operational dashboard or API surface. The runtime uses rule-based diagnostic logic, alert history, technician management, and diagnostic maintenance guidance.

## What Was Evaluated

Two prototype ML ideas were evaluated during development:

1. A current-state Random Forest classifier that compared learned telemetry patterns with the rule-based diagnostic status.
2. A future-state classifier that attempted short-horizon prediction from shifted labels.

The current-state classifier showed strong agreement metrics on simulated telemetry. The future-state classifier was weak and was not suitable for operational presentation. ML was therefore removed from the final runtime to keep the system clear and defensible.

## Why It Was Removed

- The prototype uses simulated telemetry and weak diagnostic labels.
- The future-state model was not reliable enough for dashboard presentation.
- The current-state model did not add enough operational value to justify visible runtime integration.
- The final product is better served by a transparent rule-based diagnostic system.

## Repository Status

The runtime no longer includes the ML router, dashboard panel, or ML API surface.

This archive is retained only as background for the development history and should not be treated as part of the final implemented system.
