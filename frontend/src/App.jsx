import { useCallback, useEffect, useMemo, useState } from 'react';
import SensorCard from './components/SensorCard.jsx';
import HistoryChart from './components/HistoryChart.jsx';
import PredictiveInsightPanel from './components/PredictiveInsightPanel.jsx';
import AlertHistoryPanel from './components/AlertHistoryPanel.jsx';
import HardwareTelemetryPanel from './components/HardwareTelemetryPanel.jsx';
import Navbar from './components/Navbar.jsx';
import TelemetrySourceSwitch from './components/TelemetrySourceSwitch.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';
import UserManagementPanel from './components/UserManagementPanel.jsx';
import { getSensorLabel, SENSOR_CONFIGS, SENSOR_KEYS } from './config.js';
import { apiFetch } from './api.js';
import { useAuth } from './context/AuthContext';
import { useLiveReadings } from './hooks/useLiveReadings.js';
import LoginPage from './pages/LoginPage.jsx';

const RECONCILE_INTERVAL_MS = 60_000;
const ALERT_HISTORY_LIMIT = 5;
const SOURCE_MODE_STORAGE_KEY = 'telemetry_source_mode';
const THEME_STORAGE_KEY = 'dashboard_theme';
const HARDWARE_DEVICE_ID = 'Mixer_01';
const SIMULATION_DEVICE_IDS = ['Hopper_01', 'Mixer_01', 'Conveyor_01'];
const SOURCE_MODES = new Set(['simulation', 'hardware']);
const THEMES = new Set(['dark', 'light']);

const formatSensorValue = (value) => {
  if (!Number.isFinite(value)) {
    return 'Not available';
  }
  return Number(value.toFixed(1));
};

const initialSourceMode = () => {
  const stored = localStorage.getItem(SOURCE_MODE_STORAGE_KEY);
  return SOURCE_MODES.has(stored) ? stored : 'simulation';
};

const initialTheme = () => {
  const stored = localStorage.getItem(THEME_STORAGE_KEY);
  return THEMES.has(stored) ? stored : 'dark';
};

const sourceParamForMode = (mode) => {
  if (mode === 'hardware') return 'hardware';
  if (mode === 'simulation') return 'simulation';
  return null;
};

const normalizeReadingSource = (reading) => {
  const raw = reading?.source ?? reading?.payload?.source;
  if (typeof raw !== 'string' || !raw.trim()) return 'simulation';
  const normalized = raw.trim().toLowerCase();
  return normalized === 'simulator' ? 'simulation' : normalized;
};

const readingMatchesMode = (reading, mode) => {
  const source = normalizeReadingSource(reading);
  if (mode === 'hardware') {
    return source === 'hardware' && reading?.device_id === HARDWARE_DEVICE_ID;
  }
  if (mode === 'simulation') {
    return source === 'simulation' || source === 'simulator';
  }
  return true;
};

const isNewerReading = (candidate, current) => {
  if (!current) return true;
  const candidateTime = candidate?.timestamp ? new Date(candidate.timestamp).getTime() : 0;
  const currentTime = current?.timestamp ? new Date(current.timestamp).getTime() : 0;
  if (candidateTime !== currentTime) return candidateTime > currentTime;
  return Number(candidate?.id || 0) >= Number(current?.id || 0);
};

