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

export interface Account {
  id: number;
  name: string;
  email: string;
  role: "admin" | "worker";
}

export interface Administration {
  workers: {
    id: number;
    name: string;
    email: string;
    phone: string;
    trackerId: string | null;
    signedIn: boolean;
    lastLocationAt: string | null;
  }[];
  activity: {
    id: number;
    workerName: string | null;
    trackerId: string;
    x: number;
    y: number;
    reportedAt: string;
  }[];
}

export interface InventoryImportItem {
  id: string;
  name: string;
  shelf: string;
  quantity: number;
}

export interface InventoryImportRow {
  row: number;
  item: InventoryImportItem;
  previous: InventoryImportItem | null;
  action: "add" | "update" | "unchanged";
}

export interface InventoryImportPreview {
  rows: InventoryImportRow[];
  errors: string[];
  revision: string;
  persistent: boolean;
}

export interface InventoryImportResult {
  added: number;
  updated: number;
  inventory: WarehouseItem[];
}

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

export type TaskStatus = "pending" | "in_progress" | "done";

export interface PickStop {
  id: number;
  order: number;
  itemId: string;
  itemName: string;
  shelf: string;
  x: number | null;
  y: number | null;
  status: TaskStatus;
  completedAt: string | null;
}

export interface PickList {
  id: number;
  workerId: string;
  status: TaskStatus;
  createdAt: string;
  naiveDistance: number;
  optimizedDistance: number;
  savedDistance: number;
  savedPercent: number;
  remainingDistance: number;
  progress: { done: number; total: number };
  stops: PickStop[];
  path: Point[];
}

export interface BenchmarkResult {
  runs: number;
  itemsPerList: number;
  averageListedDistance: number;
  averageOptimizedDistance: number;
  averageSavedPercent: number;
  bestSavedPercent: number;
  worstSavedPercent: number;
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
  onPickLists?: (lists: PickList[]) => void;
}

// Live updates pushed by the backend over Socket.IO (no page refresh needed).
export function subscribeToLive({ onWorker, onInventory, onEvent, onPickLists }: LiveHandlers) {
  const server = new URL(API_URL, window.location.href).origin;
  const socket = io(server, { autoConnect: false, withCredentials: true });
  socket.on("worker:location", onWorker);
  socket.on("inventory:update", onInventory);
  socket.on("event:new", onEvent);
  if (onPickLists) socket.on("picklist:update", onPickLists);
  socket.connect();

  return () => {
    socket.off("worker:location", onWorker);
    socket.off("inventory:update", onInventory);
    socket.off("event:new", onEvent);
    if (onPickLists) socket.off("picklist:update", onPickLists);
    socket.disconnect();
  };
}

async function request<T>(
  endpoint: string,
  options?: RequestInit
): Promise<T> {
  const response = await fetch(
    `${API_URL}${endpoint}`,
    { ...options, credentials: "include" }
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
  session() {
    return request<{ account: Account | null }>("/auth/me");
  },

  signIn(email: string, password: string) {
    return accountRequest("/auth/login", "POST", { email, password });
  },

  register(name: string, email: string, password: string) {
    return accountRequest("/auth/register", "POST", { name, email, password });
  },

  signOut() {
    return request<{ account: null }>("/auth/logout", { method: "POST" });
  },

  administration() {
    return request<Administration>("/auth/admin");
  },

  assignTracker(id: number, trackerId: string | null) {
    return request<Administration>(`/auth/admin/workers/${id}/tracker`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackerId }),
    });
  },

  addWorker(name: string, email: string, password: string, phone: string) {
    return request<Administration>("/auth/admin/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, phone }),
    });
  },

  updateWorker(id: number, name: string, email: string, phone: string) {
    return request<Administration>(`/auth/admin/workers/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, phone }),
    });
  },

  removeWorker(id: number) {
    return request<Administration>(`/auth/admin/workers/${id}/remove`, { method: "POST" });
  },

  profile() {
    return request<Profile>("/auth/profile");
  },

  savePhone(phone: string) {
    return request<Profile>("/auth/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
  },

  changePassword(current: string, next: string) {
    return request<{ ok: boolean }>("/auth/password", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current, next }),
    });
  },

  previewInventoryImport(rows: unknown[][]) {
    return request<InventoryImportPreview>("/inventory/import/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows }),
    });
  },

  importInventory(rows: unknown[][], revision: string) {
    return request<InventoryImportResult>("/inventory/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows, revision }),
    });
  },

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

  getLayout() {
    return request<{ cells: number[][] | null; start: Point }>("/routes/layout");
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

  getItemHistory(itemId: string, limit = 20) {
    return request<LiveEvent[]>(
      `/inventory/${encodeURIComponent(itemId)}/history?limit=${limit}`
    );
  },

  getPickLists() {
    return request<PickList[]>("/pick-lists");
  },

  createPickList(itemIds: string[]) {
    return request<PickList>("/pick-lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemIds }),
    });
  },

  startPickList(id: number) {
    return request<PickList>(`/pick-lists/${id}/start`, { method: "POST" });
  },

  async deletePickList(id: number) {
    const response = await fetch(`${API_URL}/pick-lists/${id}`, { method: "DELETE" });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error || `Request failed: ${response.status}`);
    }
  },

  getBenchmark(size: number, runs: number) {
    return request<BenchmarkResult>(`/pick-lists/benchmark?size=${size}&runs=${runs}`);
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

function accountRequest(endpoint: string, method: "POST", body: object) {
  return request<{ account: Account }>(endpoint, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export interface Profile extends Account {
  phone: string;
}
