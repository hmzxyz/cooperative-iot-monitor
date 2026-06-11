function formatValue(value, unit = '') {
  if (value === null || value === undefined || value === '') {
    return 'Not available';
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `${value.toFixed(unit === 'A' ? 3 : 1)}${unit ? ` ${unit}` : ''}`;
  }
  return String(value);
}

function formatBoolean(value, trueText = 'YES', falseText = 'NO') {
  if (typeof value !== 'boolean') {
    return 'Not available';
  }
  return value ? trueText : falseText;
}

function formatTimestamp(value) {
  if (!value) {
    return 'Not available';
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString();
}

export default function HardwareTelemetryPanel({ reading, waiting, offline = false, lastHardwareReading = null }) {
  const hardware = reading?.hardware || reading?.payload?.hardware || {};
  const sensors = reading?.sensors || {};
  const lastHardwareTimestamp = lastHardwareReading?.timestamp || lastHardwareReading?.payload?.timestamp;

  return (
    <section className={`hardware-telemetry${offline ? ' hardware-telemetry--offline' : ''}`} aria-label="Hardware telemetry">
      <div className="hardware-telemetry__header">
        <div>
          <p className="section-kicker">ESP32 Prototype</p>
          <h3 className="hardware-telemetry__title">{offline ? 'Hardware Offline' : 'Hardware Telemetry'}</h3>
        </div>
        <span className={`hardware-telemetry__badge${offline ? ' hardware-telemetry__badge--offline' : ''}`}>
          {offline ? 'OFFLINE' : reading ? 'ACTIVE' : 'WAITING'}
        </span>
      </div>

      {offline ? (
        <div className="hardware-telemetry__offline">
          <p>No fresh ESP32 telemetry received.</p>
          <p>Last hardware message: {formatTimestamp(lastHardwareTimestamp)}</p>
          <p>Waiting on topic: cooperative/device/Mixer_01/telemetry</p>
        </div>
      ) : waiting && !reading ? (
        <p className="hardware-telemetry__empty">
          Waiting for ESP32 hardware telemetry on cooperative/device/Mixer_01/telemetry
        </p>
      ) : (
        <div className="hardware-telemetry__grid">
          <div>
            <span>Source</span>
            <strong>{reading?.source || reading?.payload?.source || 'hardware'}</strong>
          </div>
          <div>
            <span>Device</span>
            <strong>{reading?.device_id || 'Mixer_01'}</strong>
          </div>
          <div>
            <span>Humidity</span>
            <strong>{formatValue(hardware.humidity, '%')}</strong>
          </div>
          <div>
            <span>Motor state</span>
            <strong>{formatBoolean(hardware.motor_running, 'ON', 'OFF')}</strong>
          </div>
          <div>
            <span>Servo angle</span>
            <strong>{formatValue(hardware.servo_angle)}</strong>
          </div>
          <div>
            <span>Vibration events total</span>
            <strong>{formatValue(hardware.vibration_events_total)}</strong>
          </div>
          <div>
            <span>Vibration events window</span>
            <strong>{formatValue(hardware.vibration_events_window)}</strong>
          </div>
          <div>
            <span>Overcurrent fault</span>
            <strong>{formatBoolean(hardware.overcurrent_fault)}</strong>
          </div>
          <div>
            <span>Current</span>
            <strong>{formatValue(sensors.current_amp, 'A')}</strong>
          </div>
          <div>
            <span>Last update / tick</span>
            <strong>{formatTimestamp(reading?.timestamp)} / {reading?.tick ?? 'Not available'}</strong>
          </div>
        </div>
      )}
    </section>
  );
}
