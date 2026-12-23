export interface WarehouseItem {
  id: string;
  name: string;
  shelf: string;
  quantity: number;
  status: "available" | "low-stock" | "missing";
  lastSeenAt?: string; // ISO time of the last event about this item
}

export interface Point {
  x: number;
  y: number;
}

export interface Shelf {
  id: string;
  x: number;
  y: number;
}

export type EventType = "worker_moved" | "item_picked" | "item_moved";
export type EventSource = "simulator" | "esp32" | "api";

// One row of movement_events, in the shape the API and dashboard use.
export interface WarehouseEvent {
  id: number;
  type: EventType;
  workerId: string | null;
  itemId: string | null;
  from: { x?: number; y?: number; shelf?: string } | null;
  to: { x?: number; y?: number; shelf?: string } | null;
  source: EventSource;
  at: string; // ISO timestamp
}
