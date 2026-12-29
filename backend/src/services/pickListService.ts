import { startPosition } from "../data/warehouse";
import { query, transaction } from "../db";
import type { Point } from "../types";
import { bus } from "./realtime";
import {
  accessCell, getInventory, getItem, getWorkerPosition, gridPath,
} from "./warehouseService";

// A pick list = several items to collect in one trip. The optimizer chooses the
// order of the stops so the worker walks the shortest total distance.

export type Status = "pending" | "in_progress" | "done";

export class PickListError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface Task {
  id: number;
  itemId: string;
  stopOrder: number;
  status: Status;
  completedAt: string | null;
}

interface PickList {
  id: number;
  workerId: string;
  status: Status;
  naiveDistance: number;
  optimizedDistance: number;
  createdAt: string;
  tasks: Task[]; // always sorted by stopOrder
}

const WORKER_ID = "W001";
const MAX_ITEMS = 12;
const EXACT_LIMIT = 8; // up to 8 stops: try every order. More: nearest-neighbour.

const lists: PickList[] = [];
let memoryId = 0;

// ---------------------------------------------------------------- distances

const walkCache = new Map<string, number>();

// Walking distance in grid steps (Infinity if there is no way).
function walk(a: Point, b: Point): number {
  const key = `${a.x},${a.y}>${b.x},${b.y}`;
  let distance = walkCache.get(key);
  if (distance === undefined) {
    const path = gridPath(a, b);
    distance = path.length > 0 ? path.length - 1 : Infinity;
    walkCache.set(key, distance);
  }
  return distance;
}

// d[i][j] = distance between node i and node j. Node 0 is the start.
function distanceMatrix(start: Point, stops: Point[]): number[][] {
  const nodes = [start, ...stops];
  return nodes.map((a, i) => nodes.map((b, j) => (i === j ? 0 : walk(a, b))));
}

function tourLength(d: number[][], order: number[]): number {
  let total = 0;
  let previous = 0;
  for (const stop of order) {
    total += d[previous][stop];
    previous = stop;
  }
  return total;
}

// Best order to visit stops 1..n (node 0 = start, no return trip).
export function optimizeOrder(d: number[][]): number[] {
  const n = d.length - 1;
  if (n <= 0) return [];

  if (n <= EXACT_LIMIT) {
    let best = Infinity;
    let bestOrder: number[] = [];
    const used = new Array<boolean>(n + 1).fill(false);
    const current: number[] = [];

    const search = (previous: number, total: number) => {
      if (total >= best) return; // already worse than the best found
      if (current.length === n) {
        best = total;
        bestOrder = [...current];
        return;
      }
      for (let stop = 1; stop <= n; stop++) {
        if (used[stop]) continue;
        used[stop] = true;
        current.push(stop);
        search(stop, total + d[previous][stop]);
        current.pop();
        used[stop] = false;
      }
    };
    search(0, 0);
    return bestOrder;
  }

  // Many stops: always walk to the nearest unvisited one.
  const order: number[] = [];
  const left = new Set(Array.from({ length: n }, (_, i) => i + 1));
  let previous = 0;
  while (left.size > 0) {
    let nearest = -1;
    for (const stop of left) {
      if (nearest === -1 || d[previous][stop] < d[previous][nearest]) nearest = stop;
    }
    order.push(nearest);
    left.delete(nearest);
    previous = nearest;
  }
  return order;
}

// ------------------------------------------------------------------ views

function stopCell(itemId: string): Point | null {
  const item = getItem(itemId);
  return item ? accessCell(item.shelf) : null;
}

function toView(list: PickList) {
  const open = list.tasks.filter((task) => task.status !== "done");
  const worker = getWorkerPosition();

  // The route still to walk: from where the worker is now, through the open stops in order.
  const path: Point[] = [];
  if (worker && list.status !== "done") {
    let from = worker;
    for (const task of open) {
      const cell = stopCell(task.itemId);
      const segment = cell ? gridPath(from, cell) : [];
      if (segment.length === 0) break;
      path.push(...(path.length === 0 ? segment : segment.slice(1)));
      from = cell!;
    }
  }

  const saved = list.naiveDistance - list.optimizedDistance;
  return {
    id: list.id,
    workerId: list.workerId,
    status: list.status,
    createdAt: list.createdAt,
    naiveDistance: list.naiveDistance,
    optimizedDistance: list.optimizedDistance,
    savedDistance: saved,
    savedPercent: list.naiveDistance > 0 ? Math.round((saved / list.naiveDistance) * 1000) / 10 : 0,
    remainingDistance: Math.max(path.length - 1, 0),
    progress: { done: list.tasks.length - open.length, total: list.tasks.length },
    stops: list.tasks.map((task) => {
      const item = getItem(task.itemId);
      const cell = stopCell(task.itemId);
      return {
        id: task.id,
        order: task.stopOrder,
        itemId: task.itemId,
        itemName: item?.name ?? task.itemId,
        shelf: item?.shelf ?? "?",
        x: cell?.x ?? null,
        y: cell?.y ?? null,
        status: task.status,
        completedAt: task.completedAt,
      };
    }),
    path,
  };
}

