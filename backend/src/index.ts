import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";

import { isLive, mqttBrokerUrl, workerMode } from "./config";
import { initDb } from "./db";
import inventoryRoutes from "./routes/inventory";
import workerRoutes from "./routes/workers";
import routingRoutes from "./routes/routing";
import eventRoutes from "./routes/events";
import pickListRoutes from "./routes/pickLists";
import { accountFor, accountRoutes, adminOnly } from "./routes/accounts";
import { getSession, sessionToken } from "./services/accounts";
import { startMqttFeed } from "./services/mqttFeed";
import { loadInventory, seedInventory } from "./services/persistence";
import { layout } from "./data/warehouse";
import { listPickLists, loadPickLists } from "./services/pickListService";
import { bus } from "./services/realtime";
import {
  getInventory, getShelves, getStats, getWorker, setInventory,
} from "./services/warehouseService";

const app = express();
const server = createServer(app);

const PORT = Number(process.env.PORT) || 3000;
const frontendOrigin = process.env.FRONTEND_URL || "http://localhost:5173";

app.use(cors({ origin: frontendOrigin, credentials: true }));

app.use(express.json());

app.get("/", (_req, res) => {
  res.json({
    name: "WarePath Backend",
    version: "0.3.0",
    status: "online",
    mode: workerMode,
  });
});

app.get("/api/health", (_req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/auth", accountRoutes(frontendOrigin, (token) => {
  io.in(`session:${token}`).disconnectSockets(true);
}));
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.get("origin") !== frontendOrigin) {
    res.status(403).json({ error: "Use the WarePath website to change warehouse data." });
    return;
  }
  // The local Python simulator reads the map and inventory without an account.
  const simulatorRead = workerMode === "simulator" && req.method === "GET"
    && ["/inventory", "/routes/layout", "/routes/shelves"].includes(req.path);
  if (simulatorRead || accountFor(req)) next();
  else res.status(401).json({ error: "Sign in to access WarePath." });
});

app.use("/api/inventory", inventoryRoutes);
app.use("/api/workers", workerRoutes);
app.use("/api/routes", routingRoutes);
app.use("/api/events", adminOnly, eventRoutes);
app.use("/api/pick-lists", pickListRoutes);

app.use((_req, res) => {
  res.status(404).json({
    error: "Endpoint not found",
  });
});

// Socket.IO pushes live updates to the dashboard.
const io = new Server(server, {
  cors: { origin: frontendOrigin, credentials: true },
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    callback(null, (origin === undefined || origin === frontendOrigin)
      && Boolean(getSession(sessionToken(request.headers.cookie))));
  },
});

io.on("connection", (socket) => {
  const token = sessionToken(socket.request.headers.cookie);
  const account = getSession(token);
  if (!account) { socket.disconnect(true); return; }
  socket.join(`session:${token}`);
  if (account.role === "admin") socket.join("administration");
  // Recheck persisted sessions so an expired or signed-out socket stops receiving updates.
  const timer = setInterval(() => {
    if (!getSession(token)) socket.disconnect(true);
  }, 5_000);
  socket.on("disconnect", () => clearInterval(timer));
  socket.emit("worker:location", getWorker());
});

bus.on("worker", () => io.emit("worker:location", getWorker()));
bus.on("inventory", () =>
  io.emit("inventory:update", { inventory: getInventory(), stats: getStats() })
);
bus.on("event", (event) => io.to("administration").emit("event:new", event));
bus.on("picklist", () => io.emit("picklist:update", listPickLists()));

async function main() {
  // Stock levels survive restarts when the database is available.
  if (await initDb()) {
    if (layout && !await seedInventory(getInventory(), getShelves())) {
      throw new Error("Could not initialize the WEPA snapshot in PostgreSQL.");
    }
    const saved = await loadInventory();
    if (saved) setInventory(saved);
    await loadPickLists();
  }

  if (isLive) startMqttFeed(mqttBrokerUrl);

  server.listen(PORT, "127.0.0.1", () => {
    console.log("--------------------------------");
    console.log("WarePath Backend Server");
    console.log(`http://localhost:${PORT}`);
    console.log("Status: ONLINE");
    console.log(`Mode: ${workerMode}`);
    console.log("--------------------------------");
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
