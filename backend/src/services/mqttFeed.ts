import { connect } from "mqtt";
import { workerMode } from "../config";
import type { EventSource } from "../types";
import {
  applyItemMove, applyPick, getWorkerPosition, isValidCell, updateWorkerLocation,
} from "./warehouseService";
import {
  logSystem, recordItemMoved, recordPick, recordWorkerMoved, touchWorker,
} from "./persistence";
import { onItemPicked } from "./pickListService";
import { recordTrackerLocation } from "./accounts";
import { bus, emitEvent, emitInventory, emitWorker } from "./realtime";

// MQTT topics (the same for the Python simulator and the ESP32):
//   warepath/workers/W001/location   {"x":3,"y":4}
//   warepath/items/001/event         {"type":"picked"}   or   {"type":"moved","toShelf":"B4"}
const WORKER_TOPIC = "warepath/workers/+/location";
const ITEM_TOPIC = "warepath/items/+/event";
const KNOWN_WORKER = "W001"; // the prototype tracks one worker
const TASKS_TOPIC = `warepath/workers/${KNOWN_WORKER}/tasks`;

const defaultSource: EventSource = workerMode === "physical" ? "esp32" : "simulator";

function pickSource(payload: Record<string, unknown>): EventSource {
  return payload.source === "esp32" || payload.source === "simulator"
    ? payload.source
    : defaultSource;
}

function parseObject(raw: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function handleLocation(workerId: string, raw: string) {
  const physicalTracker = workerMode === "physical" && /^W\d{3}$/.test(workerId);
  if (workerId !== KNOWN_WORKER && !physicalTracker) {
    await logSystem("warn", "mqtt", `Ignored location for unknown worker "${workerId}"`);
    return;
  }

  const payload = parseObject(raw);
  const { x, y } = payload ?? {};
  if (!payload || typeof x !== "number" || typeof y !== "number") {
    await logSystem("warn", "mqtt", `Rejected malformed location message: ${raw.slice(0, 80)}`);
    return;
  }

  if (physicalTracker && payload.source !== "simulator" && isValidCell({ x, y })) {
    recordTrackerLocation(workerId, { x, y });
  }
  if (workerId !== KNOWN_WORKER) return;

  const previous = getWorkerPosition();
  const result = updateWorkerLocation({ x, y });

  if (result === "invalid") {
    await logSystem("warn", "mqtt", `Rejected invalid cell (${x},${y}) for ${workerId}`);
  } else if (result === "same") {
    await touchWorker(workerId);
  } else {
    const event = await recordWorkerMoved(workerId, previous, { x, y }, pickSource(payload));
    emitWorker();
    emitEvent(event);
  }
}

async function handleItemEvent(itemId: string, raw: string) {
  const payload = parseObject(raw);
  if (!payload) {
    await logSystem("warn", "mqtt", `Rejected malformed item message for ${itemId}`);
    return;
  }
  const source = pickSource(payload);

  if (payload.type === "picked") {
    const at = getWorkerPosition();
    const result = applyPick(itemId);
    if (!result.ok) {
      await logSystem("warn", "mqtt", `Rejected pick of ${itemId}: ${result.reason}`);
      return;
    }
    const event = await recordPick(result.item, result.fromShelf, KNOWN_WORKER, at, source);
    await logSystem("info", "mqtt", `${result.item.name} picked from ${result.fromShelf} (${result.item.quantity} left)`);
    emitInventory();
    emitEvent(event);
    await onItemPicked(itemId);
  } else if (payload.type === "moved" && typeof payload.toShelf === "string") {
    const result = applyItemMove(itemId, payload.toShelf);
    if (!result.ok) {
      await logSystem("warn", "mqtt", `Rejected move of ${itemId}: ${result.reason}`);
      return;
    }
    const event = await recordItemMoved(result.item, result.fromShelf, undefined, source);
    await logSystem("info", "mqtt", `${result.item.name} moved ${result.fromShelf} -> ${result.item.shelf}`);
    emitInventory();
    emitEvent(event);
  } else {
    await logSystem("warn", "mqtt", `Rejected unknown item event for ${itemId}: ${raw.slice(0, 80)}`);
  }
}

export function startMqttFeed(brokerUrl: string | undefined) {
  const broker = brokerUrl && URL.canParse(brokerUrl) ? new URL(brokerUrl) : null;
  if (!broker?.hostname || (broker.protocol !== "mqtt:" && broker.protocol !== "mqtts:")) {
    throw new Error(`${workerMode} mode requires MQTT_BROKER_URL with an mqtt:// or mqtts:// URL`);
  }

  const client = connect(broker.href, {
    username: process.env.MQTT_USERNAME,
    password: process.env.MQTT_PASSWORD,
    rejectUnauthorized: true,
    resubscribe: false,
  });

  // Pick lists are sent to the worker's device (retained, so a device that connects late still gets them):
  //   warepath/workers/W001/tasks   {"listId":3,"stops":[{"itemId":"001","shelf":"A1","x":2,"y":1}, ...]}
  bus.on("tasks", (tasks) => {
    client.publish(TASKS_TOPIC, JSON.stringify(tasks), { qos: 1, retain: true });
  });

  client.on("connect", () => {
    console.log(`MQTT: connected to ${broker.host}`);
    client.subscribe([WORKER_TOPIC, ITEM_TOPIC], { qos: 1 }, (error, granted) => {
      if (error || !granted?.every((subscription) => subscription.qos < 128)) {
        console.warn("MQTT subscription failed");
      }
    });
  });

  client.on("error", (error) => {
    console.warn("MQTT connection error", (error as NodeJS.ErrnoException).code ?? error.message);
  });

  // Handle messages one at a time, in arrival order.
  let queue: Promise<void> = Promise.resolve();
  client.on("message", (topic, payload) => {
    const [root, kind, id, leaf] = topic.split("/");
    const raw = payload.toString("utf8");
    queue = queue
      .then(async () => {
        if (root !== "warepath" || !id) return;
        if (kind === "workers" && leaf === "location") await handleLocation(id, raw);
        else if (kind === "items" && leaf === "event") await handleItemEvent(id, raw);
      })
      .catch((error) => console.warn("MQTT message handling failed:", error));
  });
}

