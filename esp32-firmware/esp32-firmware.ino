#include <WiFi.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <ESP32Servo.h>
#include <math.h>
#include <string.h>

// =====================================================
// WIFI + MQTT CONFIG
// =====================================================
// Change these before uploading.
const char* WIFI_SSID = "esp32";
const char* WIFI_PASS = "esp32esp32esp32esp32";

// Current laptop Wi-Fi IP. Check with:
// ip -4 addr show wlp4s0 | awk '/inet /{print $2}' | cut -d/ -f1
const char* MQTT_HOST = "10.132.22.254";
const int MQTT_PORT = 1883;

// =====================================================
// PROJECT SETTINGS
// =====================================================
const char* DEVICE_ID = "Mixer_01";
const char* MQTT_TOPIC = "cooperative/device/Mixer_01/telemetry";

// =====================================================
// PINS
// =====================================================
#define DHTPIN         4
#define VIBRATION_PIN  23
#define CURRENT_PIN    32
#define SERVO_PIN      18

#define DHTTYPE DHT21

// =====================================================
// OBJECTS
// =====================================================
WiFiClient espClient;
PubSubClient mqtt(espClient);
DHT dht(DHTPIN, DHTTYPE);
Servo mixerServo;

// =====================================================
// DEMO SAFETY SETTINGS
// =====================================================
// Keep this false for your defense if the vibration sensor is spamming.
// Set to true only after tuning the SW-420 sensitivity screw.
#define USE_VIBRATION_SENSOR false

// Keep this false until the ACS712/current sensor is correctly calibrated.
// This prevents fake 8.9A values.
#define USE_CURRENT_SENSOR false

// =====================================================
// CURRENT SENSOR SETTINGS
// =====================================================
#define SENSITIVITY        185.0f
#define ZERO_MV           1650.0f
#define CURRENT_SAMPLES      20
#define OVERCURRENT_AMPS    3.5f

// =====================================================
// TIMING
// =====================================================
const unsigned long SENSOR_MS = 10000;
const unsigned long PUBLISH_MS = 10000;
const unsigned long WIFI_RETRY_MS = 30000;
const unsigned long MQTT_RETRY_MS = 5000;
const unsigned long VIB_DEBOUNCE_MS = 700;

// =====================================================
// GLOBAL STATE
// =====================================================
bool lastVibState = HIGH;
int vibrationCount = 0;
int vibrationWindow = 0;
unsigned long lastVibAcceptedAt = 0;

float temperature = NAN;
float humidity = NAN;
float currentAmps = 0.0f;

bool motorRunning = false;
bool overCurrentFault = false;
int servoAngle = 90;

unsigned long tickCounter = 0;
unsigned long lastSensorUpdate = 0;
unsigned long lastPublish = 0;
unsigned long lastWifiRetry = 0;
unsigned long lastMqttRetry = 0;

// =====================================================
// CURRENT SENSOR
// =====================================================
float readCurrentAmpsRaw() {
  long sum = 0;

  for (int i = 0; i < CURRENT_SAMPLES; i++) {
    sum += analogRead(CURRENT_PIN);
    delayMicroseconds(200);
  }

  float mv = ((float)sum / CURRENT_SAMPLES / 4095.0f) * 3300.0f;
  float amps = fabsf((mv - ZERO_MV) / SENSITIVITY);

  if (amps < 0.08f) {
    amps = 0.0f;
  }

  return amps;
}

void updateCurrent() {
  if (!motorRunning) {
    currentAmps = 0.0f;
    overCurrentFault = false;
    return;
  }

  if (!USE_CURRENT_SENSOR) {
    currentAmps = 0.0f;
    return;
  }

  currentAmps = readCurrentAmpsRaw();

  if (currentAmps > OVERCURRENT_AMPS) {
    motorRunning = false;
    overCurrentFault = true;
    currentAmps = 0.0f;
    mixerServo.write(90);
    Serial.println("[FAULT] Overcurrent detected. Motor stopped. Send STOP to reset.");
  }
}

