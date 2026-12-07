import {
  gridWidth,
  gridHeight,
  items,
  shelves,
  startPosition,
} from "../data/warehouse";

import { dijkstra } from "../algorithms/dijkstra";
import { workerMode } from "../config";
import type { Point } from "../types";

const inventory = items.map((item) => ({ ...item }));

let workerPosition: Point | null =
  workerMode === "simulation" ? { ...startPosition } : null;
let pickedCount = 0;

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

export function updatePhysicalPosition({ x, y }: Point): boolean {
  if (
    workerMode !== "physical"
    || !Number.isInteger(x) || !Number.isInteger(y)
    || x < 0 || y < 0 || x >= gridWidth || y >= gridHeight
    || shelves.some((shelf) => shelf.x === x && shelf.y === y)
    || (workerPosition?.x === x && workerPosition.y === y)
  ) {
    return false;
  }

  workerPosition = { x, y };
  return true;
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

  const shelf = shelves.find(
    (s) => s.id === item.shelf
  );

  if (!shelf) return null;

  const destination = {
    x: shelf.id.startsWith("A")
      ? shelf.x + 1
      : shelf.x - 1,
    y: shelf.y,
  };

  const blocked = shelves.map((s) => ({
    x: s.x,
    y: s.y,
  }));

  const path = dijkstra(
    workerPosition,
    destination,
    blocked
  );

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

  item.status =
    item.quantity === 0
      ? "missing"
      : item.quantity <= 5
      ? "low-stock"
      : "available";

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
