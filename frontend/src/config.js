export const SENSOR_CONFIGS = {
  temperature: { label: 'Temperature', unit: 'C' },
  vibration: { label: 'Vibration', unit: 'g' },
  current_amp: { label: 'Current', unit: 'A' },
  weight_kg: { label: 'Weight', unit: 'kg' },
  level_percent: { label: 'Level', unit: '%' },
};

export const SENSOR_KEYS = Object.keys(SENSOR_CONFIGS);

const MACHINE_SENSOR_LABELS = {
  Hopper_01: {
    temperature: 'Feeder Area Temperature',
    vibration: 'Feeder/Vibrator Vibration',
    current_amp: 'Feeder Motor Current',
    weight_kg: 'Stored Material Weight',
    level_percent: 'Hopper Fill Level',
  },
  Hopper: {
    temperature: 'Feeder Area Temperature',
    vibration: 'Feeder/Vibrator Vibration',
    current_amp: 'Feeder Motor Current',
    weight_kg: 'Stored Material Weight',
    level_percent: 'Hopper Fill Level',
  },
  Mixer_01: {
    temperature: 'Mixer Temperature',
    vibration: 'Shaft/Motor Vibration',
    current_amp: 'Mixer Motor Current',
    weight_kg: 'Batch Load',
    level_percent: 'Batch Fill Level',
  },
  Mixer: {
    temperature: 'Mixer Temperature',
    vibration: 'Shaft/Motor Vibration',
    current_amp: 'Mixer Motor Current',
    weight_kg: 'Batch Load',
    level_percent: 'Batch Fill Level',
  },
  Conveyor_01: {
    temperature: 'Motor/Bearing Temperature',
    vibration: 'Belt/Motor Vibration',
    current_amp: 'Conveyor Motor Current',
    weight_kg: 'Carried Load',
    level_percent: 'Belt Occupancy',
  },
  Conveyor: {
    temperature: 'Motor/Bearing Temperature',
    vibration: 'Belt/Motor Vibration',
    current_amp: 'Conveyor Motor Current',
    weight_kg: 'Carried Load',
    level_percent: 'Belt Occupancy',
  },
};

export function getSensorLabel(sensorKey, machineOrDevice) {
  return MACHINE_SENSOR_LABELS[machineOrDevice]?.[sensorKey] ?? SENSOR_CONFIGS[sensorKey]?.label ?? sensorKey;
}