// =====================================================
// VIBRATION SENSOR
// =====================================================
void checkVibration() {
  if (!USE_VIBRATION_SENSOR) {
    return;
  }

  bool currentState = digitalRead(VIBRATION_PIN);
  unsigned long now = millis();

  // Most SW-420 modules output LOW when vibration is detected.
  // Debounce prevents continuous spam from a noisy module.
  if (lastVibState == HIGH && currentState == LOW && now - lastVibAcceptedAt >= VIB_DEBOUNCE_MS) {
    lastVibAcceptedAt = now;
    vibrationCount++;
    vibrationWindow++;

    // Do NOT print every event. It makes the Serial Monitor unusable.
    // The count is shown every 10 seconds in the [LIVE] line and in MQTT.
  }

  lastVibState = currentState;
}

float computeVibrationValue() {
  if (!USE_VIBRATION_SENSOR) return 0.20f;

  if (vibrationWindow == 0) return 0.20f;
  if (vibrationWindow == 1) return 1.00f;
  if (vibrationWindow == 2) return 1.80f;
  return 2.50f;
}

// =====================================================
// LOCAL DIAGNOSTIC VALUES
// =====================================================
float computeAnomalyScore(float vibrationValue) {
  float score = 0.0f;

  if (!isnan(temperature) && temperature > 45.0f) {
    score += 2.0f;
  }

  if (USE_VIBRATION_SENSOR && vibrationValue > 1.5f) {
    score += 2.0f;
  }

  if (motorRunning && currentAmps > 9.0f) {
    score += 2.0f;
  }

  if (overCurrentFault) {
    score += 4.0f;
  }

  return score;
}

String computeStatus(float vibrationValue) {
  float score = computeAnomalyScore(vibrationValue);

  if (score >= 6.0f) return "CRITICAL";
  if (score >= 3.0f) return "WARNING";
  if (score > 0.0f) return "WATCH";
  return "RUNNING";
}

// =====================================================
// WIFI
// =====================================================
void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;

  unsigned long now = millis();
  if (lastWifiRetry != 0 && now - lastWifiRetry < WIFI_RETRY_MS) return;

  lastWifiRetry = now;

  Serial.println();
  Serial.print("[WIFI] Connecting to: ");
  Serial.println(WIFI_SSID);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  unsigned long startAttempt = millis();

  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 15000) {
    delay(500);
    Serial.print(".");
  }

  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("[WIFI] Connected. ESP32 IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("[WIFI] Connection failed. Will retry later.");
  }
}

// =====================================================
// MQTT
// =====================================================
void connectMqtt() {
  if (WiFi.status() != WL_CONNECTED) return;
  if (mqtt.connected()) return;

  unsigned long now = millis();
  if (lastMqttRetry != 0 && now - lastMqttRetry < MQTT_RETRY_MS) return;

  lastMqttRetry = now;

  Serial.print("[MQTT] Connecting to ");
  Serial.print(MQTT_HOST);
  Serial.print(":");
  Serial.println(MQTT_PORT);

  String clientId = String("esp32-") + DEVICE_ID;

  if (mqtt.connect(clientId.c_str())) {
    Serial.println("[MQTT] Connected.");
  } else {
    Serial.print("[MQTT] Failed. rc=");
    Serial.println(mqtt.state());
  }
}

// =====================================================
// SENSOR UPDATE
// =====================================================
void updateSensors() {
  temperature = dht.readTemperature();
  humidity = dht.readHumidity();

  updateCurrent();

  Serial.print("[LIVE] T=");
  if (isnan(temperature)) Serial.print("NA");
  else Serial.print(temperature, 1);

  Serial.print("C H=");
  if (isnan(humidity)) Serial.print("NA");
  else Serial.print(humidity, 1);

  Serial.print("% I=");
  Serial.print(currentAmps, 3);

  Serial.print("A VibCnt=");
  Serial.print(vibrationCount);

  Serial.print(" Window=");
  Serial.print(vibrationWindow);

  Serial.print(" Motor=");
  Serial.print(motorRunning ? "ON" : "OFF");

  Serial.print(" Ang=");
  Serial.print(servoAngle);

  Serial.print(" Fault=");
  Serial.print(overCurrentFault ? "YES" : "NO");

  Serial.print(" MQTT=");
  Serial.println(mqtt.connected() ? "OK" : "NO");
}

