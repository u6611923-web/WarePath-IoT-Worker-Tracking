import type { PoolClient } from "pg";
import { isDbReady, query, transaction } from "../db";
import type { EventSource, EventType, Point, Shelf, WarehouseEvent, WarehouseItem } from "../types";

// Everything that reads or writes the database lives here.
// Each function also works when the database is down (it just skips the saving).

interface NewEvent {
  type: EventType;
  workerId?: string;
  itemId?: string;
  from?: { x?: number; y?: number; shelf?: string };
  to?: { x?: number; y?: number; shelf?: string };
  source: EventSource;
}

// The last events are also kept in memory so the dashboard still has a feed without a database.
const recent: WarehouseEvent[] = [];
let memoryId = 0;

async function store(
  input: NewEvent,
  alsoUpdate?: (client: PoolClient) => Promise<void>
): Promise<WarehouseEvent> {
  let id = ++memoryId;
  let at = new Date().toISOString();

  await transaction(async (client) => {
    const result = await client.query(
      `INSERT INTO movement_events
         (event_type, worker_id, item_id, from_x, from_y, from_shelf, to_x, to_y, to_shelf, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, occurred_at`,
      [
        input.type, input.workerId ?? null, input.itemId ?? null,
        input.from?.x ?? null, input.from?.y ?? null, input.from?.shelf ?? null,
        input.to?.x ?? null, input.to?.y ?? null, input.to?.shelf ?? null,
        input.source,
      ]
    );
    id = Number(result.rows[0].id);
    at = new Date(result.rows[0].occurred_at).toISOString();
    if (alsoUpdate) await alsoUpdate(client);
  });

  const event: WarehouseEvent = {
    id,
    type: input.type,
    workerId: input.workerId ?? null,
    itemId: input.itemId ?? null,
    from: input.from ?? null,
    to: input.to ?? null,
    source: input.source,
    at,
  };
  recent.unshift(event);
  recent.length = Math.min(recent.length, 50);
  return event;
}

export function recordWorkerMoved(
  workerId: string, from: Point | null, to: Point, source: EventSource
) {
  return store(
    { type: "worker_moved", workerId, from: from ?? undefined, to, source },
    async (client) => {
      await client.query(
        "UPDATE workers SET x=$2, y=$3, last_seen_at=now() WHERE id=$1",
        [workerId, to.x, to.y]
      );
    }
  );
}

// Worker reported the same position again (e.g. the ESP32 heartbeat): just refresh "last seen".
export async function touchWorker(workerId: string) {
  await query("UPDATE workers SET last_seen_at=now() WHERE id=$1", [workerId]);
}

export function recordPick(
  item: WarehouseItem, fromShelf: string, workerId: string, at: Point | null, source: EventSource
) {
  return store(
    {
      type: "item_picked", workerId, itemId: item.id,
      from: { shelf: fromShelf }, to: at ? { x: at.x, y: at.y } : undefined, source,
    },
    async (client) => {
      await client.query(
        "UPDATE items SET quantity=$2, status=$3, last_seen_at=now() WHERE id=$1",
        [item.id, item.quantity, item.status]
      );
    }
  );
}

export function recordItemMoved(
  item: WarehouseItem, fromShelf: string, workerId: string | undefined, source: EventSource
) {
  return store(
    {
      type: "item_moved", workerId, itemId: item.id,
      from: { shelf: fromShelf }, to: { shelf: item.shelf }, source,
    },
    async (client) => {
      await client.query(
        "UPDATE items SET shelf_id=$2, last_seen_at=now() WHERE id=$1",
        [item.id, item.shelf]
      );
    }
  );
}

export async function saveInventory(inventory: WarehouseItem[]) {
  await transaction(async (client) => {
    for (const item of inventory) {
      await client.query(
        "UPDATE items SET shelf_id=$2, quantity=$3, status=$4, last_seen_at=now() WHERE id=$1",
        [item.id, item.shelf, item.quantity, item.status]
      );
    }
  });
}

export async function loadInventory(): Promise<WarehouseItem[] | null> {
  const result = await query("SELECT id, name, shelf_id, quantity, status, last_seen_at FROM items ORDER BY id");
  if (!result) return null;
  return result.rows.map((row) => ({
    id: row.id, name: row.name, shelf: row.shelf_id,
    quantity: row.quantity, status: row.status,
    lastSeenAt: new Date(row.last_seen_at).toISOString(),
  }));
}

export function seedInventory(inventory: WarehouseItem[], shelves: Shelf[]) {
  return transaction(async (client) => {
    for (const shelf of shelves) {
      await client.query(
        "INSERT INTO shelves (id, x, y) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING",
        [shelf.id, shelf.x, shelf.y],
      );
    }
    for (const item of inventory) {
      await client.query(
        `INSERT INTO items (id, name, shelf_id, quantity, status)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
        [item.id, item.name, item.shelf, item.quantity, item.status],
      );
    }
  });
}

export async function logSystem(level: "info" | "warn" | "error", source: string, message: string) {
  const print = level === "info" ? console.log : level === "warn" ? console.warn : console.error;
  print(`[${source}] ${message}`);
  await query("INSERT INTO system_logs (level, source, message) VALUES ($1,$2,$3)", [level, source, message]);
}

function rowToEvent(row: Record<string, unknown>): WarehouseEvent {
  const place = (x: unknown, y: unknown, shelf: unknown) => {
    const out: { x?: number; y?: number; shelf?: string } = {};
    if (x !== null && y !== null) { out.x = Number(x); out.y = Number(y); }
    if (shelf !== null) out.shelf = String(shelf);
    return Object.keys(out).length ? out : null;
  };
  return {
    id: Number(row.id),
    type: row.event_type as EventType,
    workerId: (row.worker_id as string) ?? null,
    itemId: (row.item_id as string) ?? null,
    from: place(row.from_x, row.from_y, row.from_shelf),
    to: place(row.to_x, row.to_y, row.to_shelf),
    source: row.source as EventSource,
    at: new Date(row.occurred_at as string).toISOString(),
  };
}

export async function recentEvents(limit: number): Promise<WarehouseEvent[]> {
  const result = await query(
    "SELECT * FROM movement_events ORDER BY id DESC LIMIT $1", [limit]
  );
  return result ? result.rows.map(rowToEvent) : recent.slice(0, limit);
}

export async function itemHistory(itemId: string, limit: number): Promise<WarehouseEvent[]> {
  const result = await query(
    "SELECT * FROM movement_events WHERE item_id=$1 ORDER BY id DESC LIMIT $2", [itemId, limit]
  );
  return result
    ? result.rows.map(rowToEvent)
    : recent.filter((event) => event.itemId === itemId).slice(0, limit);
}

export { isDbReady };
