import { getInventory, getShelves, statusFor } from "./warehouseService";
import type { WarehouseItem } from "../types";

type StockRow = Pick<WarehouseItem, "id" | "name" | "shelf" | "quantity">;

export interface InventoryImportRow {
  row: number;
  item: StockRow;
  previous: StockRow | null;
  action: "add" | "update" | "unchanged";
}

const MAX_ROWS = 200;

export function previewInventoryImport(input: unknown) {
  const rows: InventoryImportRow[] = [];
  const errors: string[] = [];
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ROWS) {
    return { rows, errors: [`Include 1 to ${MAX_ROWS} inventory rows per import.`], revision: "" };
  }

  const shelves = new Set(getShelves().map((shelf) => shelf.id));
  const inventory = new Map(getInventory().map(({ id, name, shelf, quantity }) => [id.toUpperCase(), { id, name, shelf, quantity }]));
  const seen = new Map<string, number>();

  for (const [index, cells] of input.entries()) {
    const row = index + 2;
    if (Array.isArray(cells) && cells.length === 4 && cells.every((cell) => cell === null || cell === "")) continue;
    if (!Array.isArray(cells) || cells.length !== 4) {
      errors.push(`Row ${row}: expected an item ID, name, shelf, and quantity.`);
      continue;
    }

    const [rawId, rawName, rawShelf, rawQuantity] = cells;
    const id = typeof rawId === "string" ? rawId.trim().toUpperCase() : "";
    const name = typeof rawName === "string" ? rawName.trim() : "";
    const shelf = typeof rawShelf === "string" ? rawShelf.trim().toUpperCase() : "";
    const quantity = typeof rawQuantity === "string" && /^\d+$/.test(rawQuantity.trim())
      ? Number(rawQuantity.trim()) : rawQuantity;
    const priorRow = seen.get(id);
    const problems: string[] = [];
    if (!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(id)) problems.push("enter the item ID as text (letters, numbers, dots, underscores, or hyphens)");
    if (priorRow !== undefined) problems.push(`duplicate item ID ${id}, already on row ${priorRow}`);
    if (id && priorRow === undefined) seen.set(id, row);
    if (!name || name.length > 150 || name.includes("\0")) problems.push("enter an item name of 1 to 150 characters");
    if (!shelves.has(shelf)) problems.push("choose a shelf on the current warehouse map");
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 0 || quantity > 2147483647) {
      problems.push("enter a whole-number quantity from 0 to 2147483647");
    }

    if (problems.length > 0) {
      errors.push(`Row ${row}: ${problems.join(", ")}.`);
      continue;
    }

    const previous = inventory.get(id) ?? null;
    const item = { id: previous?.id ?? id, name, shelf, quantity: quantity as number };
    const action = !previous ? "add"
      : previous.name === name && previous.shelf === shelf && previous.quantity === quantity ? "unchanged" : "update";
    rows.push({ row, item, previous, action });
  }

  if (rows.length === 0 && errors.length === 0) errors.push("The sheet has no inventory rows.");
  const revision = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return { rows, errors, revision };
}

export function materializeImport(rows: InventoryImportRow[]): WarehouseItem[] {
  const lastSeenAt = new Date().toISOString();
  return rows.filter(({ action }) => action !== "unchanged").map(({ item }) => ({
    ...item, status: statusFor(item.quantity), lastSeenAt,
  }));
}
import { createHash } from "node:crypto";