export type PickListView = ReturnType<typeof toView>;

export function listPickLists(limit = 10): PickListView[] {
  return [...lists].sort((a, b) => b.id - a.id).slice(0, limit).map(toView);
}

export function getPickList(id: number): PickListView {
  return toView(find(id));
}

function find(id: number): PickList {
  const list = lists.find((candidate) => candidate.id === id);
  if (!list) throw new PickListError(404, "Pick list not found");
  return list;
}

const announce = () => bus.emit("picklist");

// The device (simulator or handheld) is told its stops over MQTT.
function publishTasks(list: PickList | null) {
  const stops = (list?.tasks ?? [])
    .filter((task) => task.status !== "done")
    .map((task) => {
      const item = getItem(task.itemId);
      const cell = stopCell(task.itemId);
      return { itemId: task.itemId, shelf: item?.shelf, x: cell?.x, y: cell?.y };
    });
  bus.emit("tasks", { listId: list?.id ?? null, stops });
}

// ------------------------------------------------------------- task status

// In an active list exactly one task is "in progress": the next stop still to do.
function syncTasks(list: PickList): Task[] {
  const changed: Task[] = [];
  const next = list.status === "in_progress"
    ? list.tasks.find((task) => task.status !== "done")
    : undefined;
  for (const task of list.tasks) {
    if (task.status === "done") continue;
    const wanted: Status = task === next ? "in_progress" : "pending";
    if (task.status !== wanted) {
      task.status = wanted;
      changed.push(task);
    }
  }
  return changed;
}

async function saveTasks(tasks: Task[]) {
  if (tasks.length === 0) return;
  await transaction(async (client) => {
    for (const task of tasks) {
      await client.query(
        "UPDATE pick_tasks SET status=$2, completed_at=$3 WHERE id=$1",
        [task.id, task.status, task.completedAt]
      );
    }
  });
}

const saveListStatus = (list: PickList) =>
  query("UPDATE pick_lists SET status=$2 WHERE id=$1", [list.id, list.status]);

// ----------------------------------------------------------------- actions

export async function createPickList(itemIds: unknown): Promise<PickListView> {
  if (!Array.isArray(itemIds) || itemIds.length === 0 || itemIds.some((id) => typeof id !== "string")) {
    throw new PickListError(400, "Choose at least one item");
  }
  const ids = itemIds as string[];
  if (ids.length > MAX_ITEMS) throw new PickListError(400, `A pick list can have at most ${MAX_ITEMS} items`);
  if (new Set(ids).size !== ids.length) throw new PickListError(400, "An item can only appear once");

  for (const id of ids) {
    const item = getItem(id);
    if (!item) throw new PickListError(400, `Unknown item ${id}`);
    if (item.quantity === 0) throw new PickListError(400, `${item.name} is out of stock`);
  }

  const start = getWorkerPosition();
  if (!start) throw new PickListError(409, "Waiting for the first worker location");

  const cells = ids.map((id) => stopCell(id)!);
  const d = distanceMatrix(start, cells);
  if (d.some((row) => row.some((value) => value === Infinity))) {
    throw new PickListError(400, "One of the items cannot be reached");
  }

  const naive = tourLength(d, ids.map((_, i) => i + 1)); // in the order the user chose
  const order = optimizeOrder(d);
  const optimized = tourLength(d, order);

  const list: PickList = {
    id: ++memoryId,
    workerId: WORKER_ID,
    status: "pending",
    naiveDistance: naive,
    optimizedDistance: optimized,
    createdAt: new Date().toISOString(),
    tasks: order.map((stop, index) => ({
      id: 0,
      itemId: ids[stop - 1],
      stopOrder: index + 1,
      status: "pending" as Status,
      completedAt: null,
    })),
  };

  await transaction(async (client) => {
    const created = await client.query(
      `INSERT INTO pick_lists (worker_id, status, naive_distance, optimized_distance)
       VALUES ($1,'pending',$2,$3) RETURNING id, created_at`,
      [WORKER_ID, naive, optimized]
    );
    list.id = Number(created.rows[0].id);
    list.createdAt = new Date(created.rows[0].created_at).toISOString();
    for (const task of list.tasks) {
      const row = await client.query(
        `INSERT INTO pick_tasks (pick_list_id, item_id, quantity, stop_order, status)
         VALUES ($1,$2,1,$3,'pending') RETURNING id`,
        [list.id, task.itemId, task.stopOrder]
      );
      task.id = Number(row.rows[0].id);
    }
  });
  memoryId = Math.max(memoryId, list.id);
  list.tasks.forEach((task, i) => { if (task.id === 0) task.id = list.id * 100 + i; });

  lists.push(list);
  announce();
  return toView(list);
}

