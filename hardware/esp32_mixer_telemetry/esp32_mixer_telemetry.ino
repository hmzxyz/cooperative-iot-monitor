#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <ESP32Servo.h>
#include <math.h>
#include <string.h>

#if __has_include("config_private.h")
#include "config_private.h"
#endif

// Put local secrets in config_private.h next to this sketch:
// #define WIFI_SSID "your-wifi-name"
// #define WIFI_PASS "your-wifi-password"
// #define MQTT_HOST "your-laptop-ip-running-docker-mosquitto"
// config_private.h is ignored by git.
#ifndef WIFI_SSID
#define WIFI_SSID "YOUR_WIFI_SSID"
#endif

#ifndef WIFI_PASS
#define WIFI_PASS "YOUR_WIFI_PASSWORD"
#endif

#ifndef MQTT_HOST
#define MQTT_HOST "192.168.1.10"
#endif

#ifndef MQTT_PORT
#define MQTT_PORT 1883
#endif

const char* DEVICE_ID = "Mixer_01";
const char* MQTT_TOPIC = "cooperative/device/Mixer_01/telemetry";

#define DHTPIN 4
#define DHTTYPE DHT21
#define VIBRATION_PIN 23
#define CURRENT_PIN 32
#define SERVO_PIN 18

#define CURRENT_SAMPLES 30
#define ZERO_MV 1650.0f
#define SENSITIVITY_MV_PER_AMP 185.0f
#define OVERCURRENT_AMPS 3.5f

const bool USE_VIBRATION_SENSOR = false;
const bool USE_CURRENT_SENSOR = false;

const unsigned long SENSOR_MS = 10000;
const unsigned long PUBLISH_MS = 10000;
const unsigned long VIBRATION_DEBOUNCE_MS = 700;

WiFiClient espClient;
PubSubClient mqtt(espClient);
DHT dht(DHTPIN, DHTTYPE);
Servo mixerServo;

float temperature = NAN;
float humidity = NAN;
float currentAmps = 0.0f;
bool motorRunning = false;
bool overcurrentFault = false;
int servoAngle = 90;
bool lastVibrationState = HIGH;
int vibrationEventsWindow = 0;
int vibrationEventsTotal = 0;
unsigned long tickCounter = 0;
unsigned long lastSensorRead = 0;
unsigned long lastPublish = 0;
unsigned long lastVibrationEventMs = 0;

float readCurrentAmpsRaw() {
  long sum = 0;
  for (int i = 0; i < CURRENT_SAMPLES; i++) {
    sum += analogRead(CURRENT_PIN);
    delayMicroseconds(300);
  }

  float adc = (float)sum / CURRENT_SAMPLES;
  float mv = (adc / 4095.0f) * 3300.0f;
  float amps = fabsf((mv - ZERO_MV) / SENSITIVITY_MV_PER_AMP);
  return amps < 0.05f ? 0.0f : amps;
}

float readCurrentAmps() {
  if (!USE_CURRENT_SENSOR || !motorRunning) {
    return 0.0f;
  }
  return readCurrentAmpsRaw();
}

void checkVibration() {
  if (!USE_VIBRATION_SENSOR) {
    vibrationEventsWindow = 0;
    vibrationEventsTotal = 0;
    return;
  }

  bool state = digitalRead(VIBRATION_PIN);
  unsigned long now = millis();
  if (lastVibrationState == HIGH && state == LOW && now - lastVibrationEventMs >= VIBRATION_DEBOUNCE_MS) {
    vibrationEventsWindow++;
    vibrationEventsTotal++;
    lastVibrationEventMs = now;
  }
  lastVibrationState = state;
}

float vibrationIndicator() {
  if (!USE_VIBRATION_SENSOR) return 0.2f;
  if (vibrationEventsWindow == 0) return 0.2f;
  if (vibrationEventsWindow == 1) return 1.0f;
  if (vibrationEventsWindow == 2) return 1.8f;
  return 2.5f;
}

float anomalyScore(float vibration) {
  float score = 0.0f;
  if (!isnan(temperature) && temperature > 35.0f) score += 2.0f;
  if (vibration > 1.5f) score += 2.0f;
  if (motorRunning && currentAmps > 1.5f) score += 2.0f;
  if (overcurrentFault) score += 4.0f;
  return score;
}

String statusFromScore(float score) {
  if (overcurrentFault || score >= 6.0f) return "CRITICAL";
  if (score >= 3.0f) return "WARNING";
  if (score > 0.0f) return "WATCH";
  return "RUNNING";
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.println();
  Serial.print("[WIFI] Connecting to ");
  Serial.println(WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < 15000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WIFI] Connected IP=");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("[WIFI] Connection failed; telemetry will retry.");
  }
}

