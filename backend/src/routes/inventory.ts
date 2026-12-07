import { Router } from "express";

import {
  getInventory,
  getItem,
  getStats,
  collectItem,
} from "../services/warehouseService";

const router = Router();

router.get("/", (_req, res) => {
  res.json(getInventory());
});

router.get("/stats", (_req, res) => {
  res.json(getStats());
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

router.post("/:id/collect", (req, res) => {
  const result = collectItem(req.params.id);

  if (!result) {
    res.status(400).json({
      error: "Unable to collect item",
    });
    return;
  }

  res.json(result);
});

export default router;