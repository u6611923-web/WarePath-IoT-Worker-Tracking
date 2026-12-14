import { Footprints, PackageCheck, ArrowRightLeft } from "lucide-react";
import type { LiveEvent } from "../types";
import type { WorkerMode } from "../services/api";

function place(spot: LiveEvent["from"]) {
  if (!spot) return "?";
  if (spot.shelf) return `shelf ${spot.shelf}`;
  return `(${spot.x}, ${spot.y})`;
}

function describe(event: LiveEvent) {
  switch (event.type) {
    case "worker_moved":
      return `${event.workerId} moved ${event.from ? place(event.from) : "start"} → ${place(event.to)}`;
    case "item_picked":
      return `Item ${event.itemId} picked from ${place(event.from)}`;
    case "item_moved":
      return `Item ${event.itemId} moved ${place(event.from)} → ${place(event.to)}`;
  }
}

const icons = {
  worker_moved: Footprints,
  item_picked: PackageCheck,
  item_moved: ArrowRightLeft,
};

const modes: Record<WorkerMode, { label: string; empty: string }> = {
  simulation: { label: "Built-in Demo", empty: "Collect an item to see activity here." },
  simulator: { label: "Python Simulator", empty: "Start the Python simulator to see activity here." },
  physical: { label: "ESP32 Tracking", empty: "Waiting for the tracker to send its first location." },
};

export default function LiveEvents({ events, mode }: { events: LiveEvent[]; mode: WorkerMode }) {
  const { label, empty } = modes[mode];
  return (
    <div className="live-events">
      <div className="section-heading">
        <h2>Live Events</h2>
        <span className="live-badge">{label}</span>
      </div>

      {events.length === 0 ? (
        <p className="live-events-empty">
          {empty}
        </p>
      ) : (
        <ul>
          {events.slice(0, 8).map((event) => {
            const Icon = icons[event.type];
            return (
              <li key={event.id}>
                <Icon size={16} />
                <span className="live-events-text">{describe(event)}</span>
                <span className="live-events-meta">
                  {event.source} · {new Date(event.at).toLocaleTimeString()}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