void connectMqtt() {
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) return;

  Serial.print("[MQTT] Connecting to ");
  Serial.print(MQTT_HOST);
  Serial.print(":");
  Serial.println(MQTT_PORT);

  String clientId = String("esp32-") + DEVICE_ID;
  if (mqtt.connect(clientId.c_str())) {
    Serial.println("[MQTT] Connected.");
  } else {
    Serial.print("[MQTT] Failed rc=");
    Serial.println(mqtt.state());
  }
}

bool isAngleCommand(const String& cmd) {
  if (cmd.length() == 0 || cmd.length() > 3) return false;
  for (size_t i = 0; i < cmd.length(); i++) {
    if (!isDigit(cmd[i])) return false;
  }
  int angle = cmd.toInt();
  return angle >= 0 && angle <= 180;
}

void printStatus();

void testServo() {
  Serial.println("[TESTSERVO] Moving to 45");
  mixerServo.write(45);
  delay(700);
  Serial.println("[TESTSERVO] Moving to 135");
  mixerServo.write(135);
  delay(700);
  Serial.println("[TESTSERVO] Moving to 90");
  mixerServo.write(90);
  delay(700);
  servoAngle = 90;
  Serial.println("[TESTSERVO] Complete. If the servo does not move physically, check 5V, signal GPIO18, and common GND.");
}

void handleSerial() {
  if (!Serial.available()) return;

  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.length() == 0) return;

  Serial.print("[COMMAND] ");
  Serial.println(cmd);

  if (cmd.equalsIgnoreCase("START")) {
    motorRunning = true;
    if (!USE_CURRENT_SENSOR) {
      overcurrentFault = false;
      currentAmps = 0.0f;
    }
    mixerServo.write(servoAngle);
    Serial.print("[MOTOR] ON servo_angle=");
    Serial.println(servoAngle);
  } else if (cmd.equalsIgnoreCase("STOP")) {
    motorRunning = false;
    overcurrentFault = false;
    currentAmps = 0.0f;
    servoAngle = 90;
    mixerServo.write(90);
    Serial.println("[MOTOR] OFF fault_cleared=true current_amp=0.000");
  } else if (cmd.equalsIgnoreCase("STATUS")) {
    printStatus();
  } else if (cmd.equalsIgnoreCase("TESTSERVO")) {
    testServo();
  } else if (cmd.equalsIgnoreCase("RESETVIB")) {
    vibrationEventsWindow = 0;
    vibrationEventsTotal = 0;
    Serial.println("[VIBRATION] Counters reset.");
  } else if (isAngleCommand(cmd)) {
    servoAngle = cmd.toInt();
    mixerServo.write(servoAngle);
    Serial.print("[SERVO] Angle set to ");
    Serial.println(servoAngle);
  } else {
    Serial.println("[ERROR] Use START, STOP, STATUS, TESTSERVO, RESETVIB, or a servo angle from 0 to 180.");
  }
}

void printStatus() {
  float vib = vibrationIndicator();
  float score = anomalyScore(vib);

  Serial.println();
  Serial.println("========== ESP32 MIXER STATUS ==========");
  Serial.print("WiFi: ");
  Serial.println(WiFi.status() == WL_CONNECTED ? "CONNECTED" : "NOT CONNECTED");
  Serial.print("MQTT: ");
  Serial.println(mqtt.connected() ? "CONNECTED" : "NOT CONNECTED");
  Serial.print("Device: ");
  Serial.println(DEVICE_ID);
  Serial.print("Temperature: ");
  if (isnan(temperature)) Serial.println("Not available");
  else {
    Serial.print(temperature, 1);
    Serial.println(" C");
  }
  Serial.print("Humidity: ");
  if (isnan(humidity)) Serial.println("Not available");
  else {
    Serial.print(humidity, 1);
    Serial.println(" %");
  }
  Serial.print("Motor: ");
  Serial.println(motorRunning ? "ON" : "OFF");
  Serial.print("Current: ");
  Serial.print(currentAmps, 3);
  Serial.println(" A");
  Serial.print("Vibration indicator: ");
  Serial.println(vib, 2);
  Serial.print("Vibration events total/window: ");
  Serial.print(vibrationEventsTotal);
  Serial.print("/");
  Serial.println(vibrationEventsWindow);
  Serial.print("Vibration sensor enabled: ");
  Serial.println(USE_VIBRATION_SENSOR ? "YES" : "NO");
  Serial.print("Current sensor enabled: ");
  Serial.println(USE_CURRENT_SENSOR ? "YES" : "NO");
  Serial.print("Servo angle: ");
  Serial.println(servoAngle);
  Serial.print("Overcurrent fault: ");
  Serial.println(overcurrentFault ? "YES" : "NO");
  Serial.print("Status: ");
  Serial.println(statusFromScore(score));
  Serial.print("Anomaly score: ");
  Serial.println(score, 2);
  Serial.println("========================================");
}

