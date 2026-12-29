import {
  gridWidth,
  gridHeight,
  items,
  shelves,
  startPosition,
  blockedCells,
  layout,
} from "../data/warehouse";

import { dijkstra } from "../algorithms/dijkstra";
import { workerMode } from "../config";
import type { Point, WarehouseItem } from "../types";

const inventory = items.map((item) => ({ ...item, lastSeenAt: new Date().toISOString() }));

let workerPosition: Point | null =
  workerMode === "simulation" ? { ...startPosition } : null;
let pickedCount = 0;

export function statusFor(quantity: number): WarehouseItem["status"] {
  return quantity === 0 ? "missing" : quantity <= 5 ? "low-stock" : "available";
}

// The grid cell a worker must stand on to reach a shelf (A = left side, B = right side).
export function accessCell(shelfId: string): Point | null {
  const shelf = shelves.find((s) => s.id === shelfId);
  if (!shelf) return null;
  return shelf.access ?? { x: shelf.id.startsWith("A") ? shelf.x + 1 : shelf.x - 1, y: shelf.y };
}

// Shortest walk between two grid cells, avoiding shelves. Empty if unreachable.
export function gridPath(from: Point, to: Point): Point[] {
  return dijkstra(from, to, blockedCells);
}

export function getInventory() {
  return inventory;
}

export function getItem(id: string) {
  return inventory.find((item) => item.id === id);
}

export function getShelves() {
  return shelves;
}

export function getWorkerPosition() {
  return workerPosition;
}

export function getWorker() {
  return {
    id: "W001",
    name: "Worker 1",
    position: getWorkerPosition(),
    status: "active",
    mode: workerMode,
  };
}

export function isValidCell({ x, y }: Point): boolean {
  return (
    Number.isInteger(x) && Number.isInteger(y)
    && x >= 0 && y >= 0 && x < gridWidth && y < gridHeight
    && (layout ? layout[y][x] <= -2 : !shelves.some((shelf) => shelf.x === x && shelf.y === y))
  );
}

// Used in simulator / physical mode, where the position comes from MQTT.
//   "moved"   -> new valid position stored
//   "same"    -> valid, but the worker has not moved (e.g. a heartbeat)
//   "invalid" -> outside the grid, on a shelf, or not whole numbers
export function updateWorkerLocation(point: Point): "moved" | "same" | "invalid" {
  if (workerMode === "simulation" || !isValidCell(point)) return "invalid";
  if (workerPosition?.x === point.x && workerPosition.y === point.y) return "same";
  workerPosition = { x: point.x, y: point.y };
  return "moved";
}

// Replace stock levels with what the database holds (called once at startup).
export function setInventory(rows: WarehouseItem[]) {
  for (const row of rows) {
    const item = getItem(row.id);
    if (item) Object.assign(item, row, { name: layout ? item.name : row.name });
  }
}

// Restore the original demo data (stock levels and shelves).
export function resetInventory() {
  for (const seed of items) {
    const item = getItem(seed.id);
    if (item) Object.assign(item, seed, { lastSeenAt: new Date().toISOString() });
  }
  pickedCount = 0;
}

type PickResult =
  | { ok: true; item: WarehouseItem; fromShelf: string }
  | { ok: false; reason: string };

// A pick reported over MQTT. The worker must really be standing at the shelf.
export function applyPick(itemId: string): PickResult {
  const item = getItem(itemId);
  if (!item) return { ok: false, reason: `unknown item ${itemId}` };
  if (item.quantity === 0) return { ok: false, reason: `item ${itemId} is out of stock` };

  const cell = accessCell(item.shelf);
  if (!workerPosition || !cell || workerPosition.x !== cell.x || workerPosition.y !== cell.y) {
    return { ok: false, reason: `worker is not at shelf ${item.shelf}` };
  }

  item.quantity -= 1;
  item.status = statusFor(item.quantity);
  item.lastSeenAt = new Date().toISOString();
  pickedCount += 1;
  return { ok: true, item, fromShelf: item.shelf };
}

type MoveResult =
  | { ok: true; item: WarehouseItem; fromShelf: string }
  | { ok: false; reason: string };

export function applyItemMove(itemId: string, toShelf: string): MoveResult {
  const item = getItem(itemId);
  if (!item) return { ok: false, reason: `unknown item ${itemId}` };
  if (!shelves.some((shelf) => shelf.id === toShelf)) {
    return { ok: false, reason: `unknown shelf ${toShelf}` };
  }
  const fromShelf = item.shelf;
  item.shelf = toShelf;
  item.lastSeenAt = new Date().toISOString();
  return { ok: true, item, fromShelf };
}

export function getStats() {
  return {
    totalStock: inventory.reduce(
      (total, item) => total + item.quantity,
      0
    ),

    totalProducts: inventory.length,

    lowStock: inventory.filter(
      (item) => item.status === "low-stock"
    ).length,

    pickedCount,
  };
}

export function calculateRoute(itemId: string) {
  const item = getItem(itemId);

  if (!workerPosition || !item || item.quantity === 0) {
    return null;
  }

  const destination = accessCell(item.shelf);

  if (!destination) return null;

  const path = gridPath(workerPosition, destination);

  if (path.length === 0) return null;

  return {
    item,
    algorithm: "Dijkstra",
    start: workerPosition,
    destination,
    path,
    distance: path.length - 1,
  };
}

export function collectItem(itemId: string) {
  const route = calculateRoute(itemId);

  if (!route) return null;

  const item = getItem(itemId);

  if (!item || item.quantity === 0) {
    return null;
  }

  item.quantity -= 1;

  item.status = statusFor(item.quantity);
  item.lastSeenAt = new Date().toISOString();

  if (workerMode === "simulation") {
    workerPosition = { ...route.destination };
  }

  pickedCount += 1;

  return {
    message: `${item.name} collected successfully`,
    item,
    workerPosition,
    stats: getStats(),
  };
}

export function resetWorker() {
  if (workerMode === "simulation") {
    workerPosition = { ...startPosition };
  }

  return {
    message: workerMode === "simulation"
      ? "Worker position reset"
      : "Route cleared. Worker position comes from the location feed.",
    workerPosition,
  };
}

export function applyInventoryImport(rows: WarehouseItem[]) {
  for (const row of rows) {
    const existing = getItem(row.id);
    if (existing) Object.assign(existing, row);
    else inventory.push({ ...row, lastSeenAt: row.lastSeenAt ?? new Date().toISOString() });
  }
}
