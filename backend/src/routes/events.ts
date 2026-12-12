import { Router } from "express";
import { recentEvents } from "../services/persistence";

const router = Router();

// Latest movement events, newest first.
router.get("/", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 200);
  res.json(await recentEvents(limit));
});

export default router;
