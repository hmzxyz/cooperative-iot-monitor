function normalizeList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim()).map(cleanDiagnosticText) : [];
}

function cleanDiagnosticText(value) {
  if (typeof value !== 'string') return '';
  return value
    .replaceAll('predictive maintenance', 'diagnostic maintenance')
    .replaceAll('Predictive maintenance', 'Diagnostic maintenance')
    .replace('may become risky because', 'has diagnostic attention because')
    .replace('may become risky based on', 'requires review based on')
    .trim();
}

function normalizeReasons(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((reason) => {
      if (typeof reason === 'string') return reason.trim();
      if (reason == null) return '';
      return JSON.stringify(reason);
    })
    .filter(Boolean);
}

function severityClass(value) {
  if (!value) {
    return 'predictive-insight__severity--waiting';
  }
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : 'normal';
  if (normalized === 'running') {
    return 'predictive-insight__severity--normal';
  }
  if (['normal', 'watch', 'warning', 'critical'].includes(normalized)) {
    return `predictive-insight__severity--${normalized}`;
  }
  return 'predictive-insight__severity--waiting';
}

function formatStatus(value) {
  if (!value || typeof value !== 'string') return 'waiting';
  return value.trim().toUpperCase();
}

function formatScore(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toFixed(2) : '--';
}

function formatTimestamp(value) {
  if (!value) {
    return '--';
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString();
}

export default function PredictiveInsightPanel({ deviceId, insight, reading }) {
  const likelyCauses = normalizeList(insight?.likely_causes);
  const recommendedActions = normalizeList(insight?.recommended_actions);
  const reasons = normalizeReasons(reading?.decision_reason);
  const status = reading?.status || insight?.severity;
  const machineLabel = deviceId || insight?.affected_machine || 'Waiting for backend insight';

  return (
    <section className="predictive-insight" aria-label="Diagnostic Panel">
      <div className="predictive-insight__header">
        <div>
          <p className="section-kicker">Diagnostic Panel</p>
          <h3 className="predictive-insight__title">
            {machineLabel}
          </h3>
        </div>
        <span className={`predictive-insight__severity ${severityClass(status)}`}>
          {formatStatus(status)}
        </span>
      </div>

      {insight || reading ? (
        <>
          {insight?.issue_summary && (
            <p className="predictive-insight__summary">{cleanDiagnosticText(insight.issue_summary)}</p>
          )}

          <div className="predictive-insight__metrics">
            <div>
              <span>Current Diagnostic Status</span>
              <strong>{formatStatus(reading?.status)}</strong>
            </div>
            <div>
              <span>Anomaly Score</span>
              <strong>{formatScore(reading?.anomaly_score)}</strong>
            </div>
            <div>
              <span>Tick</span>
              <strong>{reading?.tick ?? '--'}</strong>
            </div>
            <div>
              <span>Timestamp</span>
              <strong>{formatTimestamp(reading?.timestamp)}</strong>
            </div>
          </div>

          <div className="predictive-insight__reasons">
            <h4>Rule-Based Decision Reasons</h4>
            {reasons.length > 0 ? (
              <ul>
                {reasons.slice(0, 3).map((reason, index) => (
                  <li key={`${reason}-${index}`}>{reason}</li>
                ))}
              </ul>
            ) : (
              <p>No decision reason reported.</p>
            )}
          </div>

          <div className="predictive-insight__columns">
            <div>
              <h4>Likely Causes</h4>
              {likelyCauses.length > 0 ? (
                <ul>
                  {likelyCauses.map((cause, index) => (
                    <li key={`${cause}-${index}`}>{cause}</li>
                  ))}
                </ul>
              ) : (
                <p>No likely cause reported.</p>
              )}
            </div>

            <div>
              <h4>Recommended Checks</h4>
              {recommendedActions.length > 0 ? (
                <ul>
                  {recommendedActions.map((action, index) => (
                    <li key={`${action}-${index}`}>{action}</li>
                  ))}
                </ul>
              ) : (
                <p>No recommended action reported.</p>
              )}
            </div>
          </div>
        </>
      ) : (
        <p className="predictive-insight__empty">No diagnostic panel data reported by the backend yet.</p>
      )}
    </section>
  );
}
