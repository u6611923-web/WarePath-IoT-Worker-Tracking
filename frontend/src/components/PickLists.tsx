import { useState } from "react";
import {
  CheckCircle2, Circle, ClipboardList, Dices, Footprints, Map as MapIcon,
  Play, Sparkles, Trash2,
} from "lucide-react";

import { api } from "../services/api";
import type { BenchmarkResult, PickList, WorkerMode } from "../services/api";
import type { WarehouseItem } from "../types";

interface Props {
  inventory: WarehouseItem[];
  lists: PickList[];
  focusedId: number | null;
  workerMode: WorkerMode;
  onFocus: (id: number | null) => void;
  onWatch?: (id: number) => void; // go and look at the map
  onChanged: () => Promise<void>;
}

const statusLabel = { pending: "Not started", in_progress: "In progress", done: "Done" };

export default function PickLists({
  inventory, lists, focusedId, workerMode, onFocus, onWatch, onChanged,
}: Props) {
  const [chosen, setChosen] = useState<string[]>([]); // in the order they were clicked
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) =>
    setChosen((previous) =>
      previous.includes(id) ? previous.filter((other) => other !== id) : [...previous, id]
    );

  const randomList = () => {
    const available = inventory.filter((item) => item.quantity > 0).map((item) => item.id);
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
    setChosen(available.slice(0, Math.min(4, available.length)));
  };

  const create = () =>
    run(async () => {
      const list = await api.createPickList(chosen);
      onFocus(list.id);
      setChosen([]);
    });

  const hasActive = lists.some((list) => list.status === "in_progress");

  return (
    <div className="pick-lists">
      <div className="section-heading">
        <h2>Optimized Pick Lists</h2>
        <span className="live-badge">Route optimization</span>
      </div>

      <p className="pick-hint">
        Click items in the order a customer ordered them. WarePath finds the order that
        needs the least walking.
      </p>

      <div className="pick-chips">
        {inventory.map((item) => {
          const position = chosen.indexOf(item.id);
          return (
            <button
              key={item.id}
              className={`pick-chip ${position >= 0 ? "chosen" : ""}`}
              disabled={item.quantity === 0 || busy}
              onClick={() => toggle(item.id)}
              title={item.quantity === 0 ? "Out of stock" : `Shelf ${item.shelf}`}
            >
              {position >= 0 && <b>{position + 1}</b>}
              {item.name} <small>{item.shelf}</small>
            </button>
          );
        })}
      </div>

      <div className="pick-actions">
        <button className="primary-button" disabled={chosen.length === 0 || busy} onClick={create}>
          <Sparkles size={18} />
          Create optimized list
        </button>
        <button className="secondary-button" disabled={busy} onClick={randomList}>
          <Dices size={18} />
          Random 4 items
        </button>
        <button className="secondary-button" disabled={chosen.length === 0 || busy} onClick={() => setChosen([])}>
          Clear
        </button>
        <button
          className="secondary-button"
          disabled={busy}
          onClick={() => run(async () => setBenchmark(await api.getBenchmark(4, 300)))}
          title="Average distance saved over 300 random lists of 4 items"
        >
          Run benchmark
        </button>
      </div>

      {benchmark && (
        <p className="benchmark-result">
          Over {benchmark.runs} random lists of {benchmark.itemsPerList} items: listed order{" "}
          <strong>{benchmark.averageListedDistance}</strong> steps, optimized{" "}
          <strong>{benchmark.averageOptimizedDistance}</strong> steps — on average{" "}
          <strong>{benchmark.averageSavedPercent}% shorter</strong> (best {benchmark.bestSavedPercent}%).
        </p>
      )}

      {error && <p className="pick-error">{error}</p>}

      {lists.length === 0 ? (
        <p className="pick-empty">
          <ClipboardList size={16} /> No pick lists yet. Choose some items above.
        </p>
      ) : (
        <div className="pick-list-cards">
          {lists.slice(0, 3).map((list) => (
            <div
              key={list.id}
              className={`pick-card ${list.status} ${focusedId === list.id ? "focused" : ""}`}
            >
              <div className="pick-card-head">
                <h3>Pick list #{list.id}</h3>
                <span className={`pick-status ${list.status}`}>{statusLabel[list.status]}</span>
              </div>

              <div className="pick-metrics">
                <div>
                  <small>Listed order</small>
                  <strong>{list.naiveDistance} steps</strong>
                </div>
                <div>
                  <small>Optimized</small>
                  <strong>{list.optimizedDistance} steps</strong>
                </div>
                <div className="saved">
                  <small>Saved</small>
                  <strong>{list.savedPercent}%</strong>
                </div>
                <div>
                  <small>Picked</small>
                  <strong>{list.progress.done} / {list.progress.total}</strong>
                </div>
              </div>

              <ol className="pick-stops">
                {list.stops.map((stop) => (
                  <li key={stop.id} className={stop.status}>
                    {stop.status === "done" ? <CheckCircle2 size={16} /> : stop.status === "in_progress" ? <Footprints size={16} /> : <Circle size={16} />}
                    <span>{stop.order}. {stop.itemName}</span>
                    <small>Shelf {stop.shelf}</small>
                  </li>
                ))}
              </ol>

              {list.status === "in_progress" && (
                <p className="pick-remaining">
                  {workerMode === "simulation"
                    ? "Select each item above and press Collect Item."
                    : "The worker is picking. "}
                  {list.remainingDistance} steps left to walk.
                </p>
              )}

              <div className="pick-card-actions">
                {list.status === "pending" && (
                  <button
                    className="primary-button"
                    disabled={busy || hasActive}
                    title={hasActive ? "Another list is already in progress" : "Send the list to the worker"}
                    onClick={() => run(async () => { await api.startPickList(list.id); onFocus(list.id); onWatch?.(list.id); })}
                  >
                    <Play size={16} />
                    Start picking
                  </button>
                )}
                {list.status !== "done" && (
                  <button className="secondary-button" onClick={() => {
                      if (focusedId === list.id) {
                        onFocus(null);
                      } else {
                        onFocus(list.id);
                        onWatch?.(list.id);
                      }
                    }}>
                    <MapIcon size={16} />
                    {focusedId === list.id ? "Hide on map" : "Show on map"}
                  </button>
                )}
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await api.deletePickList(list.id);
                      if (focusedId === list.id) onFocus(null);
                    })
                  }
                >
                  <Trash2 size={16} />
                  {list.status === "done" ? "Remove" : "Cancel"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