export async function startPickList(id: number): Promise<PickListView> {
  const list = find(id);
  if (list.status !== "pending") throw new PickListError(409, "This pick list was already started");
  const active = lists.find((other) => other.status === "in_progress");
  if (active) throw new PickListError(409, `Pick list #${active.id} is already in progress`);

  list.status = "in_progress";
  await saveListStatus(list);
  await saveTasks(syncTasks(list));
  publishTasks(list);
  announce();
  return toView(list);
}

export async function deletePickList(id: number): Promise<void> {
  const list = find(id);
  lists.splice(lists.indexOf(list), 1);
  await query("DELETE FROM pick_lists WHERE id=$1", [id]);
  if (list.status === "in_progress") publishTasks(null);
  announce();
}

// Called after any accepted pick (MQTT or the dashboard button).
export async function onItemPicked(itemId: string): Promise<void> {
  const list = lists.find(
    (candidate) =>
      candidate.status === "in_progress"
      && candidate.tasks.some((task) => task.itemId === itemId && task.status !== "done")
  );
  if (!list) return;

  const task = list.tasks.find((candidate) => candidate.itemId === itemId && candidate.status !== "done")!;
  task.status = "done";
  task.completedAt = new Date().toISOString();

  const finished = list.tasks.every((candidate) => candidate.status === "done");
  if (finished) list.status = "done";

  const changed = [task, ...syncTasks(list)];
  await saveTasks(changed);
  if (finished) {
    await saveListStatus(list);
    publishTasks(null);
  }
  announce();
}

// Lists survive a backend restart when the database is available.
export async function loadPickLists(): Promise<void> {
  const result = await query(
    `SELECT l.id, l.worker_id, l.status, l.naive_distance, l.optimized_distance, l.created_at,
            t.id AS task_id, t.item_id, t.stop_order, t.status AS task_status, t.completed_at
       FROM pick_lists l
       LEFT JOIN pick_tasks t ON t.pick_list_id = l.id
      WHERE l.id IN (SELECT id FROM pick_lists ORDER BY id DESC LIMIT 20)
      ORDER BY l.id, t.stop_order`
  );
  if (!result) return;

  lists.length = 0;
  const byId = new Map<number, PickList>();
  for (const row of result.rows) {
    const id = Number(row.id);
    let list = byId.get(id);
    if (!list) {
      list = {
        id,
        workerId: row.worker_id ?? WORKER_ID,
        status: row.status,
        naiveDistance: row.naive_distance ?? 0,
        optimizedDistance: row.optimized_distance ?? 0,
        createdAt: new Date(row.created_at).toISOString(),
        tasks: [],
      };
      byId.set(id, list);
      lists.push(list);
    }
    if (row.task_id !== null) {
      list.tasks.push({
        id: Number(row.task_id),
        itemId: row.item_id,
        stopOrder: row.stop_order ?? list.tasks.length + 1,
        status: row.task_status,
        completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
      });
    }
  }
  memoryId = Math.max(0, ...lists.map((list) => list.id));
  // Lists from another warehouse layout may contain SKUs outside the active inventory.
  for (let index = lists.length - 1; index >= 0; index--) {
    if (lists[index].tasks.some((task) => !getItem(task.itemId))) lists.splice(index, 1);
  }
}

// Keep the dashboard route fresh while a list is being picked.
bus.on("worker", () => {
  if (lists.some((list) => list.status === "in_progress")) announce();
});

// ---------------------------------------------------------------- benchmark

// How much shorter is the optimized order than the order items were listed in?
// Random lists, always starting from the warehouse start point.
export function benchmark(requestedSize: number, requestedRuns: number) {
  const pool = getInventory().filter((item) => item.quantity > 0);
  if (pool.length < 2) throw new PickListError(409, "Need at least two items in stock");
  const size = Math.min(Math.max(Math.round(requestedSize) || 4, 2), Math.min(pool.length, EXACT_LIMIT));
  const runs = Math.min(Math.max(Math.round(requestedRuns) || 200, 1), 2000);

  let naiveTotal = 0;
  let optimizedTotal = 0;
  let percentTotal = 0;
  let best = 0;
  let worst = 100;

  for (let run = 0; run < runs; run++) {
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const chosen = shuffled.slice(0, size);
    const d = distanceMatrix(startPosition, chosen.map((item) => accessCell(item.shelf)!));
    const naive = tourLength(d, chosen.map((_, i) => i + 1));
    const optimized = tourLength(d, optimizeOrder(d));
    const percent = naive > 0 ? ((naive - optimized) / naive) * 100 : 0;

    naiveTotal += naive;
    optimizedTotal += optimized;
    percentTotal += percent;
    best = Math.max(best, percent);
    worst = Math.min(worst, percent);
  }

  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    runs,
    itemsPerList: size,
    averageListedDistance: round(naiveTotal / runs),
    averageOptimizedDistance: round(optimizedTotal / runs),
    averageSavedPercent: round(percentTotal / runs),
    bestSavedPercent: round(best),
    worstSavedPercent: round(worst),
  };
}
