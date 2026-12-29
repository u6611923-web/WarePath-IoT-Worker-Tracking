import { previewInventoryImport, commitInventoryImport } from "../services/inventoryImport";
import { isDbReady } from "../db";
import { Router } from "express";
import { adminOnly } from "./accounts";

import {
  getInventory,
  getItem,
  getStats,
  getWorkerPosition,
  collectItem,
  resetInventory,
} from "../services/warehouseService";
import { itemHistory, logSystem, recordPick, saveInventory } from "../services/persistence";
import { onItemPicked } from "../services/pickListService";
import { emitEvent, emitInventory } from "../services/realtime";

const router = Router();

router.get("/", (_req, res) => {
  res.json(getInventory());
});

router.get("/stats", (_req, res) => {
  res.json(getStats());
});

// Put stock levels and shelves back to the original demo data.
router.post("/reset-demo", adminOnly, async (_req, res) => {
  resetInventory();
  await saveInventory(getInventory());
  await logSystem("info", "api", "Demo inventory reset");
  emitInventory();
  res.json({ message: "Demo inventory reset", stats: getStats() });
});

router.post("/import/preview", adminOnly, (req, res) => {
  res.json({ ...previewInventoryImport(req.body?.rows), persistent: isDbReady() });
});

router.post("/import", adminOnly, async (req, res) => {
  try {
    const result = await commitInventoryImport(req.body?.rows, req.body?.revision);
    if ("error" in result) { res.status(409).json(result); return; }
    emitInventory();
    res.json(result);
  } catch {
    res.status(500).json({ error: "Unable to apply import." });
  }
});

router.get("/:id", (req, res) => {
  const item = getItem(req.params.id);

  if (!item) {
    res.status(404).json({
      error: "Item not found",
    });
    return;
  }

  res.json(item);
});

// Every movement of this item, newest first.
router.get("/:id/history", adminOnly, async (req, res) => {
  const id = req.params.id;
  if (typeof id !== "string" || !getItem(id)) {
    res.status(404).json({ error: "Item not found" });
    return;
  }
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  res.json(await itemHistory(id, limit));
});

router.post("/:id/collect", async (req, res) => {
  const fromShelf = getItem(req.params.id)?.shelf;
  const result = collectItem(req.params.id);

  if (!result || !fromShelf) {
    res.status(400).json({
      error: "Unable to collect item",
    });
    return;
  }

  // Manual pick from the dashboard: store it like any other pick.
  const event = await recordPick(result.item, fromShelf, "W001", getWorkerPosition(), "api");
  emitInventory();
  emitEvent(event);
  await onItemPicked(req.params.id);

  res.json(result);
});

export default router;
