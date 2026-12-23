import { Router } from "express";
import type { Response } from "express";

import {
  PickListError, benchmark, createPickList, deletePickList,
  getPickList, listPickLists, startPickList,
} from "../services/pickListService";

const router = Router();

function fail(res: Response, error: unknown) {
  if (error instanceof PickListError) {
    res.status(error.status).json({ error: error.message });
  } else {
    console.warn("Pick list error:", error);
    res.status(500).json({ error: "Unexpected error" });
  }
}

router.get("/", (_req, res) => {
  res.json(listPickLists());
});

// Average distance saved over many random lists (numbers for the report).
router.get("/benchmark", (req, res) => {
  try {
    res.json(benchmark(Number(req.query.size), Number(req.query.runs)));
  } catch (error) {
    fail(res, error);
  }
});

router.get("/:id", (req, res) => {
  try {
    res.json(getPickList(Number(req.params.id)));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/", async (req, res) => {
  try {
    res.status(201).json(await createPickList(req.body?.itemIds));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/:id/start", async (req, res) => {
  try {
    res.json(await startPickList(Number(req.params.id)));
  } catch (error) {
    fail(res, error);
  }
});

router.delete("/:id", async (req, res) => {
  try {
    await deletePickList(Number(req.params.id));
    res.status(204).end();
  } catch (error) {
    fail(res, error);
  }
});

export default router;
