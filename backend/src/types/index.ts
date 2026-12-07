export interface WarehouseItem {
  id: string;
  name: string;
  shelf: string;
  quantity: number;
  status: "available" | "low-stock" | "missing";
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