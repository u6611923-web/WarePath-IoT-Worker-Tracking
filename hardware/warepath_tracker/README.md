# WarePath physical aisle demo

Use three classic ESP32-DevKitC V4 boards with ESP32-WROOM-32 modules. Two act as fixed Bluetooth Low Energy beacons and one moves with worker W001. Use the appropriate USB data cables to program the boards and USB power for each. A small USB power bank can power the moving board. The worker board and broker computer need to be able to reach each other on the same private network. The fixed beacons only need power.

## Program the boards

1. Copy or extract the whole `warepath_tracker` folder to your Arduino sketches folder. On Windows, use a path without parentheses. In [Arduino IDE](https://www.arduino.cc/en/software/), install version **3.3.13** of the Arduino ESP32 board package by Espressif. Select **ESP32 Dev Module** and the **Huge APP (3MB No OTA/1MB SPIFFS)** partition. Install **PubSubClient 2.8** from the library manager.
2. Copy `local_config.h.example` to `local_config.h` beside the sketch. Select `Role::BeaconA` and upload to the first board. Select `Role::BeaconB` and upload to the second board. The beacons do not need network settings.
3. Set up the [Eclipse Mosquitto](https://mosquitto.org/download/) broker using the steps below, then start WarePath in physical mode.
4. Select `Role::Worker` and fill in the worker's Wi-Fi and MQTT settings in `local_config.h`. Enter the broker computer's LAN address as `mqttHost`. Upload to the third board. Keep the settings file and any firmware binaries built with it private.

## Set up the demo broker

Create these files in a private folder for the demo. Run the Mosquitto commands from that folder, using the installed executables. Replace `YOUR_LAN_IP` with the WarePath computer's private IPv4 address. This firmware uses MQTT over TCP without TLS and is intended for a private demo network.

`warepath-mosquitto.conf`

```text
listener 1883 YOUR_LAN_IP
allow_anonymous false
password_file warepath.passwd
acl_file warepath.acl
```

`warepath.acl`

```text
user warepath-tracker
topic write warepath/workers/W001/location

user warepath-app
topic read warepath/workers/W001/location
```

Create a new password file with `mosquitto_passwd -c warepath.passwd warepath-tracker` once. Add the app account with `mosquitto_passwd warepath.passwd warepath-app`. Both commands prompt for the password. Then run `mosquitto -c warepath-mosquitto.conf`.

Set the backend's `WAREPATH_MODE` to `physical`, `MQTT_BROKER_URL` to `mqtt://YOUR_LAN_IP:1883`, and `MQTT_USERNAME` and `MQTT_PASSWORD` to the app account. The worker's local config uses the tracker account. See the [app startup instructions](../../README.md) to start the dashboard and backend.

## Verify the first walk

1. Place beacon A and beacon B far enough apart that the corresponding signal is clearly stronger when standing by each. Open the worker board's serial monitor at 115200 baud.
2. With the dashboard open, carry the worker board near beacon A. Two consecutive clear scans should publish `{"x":2,"y":1}` and move the marker to aisle A.
3. Walk to beacon B and check that the marker moves to `(4,1)` without a browser refresh. Select an item and confirm the route starts at that location. Repeat both directions and record incorrect zones, missed changes and time to update.

Each reported coordinate represents a whole aisle. The tracker keeps its last reported zone while neither beacon is clearly strongest. Signal thresholds in the sketch are starting values and need calibration at the demo site.
