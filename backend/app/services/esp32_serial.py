import os
import re

import serial

DEFAULT_PORT = os.getenv("ESP32_SERIAL_PORT", "COM3")
DEFAULT_BAUDRATE = int(os.getenv("ESP32_SERIAL_BAUDRATE", "115200"))

TEMP_PATTERNS = (
    re.compile(r"Temp(?:erature)?\s*:\s*([-+]?\d+(?:\.\d+)?)", re.IGNORECASE),
    re.compile(r"Temperature\s*[:=]\s*([-+]?\d+(?:\.\d+)?)", re.IGNORECASE),
)
HUMIDITY_PATTERNS = (
    re.compile(r"Humidity\s*:\s*([-+]?\d+(?:\.\d+)?)", re.IGNORECASE),
    re.compile(r"Hum(?:idity)?\s*[:=]\s*([-+]?\d+(?:\.\d+)?)", re.IGNORECASE),
)


def _match_number(patterns, line):
    for pattern in patterns:
        match = pattern.search(line)
        if match:
            return float(match.group(1))
    return None


def get_live_sensor_reading(port: str | None = None, baudrate: int | None = None):
    serial_port = port or DEFAULT_PORT
    serial_baudrate = baudrate or DEFAULT_BAUDRATE

    try:
        with serial.Serial(
            serial_port,
            serial_baudrate,
            timeout=1,
        ) as ser:

            captured_lines: list[str] = []
            temperature = None
            humidity = None

            for _ in range(8):
                raw_line = ser.readline().decode(errors="ignore").strip()
                if not raw_line:
                    continue

                captured_lines.append(raw_line)
                temperature = temperature if temperature is not None else _match_number(TEMP_PATTERNS, raw_line)
                humidity = humidity if humidity is not None else _match_number(HUMIDITY_PATTERNS, raw_line)

                if temperature is not None and humidity is not None:
                    break

        raw_line = " | ".join(captured_lines)
        print("ESP32:", raw_line)

        if temperature is None or humidity is None:
            return {
                "temperature": temperature,
                "humidity": humidity,
                "port": serial_port,
                "baudrate": serial_baudrate,
                "raw_line": raw_line,
            }

        return {
            "temperature": float(temperature),
            "humidity": float(humidity),
            "port": serial_port,
            "baudrate": serial_baudrate,
            "raw_line": raw_line,
        }

    except Exception as e:
        print(e)
        return None