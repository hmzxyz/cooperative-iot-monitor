import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../api.js';
import { useAuth } from '../context/AuthContext';

const POLL_INTERVAL_MS = 10_000;

export function useSensorHistory(sensorId, token, deviceId, limit = 40, source = null) {
  const { logout } = useAuth();
  const [readings, setReadings] = useState([]);
  const [error, setError] = useState(null);

  const poll = useCallback(async () => {
    try {
      const deviceQuery = deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : '';
      const sourceQuery = source ? `&source=${encodeURIComponent(source)}` : '';
      const data = await apiFetch(`/sensors/?sensor_id=${sensorId}&limit=${limit}${deviceQuery}${sourceQuery}`, token);
      // API returns newest-first; chart needs oldest-first
      setReadings(
        (Array.isArray(data) ? data : [])
          .reverse()
          .map((r) => ({
            time: new Date(r.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            value: Number(r.payload.value),
          }))
          .filter((r) => Number.isFinite(r.value))
      );
      setError(null);
    } catch (err) {
      if (err.message === 'unauthorized') logout();
      setError(err.message);
    }
  }, [sensorId, token, deviceId, limit, source, logout]);

  useEffect(() => {
    poll();
    const id = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [poll]);

  return { readings, error };
}
