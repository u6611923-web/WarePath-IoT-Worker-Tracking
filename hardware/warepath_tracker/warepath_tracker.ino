#include <Arduino.h>
#include <BLEAdvertisedDevice.h>
#include <BLEAdvertising.h>
#include <BLEDevice.h>
#include <BLEScan.h>
#include <PubSubClient.h>
#include <WiFi.h>

enum class Role { Worker, BeaconA, BeaconB };

#if __has_include("local_config.h")
#include "local_config.h"
#else
constexpr Role deviceRole = Role::Worker;
constexpr char wifiSsid[] = "";
constexpr char wifiPassword[] = "";
constexpr char mqttHost[] = "";
constexpr uint16_t mqttPort = 1883;
constexpr char mqttUsername[] = "";
constexpr char mqttPassword[] = "";
#endif

#ifndef WAREPATH_TRACKER_ID
#define WAREPATH_TRACKER_ID "W001"
#endif

namespace {
struct Zone {
  BLEUUID beacon;
  int x;
  int y;
};

const Zone zones[] = {
  {BLEUUID("803975e8-fdf2-4cd7-a78f-9e9fa18ee7b1"), 2, 1},
  {BLEUUID("803975e8-fdf2-4cd7-a78f-9e9fa18ee7b2"), 4, 1},
};
constexpr size_t zoneCount = sizeof(zones) / sizeof(zones[0]);
constexpr char locationTopic[] = "warepath/workers/" WAREPATH_TRACKER_ID "/location";
constexpr int noSignal = -127;
constexpr int minimumSignal = -75;
constexpr int minimumLead = 8;
constexpr unsigned long retryMs = 5000;
constexpr unsigned long heartbeatMs = 15000;

WiFiClient wifi;
PubSubClient mqtt(wifi);
BLEScan *scanner = nullptr;
int lastCandidate = -1;
int publishedZone = -1;
unsigned long lastPublish = 0;
unsigned long lastConnectAttempt = 0;
bool connectAttempted = false;

void startBeacon(size_t zoneIndex) {
  BLEAdvertisementData data;
  data.setFlags(0x06);
  data.setCompleteServices(zones[zoneIndex].beacon);
  BLEAdvertising *advertising = BLEDevice::getAdvertising();
  advertising->setAdvertisementType(ADV_TYPE_NONCONN_IND);
  advertising->setScanResponse(false);
  if (!advertising->setAdvertisementData(data) || !advertising->start()) {
    Serial.println("Beacon could not start");
    return;
  }
  Serial.printf("WarePath beacon %c broadcasting\n", 'A' + static_cast<int>(zoneIndex));
}

int scanZone() {
  BLEScanResults *results = scanner->start(2, false);
  if (results == nullptr) return -1;

  int strength[zoneCount];
  for (size_t zone = 0; zone < zoneCount; ++zone) strength[zone] = noSignal;
  for (int i = 0; i < results->getCount(); ++i) {
    BLEAdvertisedDevice device = results->getDevice(i);
    for (size_t zone = 0; zone < zoneCount; ++zone) {
      if (device.isAdvertisingService(zones[zone].beacon)) {
        strength[zone] = max(strength[zone], device.getRSSI());
      }
    }
  }
  scanner->clearResults();

  const int closest = strength[0] > strength[1] ? 0 : 1;
  if (strength[closest] < minimumSignal ||
      strength[closest] - strength[1 - closest] < minimumLead) {
    return -1;
  }
  return closest;
}

bool brokerReady() {
  if (WiFi.status() != WL_CONNECTED) return false;
  if (mqtt.connected()) return mqtt.loop();

  const unsigned long now = millis();
  if (connectAttempted && now - lastConnectAttempt < retryMs) return false;
  connectAttempted = true;
  lastConnectAttempt = now;
  const String clientId = "warepath-" WAREPATH_TRACKER_ID "-" + WiFi.macAddress();
  if (!mqtt.connect(clientId.c_str(), mqttUsername, mqttPassword)) {
    Serial.printf("MQTT connection failed (%d)\n", mqtt.state());
    return false;
  }
  publishedZone = -1;
  lastCandidate = -1;
  Serial.println("Connected to MQTT");
  return true;
}
}

void setup() {
  Serial.begin(115200);
  BLEDevice::init("");
  if (deviceRole == Role::BeaconA || deviceRole == Role::BeaconB) {
    startBeacon(deviceRole == Role::BeaconA ? 0 : 1);
    return;
  }

  if (!wifiSsid[0] || !mqttHost[0] || !mqttUsername[0] || !mqttPassword[0]) {
    Serial.println("Set worker Wi-Fi and MQTT details in local_config.h");
    return;
  }
  scanner = BLEDevice::getScan();
  scanner->setActiveScan(false);
  scanner->setInterval(100);
  scanner->setWindow(60);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(wifiSsid, wifiPassword);
  mqtt.setServer(mqttHost, mqttPort);
  mqtt.setSocketTimeout(3);
}

void loop() {
  if (scanner == nullptr || !brokerReady()) {
    delay(200);
    return;
  }

  const int candidate = scanZone();
  if (candidate < 0) {
    lastCandidate = -1;
    return;
  }
  const bool candidateRepeated = candidate == lastCandidate;
  lastCandidate = candidate;

  const unsigned long now = millis();
  if (!candidateRepeated ||
      (candidate == publishedZone && now - lastPublish < heartbeatMs)) return;

  const Zone &zone = zones[candidate];
  char payload[32];
  snprintf(payload, sizeof(payload), "{\"x\":%d,\"y\":%d}", zone.x, zone.y);
  if (mqtt.publish(locationTopic, payload, false)) {
    publishedZone = candidate;
    lastPublish = now;
    Serial.printf("Zone %c: %s\n", 'A' + candidate, payload);
  }
}