// =====================================================
// SERIAL COMMANDS
// Serial Monitor:
// Baud: 115200
// Line ending: Newline
//
// Commands:
// START
// STOP
// STATUS
// RESETVIB
// 0-180
// =====================================================
void handleSerial() {
  if (!Serial.available()) return;

  String cmd = Serial.readStringUntil('\n');
  cmd.trim();

  if (cmd.length() == 0) return;

  Serial.print("[CMD] ");
  Serial.println(cmd);

  if (cmd.equalsIgnoreCase("START") || cmd.equals("1")) {
    if (overCurrentFault) {
      Serial.println(">> BLOCKED: overcurrent fault. Send STOP to reset.");
    } else {
      motorRunning = true;
      mixerServo.write(servoAngle);

      Serial.print(">> Motor RUNNING at ");
      Serial.print(servoAngle);
      Serial.println(" degrees");
      Serial.println(">> To visibly move servo, send angle commands: 45, 90, 135.");
    }
  }
  else if (cmd.equalsIgnoreCase("STOP") || cmd.equals("0")) {
    motorRunning = false;
    overCurrentFault = false;
    currentAmps = 0.0f;
    servoAngle = 90;
    mixerServo.write(90);

    Serial.println(">> Motor STOPPED. Fault cleared.");
  }
  else if (cmd.equalsIgnoreCase("RESETVIB")) {
    vibrationCount = 0;
    vibrationWindow = 0;

    Serial.println(">> Vibration counter reset to 0.");
  }
  else if (cmd.equalsIgnoreCase("STATUS")) {
    printStatus();
  }
  else if (cmd.charAt(0) >= '0' && cmd.charAt(0) <= '9') {
    int val = cmd.toInt();

    if (val >= 0 && val <= 180) {
      servoAngle = val;
      mixerServo.write(servoAngle);

      Serial.print(">> Angle set to ");
      Serial.println(servoAngle);
    } else {
      Serial.println(">> Error: angle must be 0-180.");
    }
  }
  else {
    Serial.println(">> Unknown. Use: START | STOP | RESETVIB | STATUS | 0-180");
  }
}

// =====================================================
// STATUS PRINT
// =====================================================
void printStatus() {
  float vibrationValue = computeVibrationValue();
  float anomalyScore = computeAnomalyScore(vibrationValue);
  String status = computeStatus(vibrationValue);

  Serial.println();
  Serial.println("========== ESP32 MIXER STATUS ==========");

  Serial.print("Device: ");
  Serial.println(DEVICE_ID);

  Serial.print("WiFi: ");
  Serial.println(WiFi.status() == WL_CONNECTED ? "CONNECTED" : "NOT CONNECTED");

  Serial.print("MQTT: ");
  Serial.println(mqtt.connected() ? "CONNECTED" : "NOT CONNECTED");

  Serial.print("Temp: ");
  if (isnan(temperature)) Serial.println("Not available");
  else {
    Serial.print(temperature, 1);
    Serial.println(" C");
  }

  Serial.print("Hum: ");
  if (isnan(humidity)) Serial.println("Not available");
  else {
    Serial.print(humidity, 1);
    Serial.println(" %");
  }

  Serial.print("Current: ");
  Serial.print(currentAmps, 3);
  Serial.println(" A");

  Serial.print("Vibration sensor enabled: ");
  Serial.println(USE_VIBRATION_SENSOR ? "YES" : "NO");

  Serial.print("Vibration count total: ");
  Serial.println(vibrationCount);

  Serial.print("Vibration window: ");
  Serial.println(vibrationWindow);

  Serial.print("Vibration value: ");
  Serial.println(vibrationValue, 2);

  Serial.print("Motor: ");
  Serial.println(motorRunning ? "ON" : "OFF");

  Serial.print("Angle: ");
  Serial.println(servoAngle);

  Serial.print("Overcurrent fault: ");
  Serial.println(overCurrentFault ? "FAULT" : "OK");

  Serial.print("Status: ");
  Serial.println(status);

  Serial.print("Anomaly score: ");
  Serial.println(anomalyScore, 2);

  Serial.println("========================================");
  Serial.println();
}

