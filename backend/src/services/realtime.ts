import { EventEmitter } from "node:events";
import type { WarehouseEvent } from "../types";

// A tiny internal "message bus". Services publish here; index.ts forwards to Socket.IO.
// This keeps the routes and MQTT code free of any Socket.IO details.
export const bus = new EventEmitter();

export const emitWorker = () => bus.emit("worker");
export const emitInventory = () => bus.emit("inventory");
export const emitEvent = (event: WarehouseEvent) => bus.emit("event", event);
