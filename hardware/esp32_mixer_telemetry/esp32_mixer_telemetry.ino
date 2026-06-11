#include <WiFi.h>
#include <PubSubClient.h>
#include <ESP32Servo.h>
#include <DHT.h>
#include <string.h>
#include <math.h>

#if __has_include("config_private.h")
#include "config_private.h"
#endif

#ifndef WIFI_SSID
#define WIFI_SSID "esp32"
#endif

#ifndef WIFI_PASS
#define WIFI_PASS "esp32esp32esp32esp32"
#endif

#ifndef MQTT_HOST
#define MQTT_HOST "10.132.22.254"
#endif

#ifndef MQTT_PORT
#define MQTT_PORT 1883
#endif

// MQTT contract used by the FastAPI backend.
const char* DEVICE_ID = "Mixer_01";
const char* MQTT_TOPIC = "cooperative/device/Mixer_01/telemetry";

// Pins from the physically working standalone sketch.
const int SERVO_PIN     = 13;
const int VIBRATION_PIN = 5;
const int DHT_PIN       = 27;
const int ACS712_PIN    = 26;

// DHT setup.
#define DHT_TYPE DHT21
DHT dht(DHT_PIN, DHT_TYPE);

// Servo object.
Servo myServo;

// ACS712 config.
// ACS712 5A  -> sensitivity = 185 mV/A
// ACS712 20A -> sensitivity = 100 mV/A
// ACS712 30A -> sensitivity = 66  mV/A
const float SENSITIVITY  = 185.0;
const float ZERO_CURRENT = 2500.0;
const float ADC_REF      = 3300.0;
const int   ADC_RES      = 4095;

// Timing from the working sketch plus MQTT publish timing.
const unsigned long DHT_INTERVAL = 2000;
const unsigned long ACS_INTERVAL = 1000;
const unsigned long PUBLISH_INTERVAL = 10000;
const unsigned long WIFI_RETRY_INTERVAL = 10000;
const unsigned long MQTT_RETRY_INTERVAL = 5000;

// State tracking from the working sketch.
bool lastVibState         = HIGH;
unsigned long lastDHTRead = 0;
unsigned long lastACSRead = 0;

// Latest values published to the dashboard.
float latestTemperature = NAN;
float latestHumidity = NAN;
float latestCurrent = 0.0;
unsigned long vibrationEventsTotal = 0;
unsigned long vibrationEventsWindow = 0;
int servoAngle = 0;
unsigned long tickCounter = 1;
unsigned long lastPublish = 0;
unsigned long lastWifiAttempt = 0;
unsigned long lastMqttAttempt = 0;

WiFiClient espClient;
PubSubClient mqtt(espClient);

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  unsigned long now = millis();
  if (lastWifiAttempt != 0 && now - lastWifiAttempt < WIFI_RETRY_INTERVAL) {
    return;
  }
  lastWifiAttempt = now;

  Serial.println();
  Serial.print("[WIFI] Connecting to ");
  Serial.println(WIFI_SSID);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < 8000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WIFI] Connected IP=");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("[WIFI] Not connected yet; will retry.");
  }
}

void connectMqtt() {
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()) {
    return;
  }

  unsigned long now = millis();
  if (now - lastMqttAttempt < MQTT_RETRY_INTERVAL) {
    return;
  }
  lastMqttAttempt = now;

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

void serviceNetwork() {
  connectWifi();
  connectMqtt();
  if (mqtt.connected()) {
    mqtt.loop();
  }
}

float vibrationIndicator() {
  if (vibrationEventsWindow == 0) return 0.2;
  if (vibrationEventsWindow == 1) return 1.0;
  if (vibrationEventsWindow == 2) return 1.8;
  return 2.5;
}

float anomalyScore(float vibration) {
  float score = 0.0;
  if (!isnan(latestTemperature) && latestTemperature > 35.0) score += 2.0;
  if (vibration > 1.5) score += 2.0;
  if (latestCurrent > 1.5) score += 2.0;
  return score;
}

const char* statusFromScore(float score) {
  if (score >= 6.0) return "CRITICAL";
  if (score >= 3.0) return "WARNING";
  if (score > 0.0) return "WATCH";
  return "RUNNING";
}

void formatJsonNumberOrNull(float value, char* buffer, size_t bufferSize, unsigned int decimals) {
  if (isnan(value)) {
    strncpy(buffer, "null", bufferSize);
    buffer[bufferSize - 1] = '\0';
    return;
  }
  dtostrf(value, 0, decimals, buffer);
}

// Read & print DHT21.
void readDHT() {
  float humidity    = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(humidity) || isnan(temperature)) {
    latestHumidity = NAN;
    latestTemperature = NAN;
    Serial.println("DHT21 read failed!");
  } else {
    latestHumidity = humidity;
    latestTemperature = temperature;
    Serial.print("Temp: ");
    Serial.print(temperature);
    Serial.print(" C   Humidity: ");
    Serial.print(humidity);
    Serial.println(" %");
  }
}

