import { Router } from "express";

import {
  calculateRoute,
  getShelves,
  getWorkerPosition,
} from "../services/warehouseService";

const router = Router();

router.get("/shelves", (_req, res) => {
  res.json(getShelves());
});

router.get("/:itemId", (req, res) => {
  if (!getWorkerPosition()) {
    res.status(409).json({ error: "Waiting for the first worker location" });
    return;
  }

  const route = calculateRoute(req.params.itemId);

  if (!route) {
    res.status(404).json({
      error: "No available route found",
    });
    return;
  }

  res.json(route);
});

export default router;
