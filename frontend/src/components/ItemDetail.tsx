import { useEffect, useState } from "react";
import { ArrowRightLeft, Clock, History, MapPin, PackageCheck } from "lucide-react";

import { api } from "../services/api";
import type { LiveEvent, WarehouseItem } from "../types";
import { timeAgo } from "../utils/time";

function describe(event: LiveEvent) {
  if (event.type === "item_moved") {
    return `Moved shelf ${event.from?.shelf ?? "?"} → ${event.to?.shelf ?? "?"}`;
  }
  const where = event.to?.x !== undefined ? ` (worker at ${event.to.x}, ${event.to.y})` : "";
  return `Picked from shelf ${event.from?.shelf ?? "?"}${where}`;
}

export default function ItemDetail({ item }: { item: WarehouseItem }) {
  const [history, setHistory] = useState<LiveEvent[]>([]);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // Reload the timeline whenever this item changes (pick, move, restock).
  useEffect(() => {
    let cancelled = false;
    api.getItemHistory(item.id, 20)
      .then((events) => {
        if (!cancelled) {
          setHistory(events);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [item.id, item.shelf, item.quantity, item.lastSeenAt]);

  // Keep "x min ago" fresh.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="item-detail">
      <div className="section-heading">
        <h2>Item History</h2>
        <span className="live-badge">{item.name}</span>
      </div>

      <div className="last-known">
        <div>
          <small>SKU</small>
          <strong>{item.id}</strong>
        </div>
        <div>
          <small>Last known location</small>
          <strong>
            <MapPin size={15} /> Shelf {item.shelf}
          </strong>
        </div>
        <div>
          <small>Last seen</small>
          <strong title={item.lastSeenAt ? new Date(item.lastSeenAt).toLocaleString() : ""}>
            <Clock size={15} /> {timeAgo(item.lastSeenAt, now)}
          </strong>
        </div>
        <div>
          <small>In stock</small>
          <strong>{item.quantity} units</strong>
        </div>
      </div>

      {failed ? (
        <p className="detail-empty">Could not load the history.</p>
      ) : history.length === 0 ? (
        <p className="detail-empty">
          <History size={15} /> No movements recorded for this item yet.
        </p>
      ) : (
        <ul className="timeline">
          {history.map((event) => (
            <li key={event.id}>
              {event.type === "item_moved" ? <ArrowRightLeft size={15} /> : <PackageCheck size={15} />}
              <span className="timeline-text">{describe(event)}</span>
              <span className="timeline-meta" title={new Date(event.at).toLocaleString()}>
                {event.source} · {timeAgo(event.at, now)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
