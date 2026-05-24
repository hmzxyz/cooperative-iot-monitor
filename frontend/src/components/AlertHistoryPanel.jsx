const ALERT_STATUS_LABELS = new Set(['WATCH', 'WARNING', 'CRITICAL']);

function normalizeStatus(value) {
  if (!value || typeof value !== 'string') {
    return 'UNKNOWN';
  }
  const normalized = value.trim().toUpperCase();
  return ALERT_STATUS_LABELS.has(normalized) ? normalized : normalized;
}

function statusClass(value) {
  const normalized = normalizeStatus(value).toLowerCase();
  return ['watch', 'warning', 'critical'].includes(normalized)
    ? `alert-history__status--${normalized}`
    : 'alert-history__status--unknown';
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

function stringifyReason(value) {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (value == null) {
    return '';
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function normalizeReasons(value) {
  if (Array.isArray(value)) {
    return value.map(stringifyReason).filter(Boolean);
  }

  const reason = stringifyReason(value);
  return reason ? [reason] : [];
}

export default function AlertHistoryPanel({ alerts, error }) {
  const items = Array.isArray(alerts) ? alerts : [];

  return (
    <section className="alert-history" aria-label="Alert history">
      <div className="alert-history__header">
        <div>
          <p className="section-kicker">Latest Alerts</p>
          <h3 className="alert-history__title">Latest 5 Alerts</h3>
        </div>
        <span className="alert-history__count">{items.length}</span>
      </div>

      {error ? (
        <p className="alert-history__empty">{error}</p>
      ) : items.length === 0 ? (
        <p className="alert-history__empty">No WATCH, WARNING, or CRITICAL readings found in backend history.</p>
      ) : (
        <div className="alert-history__list">
          {items.map((alert) => {
            const reasons = normalizeReasons(alert.decision_reason);
            const mainReason = reasons[0] || 'No decision reason reported.';
            const extraReasons = reasons.slice(1);

            return (
              <article className="alert-history__item" key={alert.id ?? `${alert.device_id}-${alert.timestamp}`}>
                <div className="alert-history__item-header">
                  <div>
                    <h4>{alert.device_id || '--'}</h4>
                    <p>{alert.machine_name || 'Unknown machine'}</p>
                  </div>
                  <span className={`alert-history__status ${statusClass(alert.status)}`}>
                    {normalizeStatus(alert.status)}
                  </span>
                </div>

                <div className="alert-history__meta">
                  <span>{formatTimestamp(alert.timestamp)}</span>
                  <span>Score {formatScore(alert.anomaly_score)}</span>
                </div>

                <p className="alert-history__reason">{mainReason}</p>
                {extraReasons.length > 0 && (
                  <details className="alert-history__details">
                    <summary>{extraReasons.length} more reason{extraReasons.length === 1 ? '' : 's'}</summary>
                    <ul>
                      {extraReasons.map((reason, index) => (
                        <li key={`${reason}-${index}`}>{reason}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
