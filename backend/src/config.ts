import "dotenv/config";

// simulation : built-in demo, no MQTT needed (original behaviour)
// simulator  : worker + item events come from the Python simulator over MQTT
// physical   : worker location comes from the ESP32 over MQTT
// "simulator" and "physical" use the same MQTT topics and message formats.
export type WorkerMode = "simulation" | "simulator" | "physical";

const requested = process.env.WAREPATH_MODE;

export const workerMode: WorkerMode =
  requested === "physical" || requested === "simulator" ? requested : "simulation";

export const isLive = workerMode !== "simulation";

export const databaseUrl =
  process.env.DATABASE_URL || "postgres://warepath:warepath@127.0.0.1:5433/warepath";

// The simulator mode defaults to the local Docker broker; physical mode must set it.
export const mqttBrokerUrl =
  process.env.MQTT_BROKER_URL || (workerMode === "simulator" ? "mqtt://127.0.0.1:1883" : undefined);