function Dashboard({ theme, onToggleTheme }) {
  const { logout, role, token } = useAuth();
  const [userMgmtOpen, setUserMgmtOpen] = useState(false);
  const [sourceMode, setSourceMode] = useState(initialSourceMode);
  const [sensorData, setSensorData] = useState({});
  const [lastUpdated, setLastUpdated] = useState(null);
  const [latestReadingsByDevice, setLatestReadingsByDevice] = useState({});
  const [predictiveInsightsByDevice, setPredictiveInsightsByDevice] = useState({});
  const [alertHistory, setAlertHistory] = useState([]);
  const [alertHistoryError, setAlertHistoryError] = useState('');
  const [devices, setDevices] = useState([]);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [devicesError, setDevicesError] = useState('');

  const mergeDevices = useCallback((ids) => {
    const cleaned = ids.filter((id) => typeof id === 'string' && id.trim());
    if (cleaned.length === 0) {
      return;
    }
    setDevices((prev) => {
      const merged = new Set(prev);
      cleaned.forEach((id) => merged.add(id));
      return Array.from(merged).sort();
    });
  }, []);

  const applySensorSnapshot = useCallback((sensors, timestamp) => {
    if (!sensors || typeof sensors !== 'object') {
      return;
    }

    const nextValues = {};
    SENSOR_KEYS.forEach((sensorKey) => {
      const rawValue = sensors[sensorKey];
      const value = Number(rawValue);
      nextValues[sensorKey] = {
        value: rawValue === null || rawValue === undefined || !Number.isFinite(value) ? null : value,
        unit: SENSOR_CONFIGS[sensorKey]?.unit ?? '',
      };
    });

    setSensorData((prev) => {
      return { ...prev, ...nextValues };
    });

    const parsed = timestamp ? new Date(timestamp) : new Date();
    setLastUpdated(Number.isNaN(parsed.getTime()) ? new Date() : parsed);
  }, []);

  const handleLiveReadings = useCallback((readings) => {
    const acceptedReadings = readings
      .filter((reading) => reading?.device_id && reading?.sensors && typeof reading.sensors === 'object')
      .filter((reading) => readingMatchesMode(reading, sourceMode));

    if (acceptedReadings.length === 0) {
      return;
    }

    mergeDevices(acceptedReadings.map((reading) => reading.device_id));
    setDevicesError('');
    setLatestReadingsByDevice((prev) => {
      const next = { ...prev };
      acceptedReadings.forEach((reading) => {
        if (isNewerReading(reading, next[reading.device_id])) {
          next[reading.device_id] = reading;
        }
      });
      return next;
    });
    setPredictiveInsightsByDevice((prev) => {
      const next = { ...prev };
      acceptedReadings.forEach((reading) => {
        if (reading.predictive_insight) {
          next[reading.device_id] = reading.predictive_insight;
        }
      });
      return next;
    });

    const activeDevice = sourceMode === 'hardware' ? HARDWARE_DEVICE_ID : selectedDevice || acceptedReadings[0].device_id;
    if (!selectedDevice || (sourceMode === 'hardware' && selectedDevice !== HARDWARE_DEVICE_ID)) {
      setSelectedDevice(activeDevice);
    }

    const latestForActiveDevice = [...acceptedReadings]
      .reverse()
      .find((reading) => reading.device_id === activeDevice);

    if (latestForActiveDevice) {
      applySensorSnapshot(latestForActiveDevice.sensors, latestForActiveDevice.timestamp);
    }
  }, [applySensorSnapshot, mergeDevices, selectedDevice, sourceMode]);

  useLiveReadings({
    token,
    onReadings: handleLiveReadings,
  });

  const selectedDeviceForMode = sourceMode === 'hardware' ? HARDWARE_DEVICE_ID : selectedDevice;

  const handleSourceModeChange = useCallback((nextMode) => {
    if (!SOURCE_MODES.has(nextMode) || nextMode === sourceMode) {
      return;
    }
    setSensorData({});
    setLastUpdated(null);
    setLatestReadingsByDevice({});
    setPredictiveInsightsByDevice({});
    setDevices([]);
    setSelectedDevice(nextMode === 'hardware' ? HARDWARE_DEVICE_ID : SIMULATION_DEVICE_IDS[0]);
    setSourceMode(nextMode);
  }, [sourceMode]);

  const loadAlertHistory = useCallback(async () => {
    try {
      const sourceParam = sourceParamForMode(sourceMode);
      const sourceQuery = sourceParam ? `&source=${encodeURIComponent(sourceParam)}` : '';
      const alerts = await apiFetch(`/sensors/alerts?limit=${ALERT_HISTORY_LIMIT}${sourceQuery}`, token);
      setAlertHistory(Array.isArray(alerts) ? alerts : []);
      setAlertHistoryError('');
    } catch (err) {
      if (err.message === 'unauthorized') {
        logout();
        return;
      }
      setAlertHistoryError('Could not load alert history from the backend.');
    }
  }, [token, logout, sourceMode]);

  useEffect(() => {
    localStorage.setItem(SOURCE_MODE_STORAGE_KEY, sourceMode);
    setSensorData({});
    setLastUpdated(null);
    setLatestReadingsByDevice({});
    setPredictiveInsightsByDevice({});
    setDevices([]);
    setSelectedDevice(sourceMode === 'hardware' ? HARDWARE_DEVICE_ID : SIMULATION_DEVICE_IDS[0]);
  }, [sourceMode]);

  useEffect(() => {
    if (!token) {
      return;
    }

    const loadDevices = async () => {
      try {
        const sourceParam = sourceParamForMode(sourceMode);
        const sourceQuery = sourceParam ? `?source=${encodeURIComponent(sourceParam)}` : '';
        const list = await apiFetch(`/sensors/devices${sourceQuery}`, token);
        const cleaned = Array.isArray(list) ? list.filter((id) => typeof id === 'string' && id.trim()) : [];
        setDevices(cleaned);
        setDevicesError('');
        setSelectedDevice((current) => {
          if (sourceMode === 'hardware') {
            return HARDWARE_DEVICE_ID;
          }
          if (current && SIMULATION_DEVICE_IDS.includes(current)) {
            return current;
          }
          return SIMULATION_DEVICE_IDS[0];
        });
      } catch (err) {
        if (err.message === 'unauthorized') {
          logout();
          return;
        }
        setDevicesError('Could not load machine list yet.');
      }
    };

    loadDevices();
  }, [token, logout, sourceMode]);

  useEffect(() => {
    if (!token) {
      return undefined;
    }

    loadAlertHistory();
    const intervalId = setInterval(loadAlertHistory, RECONCILE_INTERVAL_MS);
    return () => {
      clearInterval(intervalId);
    };
  }, [token, loadAlertHistory]);

  useEffect(() => {
    if (!token) {
      return undefined;
    }

    let cancelled = false;

    const hydrateLatestReadings = async () => {
      try {
        const params = new URLSearchParams();
        if (selectedDeviceForMode) {
          params.set('device_id', selectedDeviceForMode);
        }
        const sourceParam = sourceParamForMode(sourceMode);
        if (sourceParam) {
          params.set('source', sourceParam);
        }
        const query = params.toString() ? `?${params.toString()}` : '';
        const latestReadings = await apiFetch(`/sensors/latest-readings${query}`, token);
        if (cancelled) {
          return;
        }
        const readings = Array.isArray(latestReadings)
          ? latestReadings.filter((reading) => readingMatchesMode(reading, sourceMode))
          : [];

        setLatestReadingsByDevice(() => {
          const next = {};
          readings.forEach((reading) => {
            if (isNewerReading(reading, next[reading.device_id])) {
              next[reading.device_id] = reading;
            }
          });
          return next;
        });
        setPredictiveInsightsByDevice((prev) => {
          const next = { ...prev };
          readings.forEach((reading) => {
            if (reading.predictive_insight) {
              next[reading.device_id] = reading.predictive_insight;
            }
          });
          return next;
        });
        mergeDevices(readings.map((reading) => reading.device_id));

        const activeDevice = selectedDeviceForMode || readings[0]?.device_id;
        const latestForActiveDevice = readings.find((reading) => reading.device_id === activeDevice);
        if (latestForActiveDevice) {
          applySensorSnapshot(latestForActiveDevice.sensors, latestForActiveDevice.timestamp);
        }
      } catch (err) {
        if (err.message === 'unauthorized') {
          logout();
        }
      }
    };

    hydrateLatestReadings();
    const intervalId = setInterval(hydrateLatestReadings, RECONCILE_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [token, selectedDeviceForMode, sourceMode, logout, applySensorSnapshot, mergeDevices]);

  useEffect(() => {
    if (!token || !selectedDeviceForMode) {
      return undefined;
    }

    let cancelled = false;

    const loadPredictiveInsight = async () => {
      try {
        const params = new URLSearchParams({ device_id: selectedDeviceForMode });
        const sourceParam = sourceParamForMode(sourceMode);
        if (sourceParam) {
          params.set('source', sourceParam);
        }
        const response = await apiFetch(`/predict/insights?${params.toString()}`, token);
        if (cancelled) {
          return;
        }
        setPredictiveInsightsByDevice((prev) => ({
          ...prev,
          [selectedDeviceForMode]: response?.insight || null,
        }));
      } catch (err) {
        if (err.message === 'unauthorized') {
          logout();
        }
      }
    };

    loadPredictiveInsight();

    return () => {
      cancelled = true;
    };
  }, [token, selectedDeviceForMode, sourceMode, logout]);

  const selectedMachineReading = selectedDeviceForMode ? latestReadingsByDevice[selectedDeviceForMode] : null;
  const selectedPredictiveInsight = selectedDeviceForMode ? predictiveInsightsByDevice[selectedDeviceForMode] : null;
  const selectedMachineType = selectedMachineReading?.sensor_id || selectedMachineReading?.payload?.machine || '';
  const labelContext = selectedDevice || selectedMachineType;
  const displayDevices = sourceMode === 'hardware' ? [HARDWARE_DEVICE_ID] : SIMULATION_DEVICE_IDS;
  const sourceParam = sourceParamForMode(sourceMode);
  const showHardwarePanel = sourceMode === 'hardware' || Boolean(selectedMachineReading?.hardware || selectedMachineReading?.payload?.hardware);
  const realHardwareWaiting = sourceMode === 'hardware' && !selectedMachineReading;
  const machineEmptyText = sourceMode === 'hardware'
    ? 'Waiting for ESP32 hardware telemetry on cooperative/device/Mixer_01/telemetry'
    : 'Waiting for backend data from Node-RED telemetry.';

  useEffect(() => {
    console.debug('[telemetry-source]', sourceMode, sourceParam);
  }, [sourceMode, sourceParam]);

  const sensorCards = useMemo(
    () =>
      SENSOR_KEYS.map((sensorKey) => ({
        key: sensorKey,
        label: getSensorLabel(sensorKey, labelContext || selectedMachineType),
        unit: SENSOR_CONFIGS[sensorKey].unit,
        value: formatSensorValue(sensorData[sensorKey]?.value),
      })),
    [labelContext, selectedMachineType, sensorData]
  );

  const lastUpdatedLabel = lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Waiting for backend data';

  return (
    <>
      <Navbar onOpenUserMgmt={() => setUserMgmtOpen(true)} themeControl={<ThemeToggle theme={theme} onToggle={onToggleTheme} />} />

      {role === 'admin' && userMgmtOpen && (
        <UserManagementPanel onClose={() => setUserMgmtOpen(false)} />
      )}

      <div className="app-shell">
        <div className="dashboard-wrapper">
          <div className="main-content">
            <section className="dashboard-layout">
              <aside className="machine-section">
                <TelemetrySourceSwitch value={sourceMode} onChange={handleSourceModeChange} />
                <div className="machine-section__header">
                  <div>
                    <p className="section-kicker">Machines</p>
                    <h2 className="machine-section__title">Select a machine</h2>
                  </div>
                  <p className="machine-section__meta">{lastUpdatedLabel}</p>
                </div>

                <div className="machine-grid" role="list">
                  {devicesError && <div className="machine-empty">{devicesError}</div>}
                  {!devicesError && sourceMode === 'hardware' && realHardwareWaiting && (
                    <div className="machine-empty">{machineEmptyText}</div>
                  )}
                  {!devicesError && sourceMode === 'simulation' && devices.length === 0 && (
                    <div className="machine-empty">{machineEmptyText}</div>
                  )}
                  {displayDevices.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="listitem"
	                      className={`machine-card${selectedDeviceForMode === id ? ' machine-card--active' : ''}`}
                      onClick={() => {
                        setSensorData({});
                        setLastUpdated(null);
                        setSelectedDevice(id);
                      }}
                    >
                      <p className="machine-card__name">{id}</p>
                      <p className="machine-card__hint">
                        {latestReadingsByDevice[id]
                          ? `${normalizeReadingSource(latestReadingsByDevice[id])} telemetry`
                          : sourceMode === 'hardware'
                            ? 'Waiting for ESP32 data'
                            : 'Simulation telemetry'}
                      </p>
                    </button>
                  ))}
                </div>
              </aside>

              <main className="dashboard-primary">
                <div className="sensor-section__header">
                  <div>
                    <p className="section-kicker">Overview</p>
	                    <h2 className="sensor-section__title">{selectedDeviceForMode || 'All machines'}</h2>
                  </div>
                  <span className={`source-pill source-pill--${sourceMode}`}>
                    {sourceMode === 'hardware'
                      ? 'ESP32 HARDWARE TELEMETRY ACTIVE'
                      : 'Simulation telemetry active'}
                  </span>
                </div>
                {realHardwareWaiting && (
                  <div className="mode-empty">
                    Waiting for ESP32 hardware telemetry on cooperative/device/Mixer_01/telemetry
                  </div>
                )}
                <div className="grid-panel">
                  {sensorCards.map(({ key, label, value, unit }) => (
                    <SensorCard key={key} label={label} value={value} unit={unit} />
                  ))}
                </div>

                <div className="charts-panel">
                  <h2 className="charts-panel__heading">Historical Charts (last 40 readings)</h2>
                  <div className="charts-grid">
                    {Object.entries(SENSOR_CONFIGS).map(([key, { unit }]) => (
                      <HistoryChart
                        key={key}
                        sensorId={key}
                        label={getSensorLabel(key, labelContext || selectedMachineType)}
                        unit={unit}
	                        deviceId={selectedDeviceForMode || null}
                        source={sourceParam}
                        forceEmpty={
                          sourceMode === 'hardware' &&
                          (selectedMachineReading?.sensors?.[key] === null || selectedMachineReading?.sensors?.[key] === undefined)
                        }
                        emptyMessage={
                          sourceMode === 'hardware' &&
                          (selectedMachineReading?.sensors?.[key] === null || selectedMachineReading?.sensors?.[key] === undefined)
                            ? 'Not available for ESP32 prototype'
                            : 'Waiting for data...'
                        }
                      />
                    ))}
                  </div>
                </div>
              </main>

              <aside className="dashboard-secondary" aria-label="Decision support and recent alerts">
                {showHardwarePanel && (
                  <HardwareTelemetryPanel reading={selectedMachineReading} waiting={realHardwareWaiting} />
                )}
                <PredictiveInsightPanel
	                  deviceId={selectedDeviceForMode}
                  insight={selectedPredictiveInsight}
                  reading={selectedMachineReading}
                />
                <AlertHistoryPanel alerts={alertHistory} error={alertHistoryError} />
              </aside>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}

function App() {
  const [theme, setTheme] = useState(initialTheme);
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return isAuthenticated
    ? <Dashboard theme={theme} onToggleTheme={() => setTheme((current) => (current === 'light' ? 'dark' : 'light'))} />
    : <LoginPage />;
}

export default App;
