import { useState } from "react";
import {
  CheckCircle2, Circle, ClipboardList, Dices, Footprints, Map as MapIcon,
  Check, Play, Plus, Search, Sparkles, Trash2, X,
} from "lucide-react";

import "./PickLists.css";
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
const MAX_STOPS = 12;

export default function PickLists({
  inventory, lists, focusedId, workerMode, onFocus, onWatch, onChanged,
}: Props) {
  const [chosen, setChosen] = useState<string[]>([]); // in the order they were clicked
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const catalog = new Map(inventory.map((item) => [item.id, item]));
  const query = search.trim().toLowerCase();
  const matches = inventory.filter((item) =>
    `${item.name} ${item.id} ${item.shelf}`.toLowerCase().includes(query)
  );
  const canCreate = chosen.length > 0 && chosen.every((id) => (catalog.get(id)?.quantity ?? 0) > 0);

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
      previous.includes(id) ? previous.filter((other) => other !== id)
        : previous.length < MAX_STOPS ? [...previous, id] : previous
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
      <div className="pick-builder">
        <section className="pick-catalog" aria-labelledby="pick-catalog-title">
          <header className="pick-panel-head">
            <div>
              <h2 id="pick-catalog-title">Choose items</h2>
              <p>Add items in the customer’s order to compare routes.</p>
            </div>
            <span className="pick-count">{matches.length} products</span>
          </header>

          <label className="pick-search">
            <Search size={18} aria-hidden="true" />
            <input aria-label="Search inventory for pick list" placeholder="Search name, SKU, or shelf"
              value={search} onChange={(event) => setSearch(event.target.value)} />
            {search && <button type="button" className="pick-icon-button" aria-label="Clear search" onClick={() => setSearch("")}>
              <X size={16} />
            </button>}
          </label>

          <div className="pick-results" aria-label="Inventory search results">
            {matches.map((item) => {
              const selected = chosen.includes(item.id);
              return (
                <button key={item.id} className={`pick-product ${selected ? "chosen" : ""}`}
                  aria-pressed={selected}
                  disabled={busy || (!selected && (item.quantity === 0 || chosen.length >= MAX_STOPS))}
                  onClick={() => toggle(item.id)}>
                  <span className="pick-product-name">
                    <strong>{item.name}</strong>
                    <small>{item.id} · Shelf {item.shelf}</small>
                  </span>
                  <span className={`pick-stock ${item.quantity === 0 ? "unavailable" : ""}`}>
                    {item.quantity > 0 ? `${item.quantity} in stock` : "Out of stock"}
                  </span>
                  <span className="pick-product-control" aria-hidden="true">
                    {selected ? <Check size={16} /> : <Plus size={16} />}
                  </span>
                </button>
              );
            })}
            {matches.length === 0 && <p className="pick-no-results">No items match your search.</p>}
          </div>
        </section>

        <section className="pick-queue" aria-labelledby="pick-queue-title">
          <header className="pick-panel-head">
            <div>
              <h2 id="pick-queue-title">Your pick list</h2>
              <p>Items in the current selection order</p>
            </div>
            <span className="pick-count" aria-live="polite">{chosen.length} / {MAX_STOPS}</span>
          </header>
          <div className="pick-queue-body">
            {chosen.length === 0 ? (
              <div className="pick-queue-empty">
                <ClipboardList size={24} aria-hidden="true" />
                <p>Select items to build your list.</p>
              </div>
            ) : (
              <ol className="pick-queue-items">
                {chosen.map((id, index) => {
                  const item = catalog.get(id);
                  return (
                    <li key={id}>
                      <span className="pick-position">{index + 1}</span>
                      <span className="pick-product-name">
                        <strong>{item?.name ?? id}</strong>
                        <small>{item?.quantity ? `Shelf ${item.shelf}` : "Unavailable"}</small>
                      </span>
                      <button type="button" className="pick-icon-button"
                        aria-label={`Remove ${item?.name ?? id} from pick list`} disabled={busy} onClick={() => toggle(id)}>
                        <X size={16} />
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
          <div className="pick-queue-actions">
            <button className="primary-button" disabled={!canCreate || busy} onClick={create}>
              <Sparkles size={18} />
              Create optimized list
            </button>
            <div className="pick-queue-tools">
              <button className="pick-text-button" disabled={busy || !inventory.some((item) => item.quantity > 0)} onClick={randomList}>
                <Dices size={16} />
                Random 4 items
              </button>
              <button className="pick-text-button" disabled={chosen.length === 0 || busy} onClick={() => setChosen([])}>
                Clear list
              </button>
            </div>
          </div>
        </section>
      </div>

      <header className="pick-saved-head">
        <h2>Saved pick lists</h2>
        <button className="pick-text-button" disabled={busy}
          onClick={() => run(async () => setBenchmark(await api.getBenchmark(4, 300)))}>
          Run benchmark
        </button>
      </header>

      {benchmark && (
        <p className="benchmark-result">
          Over {benchmark.runs} random lists of {benchmark.itemsPerList} items: listed order{" "}
          <strong>{benchmark.averageListedDistance}</strong> steps, optimized{" "}
          <strong>{benchmark.averageOptimizedDistance}</strong> steps — on average{" "}
          <strong>{benchmark.averageSavedPercent}% shorter</strong> (best {benchmark.bestSavedPercent}%).
        </p>
      )}

      {error && <p className="pick-error" role="alert">{error}</p>}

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