// =====================================================
// JSON HELPER
// =====================================================
void floatOrNull(float value, char* out, size_t outSize, int decimals) {
  if (isnan(value)) {
    strncpy(out, "null", outSize);
    out[outSize - 1] = '\0';
  } else {
    dtostrf(value, 0, decimals, out);
  }
}

// =====================================================
// MQTT PUBLISH
// =====================================================
void publishTelemetry() {
  if (!motorRunning) {
    currentAmps = 0.0f;
    overCurrentFault = false;
  }

  float vibrationValue = computeVibrationValue();
  float anomalyScore = computeAnomalyScore(vibrationValue);
  String status = computeStatus(vibrationValue);

  char tempText[16];
  char humText[16];

  floatOrNull(temperature, tempText, sizeof(tempText), 1);
  floatOrNull(humidity, humText, sizeof(humText), 1);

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
      "\"decision_reason\":["
        "\"Hardware telemetry from ESP32 mixer prototype\""
      "]"
    "}",
    DEVICE_ID,
    tickCounter,
    status.c_str(),
    anomalyScore,
    tempText,
    vibrationValue,
    currentAmps,
    humText,
    motorRunning ? "true" : "false",
    servoAngle,
    vibrationCount,
    vibrationWindow,
    overCurrentFault ? "true" : "false"
  );

  Serial.println();
  Serial.println("========== TELEMETRY PAYLOAD ==========");
  Serial.println(payload);
  Serial.println("=======================================");

  if (mqtt.connected()) {
    bool ok = mqtt.publish(MQTT_TOPIC, payload);

    Serial.print("[MQTT] Published to ");
    Serial.print(MQTT_TOPIC);
    Serial.print(" -> ");
    Serial.println(ok ? "OK" : "FAILED");
  } else {
    Serial.println("[MQTT] Not connected. Payload shown only in Serial Monitor.");
  }

  vibrationWindow = 0;
  tickCounter++;
}

// =====================================================
// SETUP
// =====================================================
void setup() {
  Serial.begin(115200);
  Serial.setTimeout(100);
  delay(400);

  Serial.println("==============================================");
  Serial.println("  Smart Grain Mixer MQTT Firmware - NO SPAM");
  Serial.println("  Commands: START | STOP | RESETVIB | STATUS | 0-180");
  Serial.println("  MQTT publish interval: 10 seconds");
  Serial.println("==============================================");

  pinMode(VIBRATION_PIN, INPUT_PULLUP);

  dht.begin();
  delay(2000);

  mixerServo.setPeriodHertz(50);
  mixerServo.attach(SERVO_PIN, 500, 2400);
  mixerServo.write(90);
  delay(400);

  temperature = dht.readTemperature();
  humidity = dht.readHumidity();
  currentAmps = 0.0f;
  overCurrentFault = false;

  if (isnan(temperature) || isnan(humidity)) {
    Serial.println("DHT21 first read failed. If disconnected, dashboard will receive null.");
  }

  lastVibState = digitalRead(VIBRATION_PIN);

  connectWifi();

  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1200);
  connectMqtt();

  updateSensors();
  publishTelemetry();

  lastSensorUpdate = millis();
  lastPublish = millis();

  Serial.println("Ready. Waiting for commands...");
}

// =====================================================
// LOOP
// =====================================================
void loop() {
  checkVibration();
  handleSerial();

  connectWifi();
  connectMqtt();

  if (mqtt.connected()) {
    mqtt.loop();
  }

  unsigned long now = millis();

  if (now - lastSensorUpdate >= SENSOR_MS) {
    lastSensorUpdate = now;
    updateSensors();
  }

  if (now - lastPublish >= PUBLISH_MS) {
    lastPublish = now;
    publishTelemetry();
  }
}