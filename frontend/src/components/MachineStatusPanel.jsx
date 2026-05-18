const STATUS_LABELS = new Set(['RUNNING', 'WATCH', 'WARNING', 'CRITICAL']);

function formatStatus(value) {
  if (!value || typeof value !== 'string') {
    return 'Waiting for status';
  }
  const normalized = value.trim().toUpperCase();
  return STATUS_LABELS.has(normalized) ? normalized : normalized;
}

function statusClass(value) {
  const normalized = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (STATUS_LABELS.has(normalized)) {
    return `machine-status__badge--${normalized.toLowerCase()}`;
  }
  return 'machine-status__badge--unknown';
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

function normalizeReasons(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((reason) => {
      if (typeof reason === 'string') {
        return reason.trim();
      }
      if (reason == null) {
        return '';
      }
      return JSON.stringify(reason);
    })
    .filter(Boolean);
}

export default function MachineStatusPanel({ deviceId, reading }) {
  const reasons = normalizeReasons(reading?.decision_reason);
  const machineName = reading?.sensor_id || reading?.payload?.machine || '--';

  return (
    <section className="machine-status" aria-label="Machine status and anomaly details">
      <div className="machine-status__header">
        <div>
          <p className="section-kicker">Machine State</p>
          <h3 className="machine-status__title">{deviceId || 'No machine selected'}</h3>
        </div>
        <span className={`machine-status__badge ${statusClass(reading?.status)}`}>
          {formatStatus(reading?.status)}
        </span>
      </div>

      <div className="machine-status__metrics">
        <div>
          <span>Device ID</span>
          <strong>{deviceId || '--'}</strong>
        </div>
        <div>
          <span>Machine</span>
          <strong>{machineName}</strong>
        </div>
        <div>
          <span>Anomaly Score</span>
          <strong>{formatScore(reading?.anomaly_score)}</strong>
        </div>
        <div>
          <span>Tick</span>
          <strong>{reading?.tick ?? '--'}</strong>
        </div>
        <div className="machine-status__metric-wide">
          <span>Timestamp</span>
          <strong>{formatTimestamp(reading?.timestamp)}</strong>
        </div>
      </div>

      <div className="machine-status__reasons">
        <h4>Decision Reasons</h4>
        {reasons.length > 0 ? (
          <ul>
            {reasons.map((reason, index) => (
              <li key={`${reason}-${index}`}>{reason}</li>
            ))}
          </ul>
        ) : (
          <p>No anomaly reason reported.</p>
        )}
      </div>
    </section>
  );
}
