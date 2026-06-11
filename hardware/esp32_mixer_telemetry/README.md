# ESP32 Mixer Telemetry

Hardware proof of concept for `Mixer_01`. This firmware is based on the physically working standalone Arduino sketch for the current prototype wiring, then adds Wi-Fi and MQTT publishing for the Cooperative IoT Monitor dashboard.

The firmware behavior is intentionally simple:

- the servo continuously sweeps from `0` to `180`, then returns to `0`
- DHT21 is read every 2 seconds
- ACS712 current is read every 1 second
- MQTT telemetry is published every 10 seconds
- MQTT is serviced during the sweep so the dashboard receives fresh hardware rows
- `weight_kg` and `level_percent` are intentionally sent as JSON `null`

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

## Working Prototype Pins

Do not change these pins unless the physical wiring is changed and tested again.

```cpp
const int SERVO_PIN     = 13;
const int VIBRATION_PIN = 5;
const int DHT_PIN       = 27;
const int ACS712_PIN    = 26;
```

Wiring summary:

- Servo signal -> ESP32 GPIO 13
- Vibration digital output -> ESP32 GPIO 5
- DHT21 data -> ESP32 GPIO 27
- ACS712 analog output -> ESP32 GPIO 26
- Servo power -> suitable 5V supply
- ESP32 GND and external servo/sensor power GND must be common

Important motor warning:

- This sketch drives a servo control signal.
- If using a DC motor, use a motor driver module.
- ESP32 GPIO pins cannot power a motor directly.

## Wi-Fi and MQTT Configuration

The sketch supports an optional private configuration file. If `config_private.h` exists next to the sketch, it is used. Otherwise the fallback values in the `.ino` file are used.

Create this ignored file for your local laptop/Wi-Fi settings:

```cpp
// hardware/esp32_mixer_telemetry/config_private.h
#define WIFI_SSID "your-wifi-name"
#define WIFI_PASS "your-wifi-password"
#define MQTT_HOST "your-laptop-ip-running-docker-mosquitto"
#define MQTT_PORT 1883
```

Do not commit `config_private.h` or real private credentials.

Current fallback values in the sketch are:

```cpp
#define WIFI_SSID "esp32"
#define WIFI_PASS "esp32esp32esp32esp32"
#define MQTT_HOST "10.132.22.254"
#define MQTT_PORT 1883
```

## MQTT Topic

The ESP32 publishes to:

```text
cooperative/device/Mixer_01/telemetry
```

The Dockerized backend subscribes to:

```text
cooperative/device/+/telemetry
```

## Payload Fields

The payload matches the FastAPI backend contract:

- `device_id`: always `Mixer_01`
- `source`: always `hardware`
- `machine_type`: always `mixer`
- `tick`: increasing MQTT publish counter
- `status`: local sketch status string
- `anomaly_score`: local sketch score
- `sensors.temperature`: DHT21 temperature number or `null`
- `sensors.vibration`: event-based indicator from vibration events
- `sensors.current_amp`: absolute ACS712 current value for dashboard display
- `sensors.weight_kg`: always `null`
- `sensors.level_percent`: always `null`
- `hardware.humidity`: DHT21 humidity number or `null`
- `hardware.motor_running`: always `true` because the servo sweep is active by default
- `hardware.servo_angle`: current sweep angle
- `hardware.vibration_events_total`: total vibration event count
- `hardware.vibration_events_window`: events since the previous MQTT publish
- `hardware.overcurrent_fault`: currently always `false`
- `decision_reason`: hardware telemetry note

Example payload shape:

```json
{
  "device_id": "Mixer_01",
  "source": "hardware",
  "machine_type": "mixer",
  "tick": 1,
  "status": "RUNNING",
  "anomaly_score": 0.0,
  "sensors": {
    "temperature": 25.0,
    "vibration": 0.2,
    "current_amp": 0.0,
    "weight_kg": null,
    "level_percent": null
  },
  "hardware": {
    "humidity": 60.0,
    "motor_running": true,
    "servo_angle": 90,
    "vibration_events_total": 0,
    "vibration_events_window": 0,
    "overcurrent_fault": false
  },
  "decision_reason": [
    "Hardware telemetry from ESP32 mixer prototype"
  ]
}
```

## Vibration Indicator

The dashboard vibration value is not true g-force. It is derived from event counts:

- `0` events -> `0.2`
- `1` event -> `1.0`
- `2` events -> `1.8`
- `3+` events -> `2.5`

After each MQTT publish, only `vibration_events_window` is reset. `vibration_events_total` keeps increasing.

## Serial Output and Commands

Open Serial Monitor at `115200 baud`.

The firmware prints:

- Wi-Fi connection result
- MQTT connection result
- DHT temperature and humidity every 2 seconds
- ACS712 current every 1 second
- MQTT payload and publish result every 10 seconds

Supported command:

```text
STATUS
```

`STATUS` prints Wi-Fi state, MQTT state, latest servo angle, DHT values, current, vibration counters, and vibration indicator.

The servo sweep is continuous by default. There is no START/STOP mode in this firmware because preserving the physically working sweep behavior is the priority.

## Hardware-Only Demo Workflow

Start the normal Docker stack:

```bash
docker compose up -d
```

Optional hardware-only mode:

```bash
docker compose stop nodered
```

Watch hardware MQTT messages:

```bash
docker compose exec mosquitto mosquitto_sub -h localhost -p 1883 -t 'cooperative/device/+/telemetry' -v
```

Open the React dashboard and select `Real Hardware`.

Expected dashboard behavior:

- source is `hardware`
- device is `Mixer_01`
- `hardware.motor_running` is `true`
- `hardware.servo_angle` changes as the servo sweeps
- DHT values appear if the sensor responds
- `weight_kg` and `level_percent` show `Not available`

Return to simulation:

```bash
docker compose start nodered
```

## Sensor Limitations

- DHT temperature and humidity may be `null` if the DHT21 is not connected, wired incorrectly, or not responding.
- `weight_kg` and `level_percent` are intentionally `null` because the ESP32 prototype does not include those sensors.
- Vibration is event-based, not real g-force.
- ACS712 current depends on wiring and calibration. The firmware publishes the absolute current value for dashboard readability.
- Overcurrent shutdown is not implemented in this sketch; `overcurrent_fault` is published as `false`.
