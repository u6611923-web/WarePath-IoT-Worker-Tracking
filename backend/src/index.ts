import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";

import { workerMode } from "./config";
import inventoryRoutes from "./routes/inventory";
import workerRoutes from "./routes/workers";
import routingRoutes from "./routes/routing";
import { startWorkerLocationFeed } from "./services/workerLocationFeed";
import { getWorker } from "./services/warehouseService";

const app = express();
const server = createServer(app);

const PORT = Number(process.env.PORT) || 3000;
const frontendOrigin = process.env.FRONTEND_URL || "http://localhost:5173";

app.use(cors({ origin: frontendOrigin }));

app.use(express.json());

app.get("/", (_req, res) => {
  res.json({
    name: "WarePath Backend",
    version: "0.1.0",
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

app.use("/api/inventory", inventoryRoutes);
app.use("/api/workers", workerRoutes);
app.use("/api/routes", routingRoutes);

app.use((_req, res) => {
  res.status(404).json({
    error: "Endpoint not found",
  });
});

if (workerMode === "physical") {
  const io = new Server(server, {
    cors: { origin: frontendOrigin },
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      callback(null, origin === undefined || origin === frontendOrigin);
    },
  });

  io.on("connection", (socket) => {
    socket.emit("worker:location", getWorker());
  });
  startWorkerLocationFeed(() => {
    io.emit("worker:location", getWorker());
  });
}

server.listen(PORT, "127.0.0.1", () => {
  console.log("--------------------------------");
  console.log("WarePath Backend Server");
  console.log(`http://localhost:${PORT}`);
  console.log("Status: ONLINE");
  console.log(`Mode: ${workerMode}`);
  console.log("--------------------------------");
});
