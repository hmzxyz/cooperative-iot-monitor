function normalizeList(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim()) : [];
}

function severityClass(value) {
  if (!value) {
    return 'predictive-insight__severity--waiting';
  }
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : 'normal';
  if (['normal', 'watch', 'warning', 'critical'].includes(normalized)) {
    return `predictive-insight__severity--${normalized}`;
  }
  return 'predictive-insight__severity--waiting';
}

export default function PredictiveInsightPanel({ insight }) {
  const likelyCauses = normalizeList(insight?.likely_causes);
  const recommendedActions = normalizeList(insight?.recommended_actions);
  const confidence = Number(insight?.confidence);

  return (
    <section className="predictive-insight" aria-label="Predictive maintenance insight">
      <div className="predictive-insight__header">
        <div>
          <p className="section-kicker">Predictive Maintenance Insight</p>
          <h3 className="predictive-insight__title">
            {insight?.affected_machine || 'Waiting for backend insight'}
          </h3>
        </div>
        <span className={`predictive-insight__severity ${severityClass(insight?.severity)}`}>
          {insight?.severity || 'waiting'}
        </span>
      </div>

      {insight ? (
        <>
          <p className="predictive-insight__summary">{insight.issue_summary}</p>

          <div className="predictive-insight__confidence">
            <span>Confidence</span>
            <strong>{Number.isFinite(confidence) ? `${confidence}%` : '--'}</strong>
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
              <h4>Recommended Actions</h4>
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
        <p className="predictive-insight__empty">No predictive insight reported by the backend yet.</p>
      )}
    </section>
  );
}
