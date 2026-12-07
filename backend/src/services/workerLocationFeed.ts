import { connect } from "mqtt";
import { updatePhysicalPosition } from "./warehouseService";

const locationTopic = "warepath/workers/W001/location";

export function startWorkerLocationFeed(onLocationChanged: () => void) {
  const brokerUrl = process.env.MQTT_BROKER_URL;
  const broker = brokerUrl && URL.canParse(brokerUrl) ? new URL(brokerUrl) : null;
  if (!broker?.hostname || (broker.protocol !== "mqtt:" && broker.protocol !== "mqtts:")) {
    throw new Error("Physical mode requires MQTT_BROKER_URL with an mqtt:// or mqtts:// URL");
  }

  const client = connect(broker.href, {
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    rejectUnauthorized: true,
    resubscribe: false,
  });

  client.on("connect", () => {
    client.subscribe(locationTopic, { qos: 1 }, (error, granted) => {
      if (error || !granted?.some((subscription) => subscription.qos < 128)) {
        console.warn("MQTT worker location subscription failed");
      }
    });
  });

  client.on("error", (error) => {
    const code = (error as NodeJS.ErrnoException).code;
    console.warn("MQTT worker location connection error", code ?? "");
  });

  client.on("message", (topic, payload) => {
    if (topic !== locationTopic) return;

    let event: unknown;
    try {
      event = JSON.parse(payload.toString("utf8"));
    } catch {
      return;
    }

    if (
      typeof event === "object" && event !== null
      && "x" in event && typeof event.x === "number"
      && "y" in event && typeof event.y === "number"
      && updatePhysicalPosition({ x: event.x, y: event.y })
    ) {
      onLocationChanged();
    }
  });
}
