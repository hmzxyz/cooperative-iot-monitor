# ESP32 Mixer Telemetry

Hardware proof of concept for `Mixer_01`. The ESP32 publishes partial real telemetry to the same Mosquitto broker used by the Docker stack.

The firmware is configured for a stable defense/demo by default:

- publishes one MQTT payload every 10 seconds
- prints one normal `[SENSORS]` line every 10 seconds
- keeps unavailable prototype measurements as JSON `null`
- keeps the vibration sensor disabled until wiring is stable
- keeps the current sensor disabled until it is calibrated

## Arduino Setup

Install these Arduino libraries:

- `DHT sensor library` by Adafruit
- `Adafruit Unified Sensor`
- `ESP32Servo`
- `PubSubClient` by Nick O'Leary

Board selection:

- Board package: `esp32` by Espressif Systems
- Board: `ESP32 Dev Module`
- Serial Monitor: `115200 baud`
- Line ending: `Newline`

## Wi-Fi and MQTT Configuration

The sketch supports an optional private configuration file. If `config_private.h` exists next to the sketch, it is used. Otherwise the placeholder values in the `.ino` file are used.

Create this ignored file for your local laptop/Wi-Fi settings:

```cpp
// hardware/esp32_mixer_telemetry/config_private.h
#define WIFI_SSID "your-wifi-name"
#define WIFI_PASS "your-wifi-password"
#define MQTT_HOST "your-laptop-ip-running-docker-mosquitto"
#define MQTT_PORT 1883
```

Do not commit `config_private.h` or any real Wi-Fi password.

## MQTT Topic

The ESP32 publishes to:

```text
cooperative/device/Mixer_01/telemetry
```

The Dockerized backend stays subscribed to:

```text
cooperative/device/+/telemetry
```

## Payload Fields

The payload remains compatible with the FastAPI backend:

- `device_id`: always `Mixer_01`
- `source`: always `hardware`
- `machine_type`: always `mixer`
- `tick`: increasing publish counter
- `status`, `anomaly_score`, `decision_reason`: local sketch diagnostic fields; the backend recomputes source-aware diagnostics before storage
- `sensors.temperature`: DHT21 temperature number or `null`
- `sensors.vibration`: event-based vibration indicator, not real g-force
- `sensors.current_amp`: current value; `0.000` when the current sensor is disabled or the motor is off
- `sensors.weight_kg`: always `null`
- `sensors.level_percent`: always `null`
- `hardware.humidity`: DHT21 humidity number or `null`
- `hardware.motor_running`: motor/servo command state
- `hardware.servo_angle`: last commanded servo angle
- `hardware.vibration_events_total`: event counter, normally `0` in stable demo mode
- `hardware.vibration_events_window`: event counter for the current publish window, normally `0` in stable demo mode
- `hardware.overcurrent_fault`: `false` unless the calibrated current sensor is enabled and detects a real fault while running

## Demo Feature Flags

In the sketch:

```cpp
const bool USE_VIBRATION_SENSOR = false;
const bool USE_CURRENT_SENSOR = false;
```

Default stable demo behavior:

- `USE_VIBRATION_SENSOR = false`
  - does not read the vibration pin
  - publishes vibration as `0.20`
  - keeps vibration counters at `0`
  - prints no vibration event spam
- `USE_CURRENT_SENSOR = false`
  - publishes `current_amp` as `0.000`
  - keeps `overcurrent_fault` false
  - prevents fake current faults before calibration

When enabling the vibration sensor, the firmware uses `INPUT_PULLUP` on GPIO 23 and a 700 ms debounce. It still does not print every event; counts appear only in the normal `[SENSORS]` line and MQTT payload.

## Wiring

Servo wiring:

- Servo signal -> ESP32 GPIO 18
- Servo red -> external 5V supply
- Servo brown/black -> GND
- ESP32 GND -> same GND as the servo power supply

DHT21:

- Data -> ESP32 GPIO 4
- Power/GND according to the sensor module

Optional sensors:

- Vibration digital output -> ESP32 GPIO 23
- Current sensor analog output -> ESP32 GPIO 32

Important motor warning:

- This firmware controls a servo signal on GPIO 18.
- If using a DC motor, use a motor driver module.
- ESP32 GPIO cannot power a motor directly.
- Do not connect a DC motor directly to an ESP32 GPIO pin.

## Serial Commands

Open Serial Monitor at `115200 baud` with `Newline`.

Examples:

```text
STATUS
TESTSERVO
START
45
135
90
STOP
```

Commands:

- `STATUS`: print Wi-Fi, MQTT, sensor, actuator, fault, and diagnostic state
- `TESTSERVO`: move the servo to 45, wait 700 ms, move to 135, wait 700 ms, then move to 90
- `START`: set `motor_running=true` and write the current servo angle
- `STOP`: set `motor_running=false`, clear fault, force current to `0.000`, and write servo angle 90
- `RESETVIB`: reset vibration counters
- `0` to `180`: write the servo angle directly with `mixerServo.write(angle)`

`TESTSERVO` works even when `motor_running=false`. If Serial Monitor shows the TESTSERVO messages but the servo does not move physically, check 5V servo power, signal GPIO 18, and common GND.

## Hardware-Only Demo Workflow

Start the normal Docker stack:

```bash
docker compose up -d
```

Stop Node-RED so only ESP32 telemetry drives the dashboard:

```bash
docker compose stop nodered
```

Watch hardware MQTT messages:

```bash
docker compose exec mosquitto mosquitto_sub -h localhost -p 1883 -t 'cooperative/device/+/telemetry' -v
```

Open the React dashboard and select `Real Hardware`.

Return to simulation:

```bash
docker compose start nodered
```

## Sensor Limitations

- DHT temperature and humidity may be `null` if the DHT21 is not connected, wired incorrectly, or not responding.
- `weight_kg` and `level_percent` are intentionally `null` because the ESP32 prototype does not include those sensors.
- Vibration is an event-based indicator from a digital vibration sensor, not true g-force.
- The current sensor is disabled by default until calibrated.
- With the current sensor disabled or motor off, `current_amp` is forced to `0.000` and `overcurrent_fault` remains false.