// Read & print ACS712.
void readCurrent() {
  long sum = 0;
  for (int i = 0; i < 500; i++) {
    sum += analogRead(ACS712_PIN);
    delayMicroseconds(100);
  }
  float avgADC    = sum / 500.0;
  float voltage   = (avgADC / ADC_RES) * ADC_REF;
  float current   = (voltage - ZERO_CURRENT) / SENSITIVITY;

  latestCurrent = fabsf(current);

  Serial.print("Current: ");
  Serial.print(current, 3);
  Serial.print(" A   Dashboard current_abs: ");
  Serial.print(latestCurrent, 3);
  Serial.println(" A");
}

// Check vibration sensor.
void checkVibration() {
  bool vibState = digitalRead(VIBRATION_PIN);
  if (vibState == LOW && lastVibState == HIGH) {
    vibrationEventsTotal++;
    vibrationEventsWindow++;
  }
  lastVibState = vibState;
}

void maybePublishTelemetry() {
  unsigned long now = millis();
  if (now - lastPublish < PUBLISH_INTERVAL) {
    return;
  }
  lastPublish = now;

  char temperatureText[16];
  char humidityText[16];
  formatJsonNumberOrNull(latestTemperature, temperatureText, sizeof(temperatureText), 1);
  formatJsonNumberOrNull(latestHumidity, humidityText, sizeof(humidityText), 1);

  float vibration = vibrationIndicator();
  float score = anomalyScore(vibration);
  const char* status = statusFromScore(score);

  char payload[1200];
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
        "\"motor_running\":true,"
        "\"servo_angle\":%d,"
        "\"vibration_events_total\":%lu,"
        "\"vibration_events_window\":%lu,"
        "\"overcurrent_fault\":false"
      "},"
      "\"decision_reason\":[\"Hardware telemetry from ESP32 mixer prototype\"]"
    "}",
    DEVICE_ID,
    tickCounter,
    status,
    score,
    temperatureText,
    vibration,
    latestCurrent,
    humidityText,
    servoAngle,
    vibrationEventsTotal,
    vibrationEventsWindow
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

void handleSerial() {
  if (!Serial.available()) {
    return;
  }

  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.length() == 0) {
    return;
  }

  if (cmd.equalsIgnoreCase("STATUS")) {
    Serial.println();
    Serial.println("========== ESP32 MIXER STATUS ==========");
    Serial.print("WiFi: ");
    Serial.println(WiFi.status() == WL_CONNECTED ? "CONNECTED" : "NOT CONNECTED");
    Serial.print("MQTT: ");
    Serial.println(mqtt.connected() ? "CONNECTED" : "NOT CONNECTED");
    Serial.print("Device: ");
    Serial.println(DEVICE_ID);
    Serial.print("Servo angle: ");
    Serial.println(servoAngle);
    Serial.print("Temperature: ");
    if (isnan(latestTemperature)) Serial.println("Not available");
    else {
      Serial.print(latestTemperature, 1);
      Serial.println(" C");
    }
    Serial.print("Humidity: ");
    if (isnan(latestHumidity)) Serial.println("Not available");
    else {
      Serial.print(latestHumidity, 1);
      Serial.println(" %");
    }
    Serial.print("Current abs: ");
    Serial.print(latestCurrent, 3);
    Serial.println(" A");
    Serial.print("Vibration events total/window: ");
    Serial.print(vibrationEventsTotal);
    Serial.print("/");
    Serial.println(vibrationEventsWindow);
    Serial.print("Vibration indicator: ");
    Serial.println(vibrationIndicator(), 2);
    Serial.println("========================================");
  }
}

void serviceDelay(unsigned long delayMs) {
  unsigned long startedAt = millis();
  while (millis() - startedAt < delayMs) {
    serviceNetwork();
    maybePublishTelemetry();
    handleSerial();
    delay(10);
  }
}

// Setup.
void setup() {
  Serial.begin(115200);

  pinMode(VIBRATION_PIN, INPUT);
  pinMode(ACS712_PIN, INPUT);

  dht.begin();

  ESP32PWM::allocateTimer(0);
  myServo.setPeriodHertz(50);
  myServo.attach(SERVO_PIN, 500, 2400);

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1200);

  Serial.println("System ready.");
  Serial.print("MQTT topic: ");
  Serial.println(MQTT_TOPIC);
  Serial.println("Servo sweep is active by default.");

  connectWifi();
  connectMqtt();
}

// Main loop.
void loop() {
  unsigned long now = millis();

  serviceNetwork();
  handleSerial();
  maybePublishTelemetry();

  if (now - lastDHTRead >= DHT_INTERVAL) {
    lastDHTRead = now;
    readDHT();
  }

  if (now - lastACSRead >= ACS_INTERVAL) {
    lastACSRead = now;
    readCurrent();
  }

  for (int angle = 0; angle <= 180; angle++) {
    servoAngle = angle;
    myServo.write(angle);
    checkVibration();
    serviceNetwork();
    handleSerial();
    maybePublishTelemetry();

    unsigned long now2 = millis();

    if (now2 - lastDHTRead >= DHT_INTERVAL) {
      lastDHTRead = now2;
      readDHT();
    }

    if (now2 - lastACSRead >= ACS_INTERVAL) {
      lastACSRead = now2;
      readCurrent();
    }

    delay(15);
  }

  servoAngle = 0;
  myServo.write(0);
  serviceDelay(1000);
}
