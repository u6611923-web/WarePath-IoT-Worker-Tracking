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

export interface LiveEvent {
  id: number;
  type: "worker_moved" | "item_picked" | "item_moved";
  workerId: string | null;
  itemId: string | null;
  from: { x?: number; y?: number; shelf?: string } | null;
  to: { x?: number; y?: number; shelf?: string } | null;
  source: "simulator" | "esp32" | "api";
  at: string;
}