void readSensors() {
  temperature = dht.readTemperature();
  humidity = dht.readHumidity();
  currentAmps = readCurrentAmps();

  if (!motorRunning) {
    currentAmps = 0.0f;
    overcurrentFault = false;
  } else if (!USE_CURRENT_SENSOR) {
    currentAmps = 0.0f;
    overcurrentFault = false;
  } else if (currentAmps > OVERCURRENT_AMPS) {
    mixerServo.write(90);
    if (!overcurrentFault) {
      Serial.print("[FAULT] Overcurrent detected current_amp=");
      Serial.print(currentAmps, 3);
      Serial.println(" servo_safe_angle=90");
    }
    overcurrentFault = true;
  } else {
    overcurrentFault = false;
  }

  Serial.print("[SENSORS] T=");
  if (isnan(temperature)) Serial.print("NA");
  else Serial.print(temperature, 1);
  Serial.print("C H=");
  if (isnan(humidity)) Serial.print("NA");
  else Serial.print(humidity, 1);
  Serial.print("% I=");
  Serial.print(currentAmps, 3);
  Serial.print("A Vib=");
  Serial.print(vibrationIndicator(), 2);
  Serial.print(" VibEvents=");
  Serial.print(vibrationEventsWindow);
  Serial.print("/");
  Serial.print(vibrationEventsTotal);
  Serial.print(" Motor=");
  Serial.print(motorRunning ? "ON" : "OFF");
  Serial.print(" MQTT=");
  Serial.println(mqtt.connected() ? "OK" : "NO");
}

void publishTelemetry() {
  float vib = vibrationIndicator();
  float score = anomalyScore(vib);
  String status = statusFromScore(score);

  char tempText[16];
  char humidityText[16];
  if (isnan(temperature)) strcpy(tempText, "null");
  else dtostrf(temperature, 0, 1, tempText);
  if (isnan(humidity)) strcpy(humidityText, "null");
  else dtostrf(humidity, 0, 1, humidityText);

  char payload[1100];
  snprintf(
    payload,
    sizeof(payload),
    "{"
      "\"device_id\":\"%s\","
      "\"source\":\"hardware\","
      "\"machine_type\":\"mixer\","
      "\"tick\":%lu,"
      "\"status\":\"%s\","
      "\"anomaly_score\":%.2f,"
      "\"sensors\":{"
        "\"temperature\":%s,"
        "\"vibration\":%.2f,"
        "\"current_amp\":%.3f,"
        "\"weight_kg\":null,"
        "\"level_percent\":null"
      "},"
      "\"hardware\":{"
        "\"humidity\":%s,"
        "\"motor_running\":%s,"
        "\"servo_angle\":%d,"
        "\"vibration_events_total\":%d,"
        "\"vibration_events_window\":%d,"
        "\"overcurrent_fault\":%s"
      "},"
      "\"decision_reason\":[\"Hardware telemetry from ESP32 mixer prototype\"]"
    "}",
    DEVICE_ID,
    tickCounter,
    status.c_str(),
    score,
    tempText,
    vib,
    currentAmps,
    humidityText,
    motorRunning ? "true" : "false",
    servoAngle,
    vibrationEventsTotal,
    vibrationEventsWindow,
    overcurrentFault ? "true" : "false"
  );

  Serial.println();
  Serial.println("========== MQTT PAYLOAD ==========");
  Serial.println(payload);
  Serial.println("==================================");

  if (!mqtt.connected()) {
    Serial.println("[MQTT] Publish skipped: not connected.");
  } else {
    bool ok = mqtt.publish(MQTT_TOPIC, payload);
    Serial.print("[MQTT] Publish topic=");
    Serial.print(MQTT_TOPIC);
    Serial.print(" result=");
    Serial.println(ok ? "OK" : "FAILED");
  }

  vibrationEventsWindow = 0;
  tickCounter++;
}

void setup() {
  Serial.begin(115200);
  delay(800);

  Serial.println();
  Serial.println("========================================");
  Serial.println(" ESP32 MIXER_01 HARDWARE TELEMETRY");
  Serial.println(" Commands: START | STOP | STATUS | TESTSERVO | RESETVIB | 0-180");
  Serial.println(" Topic: cooperative/device/Mixer_01/telemetry");
  Serial.println("========================================");

  pinMode(VIBRATION_PIN, INPUT_PULLUP);
  dht.begin();
  mixerServo.setPeriodHertz(50);
  mixerServo.attach(SERVO_PIN, 500, 2400);
  mixerServo.write(90);
  lastVibrationState = USE_VIBRATION_SENSOR ? digitalRead(VIBRATION_PIN) : HIGH;

  connectWifi();
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1200);
  connectMqtt();
  readSensors();
  printStatus();
}

void loop() {
  checkVibration();
  handleSerial();

  if (WiFi.status() != WL_CONNECTED) connectWifi();
  if (!mqtt.connected()) connectMqtt();
  mqtt.loop();

  unsigned long now = millis();
  if (now - lastSensorRead >= SENSOR_MS) {
    lastSensorRead = now;
    readSensors();
  }

  if (now - lastPublish >= PUBLISH_MS) {
    lastPublish = now;
    publishTelemetry();
  }
}
