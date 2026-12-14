import { useState } from "react";
import type { LiveEvent, WarehouseItem } from "../types";

type PickListProps = {
  inventory: WarehouseItem[];
  pickList: string[];
  canRoute: boolean;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onRoute: (item: WarehouseItem) => void;
};

export function PickLists({ inventory, pickList, canRoute, onAdd, onRemove, onRoute }: PickListProps) {
  const [itemId, setItemId] = useState("");
  const available = inventory.filter((item) => item.quantity > 0 && !pickList.includes(item.id));
  const selected = available.some((item) => item.id === itemId) ? itemId : "";

  return (
    <section className="workspace-panel" aria-labelledby="pick-list-heading">
      <h2 id="pick-list-heading">Items to pick <span className="workspace-count">{pickList.length}</span></h2>
      <form className="workspace-form" onSubmit={(event) => {
        event.preventDefault();
        if (selected) onAdd(selected);
        setItemId("");
      }}>
        <label>
          Inventory item
          <select value={selected} onChange={(event) => setItemId(event.target.value)}>
            <option value="">Choose an item</option>
            {available.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.shelf})</option>)}
          </select>
        </label>
        <button type="submit" className="primary-button" disabled={!selected}>Add to list</button>
      </form>
      {pickList.length === 0 ? <p className="workspace-note">Add an item to start a pick list.</p> : (
        <ul className="workspace-rows">
          {pickList.map((id) => {
            const item = inventory.find((entry) => entry.id === id);
            return (
              <li key={id}>
                <div>
                  <strong>{item?.name ?? `Item ${id}`}</strong>
                  <p>{item ? `Shelf ${item.shelf} | ${item.quantity} in stock` : "Unavailable in inventory"}</p>
                </div>
                <div className="workspace-actions">
                  <button className="secondary-button" disabled={!canRoute || !item?.quantity}
                    onClick={() => { if (item) onRoute(item); }}>Find route</button>
                  <button className="secondary-button" aria-label={`Remove ${item?.name ?? id}`}
                    onClick={() => onRemove(id)}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function Alerts({ inventory, threshold }: { inventory: WarehouseItem[]; threshold: number }) {
  const alerts = inventory.filter((item) => item.quantity <= threshold).sort((a, b) => a.quantity - b.quantity);
  return (
    <section className="workspace-panel" aria-labelledby="stock-alerts-heading">
      <h2 id="stock-alerts-heading">Stock alerts <span className="workspace-count">{alerts.length}</span></h2>
      <p className="workspace-note">Low-stock threshold: {threshold} units. Change it in Settings.</p>
      {alerts.length === 0 ? <p className="workspace-note">No items are at or below the threshold.</p> : (
        <ul className="workspace-rows">
          {alerts.map((item) => (
            <li key={item.id}>
              <div><strong>{item.name}</strong><p>Shelf {item.shelf} | {item.quantity} in stock</p></div>
              <span className={`stock-alert ${item.quantity === 0 ? "out-of-stock" : ""}`}>
                {item.quantity === 0 ? "Out of stock" : "Low stock"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Analytics({ inventory, events }: { inventory: WarehouseItem[]; events: LiveEvent[] }) {
  const stockByShelf = new Map<string, number>();
  for (const item of inventory) {
    stockByShelf.set(item.shelf, (stockByShelf.get(item.shelf) ?? 0) + item.quantity);
  }
  const shelves = [...stockByShelf].sort(([first], [second]) => first.localeCompare(second));
  const mostStock = Math.max(1, ...stockByShelf.values());
  const activity = [
    { title: "Picks", type: "item_picked" },
    { title: "Worker moves", type: "worker_moved" },
    { title: "Item moves", type: "item_moved" },
  ];

  return (
    <div className="workspace-analytics">
      <section className="workspace-panel">
        <h2>Stock by shelf</h2>
        {shelves.length === 0 ? <p className="workspace-note">No inventory data.</p> : (
          <ul className="workspace-rows">
            {shelves.map(([shelf, count]) => (
              <li className="shelf-measure" key={shelf}>
                <strong>{shelf}</strong>
                <progress aria-label={`Stock on shelf ${shelf}`} value={count} max={mostStock} />
                <span>{count} units</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="workspace-panel">
        <h2>Recent activity</h2>
        <p className="workspace-note">Based on the latest {events.length} events.</p>
        <dl className="activity-totals">
          {activity.map(({ title, type }) => (
            <div key={type}><dt>{title}</dt><dd>{events.filter((event) => event.type === type).length}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export function Settings({ threshold, onSave }: { threshold: number; onSave: (value: number) => boolean }) {
  const [draft, setDraft] = useState(String(threshold));
  const [saveMessage, setSaveMessage] = useState("");
  const value = Number(draft);
  const valid = draft.trim() !== "" && Number.isSafeInteger(value) && value >= 0;

  return (
    <section className="workspace-panel">
      <h2>Alert preferences</h2>
      <p className="workspace-note">This preference is saved in this browser.</p>
      <form className="workspace-form" onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        setSaveMessage(onSave(value) ? "Preference saved." : "Preference applied for this visit. Browser storage is unavailable.");
      }}>
        <label>
          Low-stock threshold (units)
          <input type="number" min="0" step="1" value={draft} required onChange={(event) => {
            setDraft(event.target.value);
            setSaveMessage("");
          }} />
        </label>
        <button type="submit" className="primary-button" disabled={!valid}>Save preference</button>
      </form>
      {saveMessage && <p className="workspace-note" role="status">{saveMessage}</p>}
    </section>
  );
}
