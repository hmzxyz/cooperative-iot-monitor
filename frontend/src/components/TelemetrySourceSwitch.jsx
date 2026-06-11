const MODES = [
  { value: 'simulation', label: 'Simulation' },
  { value: 'hardware', label: 'Real Hardware' },
];

export default function TelemetrySourceSwitch({ value, onChange }) {
  return (
    <div className="telemetry-source" aria-label="Telemetry source mode">
      <div>
        <p className="section-kicker">Source</p>
        <h3 className="telemetry-source__title">
          {value === 'hardware' ? 'Real Hardware Mode' : 'Simulation Mode'}
        </h3>
      </div>
      <div className="telemetry-source__segments" role="group" aria-label="Telemetry source mode">
        {MODES.map((mode) => (
          <button
            key={mode.value}
            type="button"
            className={`telemetry-source__button telemetry-source__button--${mode.value}${value === mode.value ? ' telemetry-source__button--active' : ''}`}
            onClick={() => onChange(mode.value)}
          >
            {mode.label}
          </button>
        ))}
      </div>
    </div>
  );
}
