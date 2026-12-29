import { workerMode } from "../config";
import type { Point, WarehouseItem, Shelf } from "../types";
import { wepaCells, wepaStock } from "./wepa";

const layoutSetting = process.env.WAREPATH_LAYOUT;
const useWepa = layoutSetting === "wepa" || (!layoutSetting && workerMode === "simulator");
export const layout = useWepa ? wepaCells : null;
export const gridWidth = layout?.[0].length ?? 7;
export const gridHeight = layout?.length ?? 9;
export const startPosition = layout ? { x: 0, y: 1 } : { x: 3, y: 7 };

const demoItems: WarehouseItem[] = [
  { id: "001", name: "Motor", shelf: "A1", quantity: 25, status: "available" },
  { id: "002", name: "Bearing", shelf: "A2", quantity: 40, status: "available" },
  { id: "003", name: "Cable", shelf: "A3", quantity: 12, status: "available" },
  { id: "004", name: "Sensor", shelf: "B1", quantity: 8, status: "available" },
  { id: "005", name: "Valve", shelf: "B2", quantity: 3, status: "low-stock" },
  { id: "006", name: "Pump", shelf: "B3", quantity: 15, status: "available" },
];

const demoShelves: Shelf[] = [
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

const neighbors = ({ x, y }: Point): Point[] => [
  { x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 },
];
const key = ({ x, y }: Point) => y * gridWidth + x;
const walkable = ({ x, y }: Point) => (layout?.[y]?.[x] ?? 0) <= -2;
const reachable = new Set([key(startPosition)]);
const queue = layout ? [startPosition] : [];
for (let index = 0; index < queue.length; index++) {
  for (const point of neighbors(queue[index])) {
    if (walkable(point) && !reachable.has(key(point))) {
      reachable.add(key(point));
      queue.push(point);
    }
  }
}

const storage = (layout ?? []).flatMap((row, y) => row.flatMap((value, x) => {
  if (value !== 0 || demoShelves.some((shelf) => shelf.x === x && shelf.y === y)) return [];
  const access = neighbors({ x, y }).find((point) => walkable(point) && reachable.has(key(point)));
  return access ? [{ x, y, access }] : [];
}));
const stock = Object.entries(wepaStock);
// The benchmark publishes numeric SKUs, so these are illustrative product labels.
const demoPaperProducts = [
  "Kitchen Paper Towels", "Toilet Tissue Rolls", "Facial Tissues", "Dinner Napkins",
  "Jumbo Toilet Rolls", "Folded Hand Towels", "Centerfeed Paper Rolls", "Cocktail Napkins",
  "Shop Paper Towels", "Pocket Tissues", "Bathroom Tissue Rolls", "Guest Hand Towels",
  "Dispenser Paper Rolls", "Recycled Kitchen Towels", "Lunch Napkins", "Jumbo Hand Towel Rolls",
];

function wepaDemoName(sku: string) {
  const index = Number(sku) - 1;
  const description = demoPaperProducts[index % demoPaperProducts.length];
  return `${description} · Variant ${Math.floor(index / demoPaperProducts.length) + 1}`;
}

// The source gives totals per SKU. Assign representative reachable pickup bays.
const wepaShelves = layout ? stock.map(([sku], index) => {
  const { x, y, access } = storage[Math.floor(index * storage.length / stock.length)];
  return { id: `WEPA-${sku}`, x, y, access };
}) : [];

export const shelves: (Shelf & { access?: Point })[] = layout ? wepaShelves : demoShelves;
export const items: WarehouseItem[] = layout ? stock.map(([sku, quantity]) => ({
  id: `WEPA-${sku}`, name: wepaDemoName(sku), shelf: `WEPA-${sku}`, quantity,
  status: quantity === 0 ? "missing" : quantity <= 5 ? "low-stock" : "available",
})) : demoItems;
export const blockedCells = layout
  ? layout.flatMap((row, y) => row.flatMap((value, x) => value >= -1 ? [{ x, y }] : []))
  : shelves.map(({ x, y }) => ({ x, y }));
