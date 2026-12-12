import { io } from "socket.io-client";
import type {
  WarehouseItem,
  Point,
  Shelf,
  LiveEvent,
} from "../types";

const API_URL =
  import.meta.env.VITE_API_URL ||
  "http://localhost:3000/api";

export interface WarehouseStats {
  totalStock: number;
  totalProducts: number;
  lowStock: number;
  pickedCount: number;
}

// simulation = built-in demo; simulator = Python simulator over MQTT; physical = ESP32 over MQTT
export type WorkerMode = "simulation" | "simulator" | "physical";

export interface Worker {
  id: string;
  name: string;
  position: Point | null;
  status: string;
  mode: WorkerMode;
}

export interface RouteResult {
  item: WarehouseItem;
  algorithm: string;
  start: Point;
  destination: Point;
  path: Point[];
  distance: number;
}

export interface CollectResult {
  message: string;
  item: WarehouseItem;
  workerPosition: Point | null;
  stats: WarehouseStats;
}

export interface ResetResult {
  message: string;
  workerPosition: Point | null;
}

export interface LiveHandlers {
  onWorker: (worker: Worker) => void;
  onInventory: (update: { inventory: WarehouseItem[]; stats: WarehouseStats }) => void;
  onEvent: (event: LiveEvent) => void;
}

// Live updates pushed by the backend over Socket.IO (no page refresh needed).
export function subscribeToLive({ onWorker, onInventory, onEvent }: LiveHandlers) {
  const server = new URL(API_URL, window.location.href).origin;
  const socket = io(server, { autoConnect: false });
  socket.on("worker:location", onWorker);
  socket.on("inventory:update", onInventory);
  socket.on("event:new", onEvent);
  socket.connect();

  return () => {
    socket.off("worker:location", onWorker);
    socket.off("inventory:update", onInventory);
    socket.off("event:new", onEvent);
    socket.disconnect();
  };
}

async function request<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(
    `${API_URL}${endpoint}`,
    options
  );

  if (!response.ok) {
    const data = await response.json().catch(() => null);

    throw new Error(
      data?.error ||
      `Request failed: ${response.status}`
    );
  }

  return response.json();
}

export const api = {
  getInventory() {
    return request<WarehouseItem[]>("/inventory");
  },

  getStats() {
    return request<WarehouseStats>("/inventory/stats");
  },

  getWorker() {
    return request<Worker>("/workers");
  },

  getShelves() {
    return request<Shelf[]>("/routes/shelves");
  },

  getRoute(itemId: string) {
    return request<RouteResult>(
      `/routes/${encodeURIComponent(itemId)}`
    );
  },

  collectItem(itemId: string) {
    return request<CollectResult>(
      `/inventory/${encodeURIComponent(itemId)}/collect`,
      {
        method: "POST",
      }
    );
  },

  resetWorker() {
    return request<ResetResult>("/workers/reset", {
      method: "POST",
    });
  },

  getEvents(limit = 15) {
    return request<LiveEvent[]>(`/events?limit=${limit}`);
  },

  checkHealth() {
    return request<{
      status: string;
      timestamp: string;
    }>("/health");
  },
};
