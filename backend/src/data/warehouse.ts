import type { WarehouseItem, Shelf } from "../types";

export const gridWidth = 7;
export const gridHeight = 9;

export const items: WarehouseItem[] = [
  { id: "001", name: "Motor", shelf: "A1", quantity: 25, status: "available" },
  { id: "002", name: "Bearing", shelf: "A2", quantity: 40, status: "available" },
  { id: "003", name: "Cable", shelf: "A3", quantity: 12, status: "available" },
  { id: "004", name: "Sensor", shelf: "B1", quantity: 8, status: "available" },
  { id: "005", name: "Valve", shelf: "B2", quantity: 3, status: "low-stock" },
  { id: "006", name: "Pump", shelf: "B3", quantity: 15, status: "available" },
];

export const shelves: Shelf[] = [
  ...Array.from({ length: 6 }, (_, i) => ({
    id: `A${i + 1}`,
    x: 1,
    y: i + 1,
  })),
  ...Array.from({ length: 6 }, (_, i) => ({
    id: `B${i + 1}`,
    x: 5,
    y: i + 1,
  })),
];

export const startPosition = { x: 3, y: 7 };
