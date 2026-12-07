import { Router } from "express";

import {
  getWorker,
  resetWorker,
} from "../services/warehouseService";

const router = Router();

router.get("/", (_req, res) => {
  res.json(getWorker());
});

router.post("/reset", (_req, res) => {
  res.json(resetWorker());
});

export default router;
