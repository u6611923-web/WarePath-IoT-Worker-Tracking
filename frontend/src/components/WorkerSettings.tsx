import { useState } from "react";
import {
  Bell, Route, Map, User, Database, Save, Download,
  RotateCcw, Trash2,
} from "lucide-react";

import type {
    WorkerPreferences as Preferences,
} from "../utils/workerPreferences";

import type { Worker, PickList } from "../services/api";
import { DEFAULT_WORKER_PREFS as DEFAULTS, readWorkerPreferences as loadPreferences, saveWorkerPreferences } from "../utils/workerPreferences";

interface Props {
  worker: Worker | null;
  lists: PickList[];
  connected: boolean;
}

const tabs = [
  { id: "alerts", label: "Alerts & Stock", icon: Bell },
  { id: "routing", label: "Pick Lists & Routing", icon: Route },
  { id: "map", label: "Map & Simulator", icon: Map },
  { id: "session", label: "Worker Session", icon: User },
  { id: "data", label: "Data & Cache", icon: Database },
] as const;

type Tab = (typeof tabs)[number]["id"];

function Toggle({
  label, description, checked, onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="ws-toggle">
      <span>
        <strong>{label}</strong>
        <small>{description}</small>
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export default function WorkerSettings({
  worker, lists,
}: Props) {
  const [tab, setTab] = useState<Tab>("alerts");
  const [prefs, setPrefs] = useState<Preferences>(loadPreferences);
  const [message, setMessage] = useState("");

  const activeList = lists.find(
    (list) => list.workerId === worker?.id && list.status === "in_progress"
  );

  function update<K extends keyof Preferences>(
    key: K,
    value: Preferences[K]
  ) {
    setPrefs((previous) => ({ ...previous, [key]: value }));
    setMessage("");
  }

  function save() {
    if (
      !Number.isSafeInteger(prefs.lowStock) || prefs.lowStock < 0 ||
      !Number.isSafeInteger(prefs.listCap) ||
      prefs.listCap < 1 || prefs.listCap > 12 ||
      !Number.isSafeInteger(prefs.refreshSeconds) ||
      prefs.refreshSeconds < 0
    ) {
      setMessage("Check the numeric settings.");
      return;
    }

    try {
      const overrides: unknown = JSON.parse(prefs.skuOverrides);
      if (
        !overrides || typeof overrides !== "object" ||
        Array.isArray(overrides) ||
        Object.values(overrides).some(
          (value: unknown) => typeof value !== "number" || !Number.isSafeInteger(value) || value < 0
        )
      ) {
        setMessage("Overrides must be a JSON object with non-negative integers.");
        return;
      }

      saveWorkerPreferences(prefs);
      setMessage("Preferences saved in this browser.");
    } catch {
      setMessage("Could not save. Check the override JSON and browser storage.");
    }
  }

  function clearDraft() {
    if (!window.confirm("Clear the local draft pick list?")) return;

    try {
      localStorage.removeItem("warepath.pick-list");
      window.location.reload();
    } catch {
      setMessage("Unable to clear browser storage.");
    }
  }

  function exportSettings() {
    const blob = new Blob(
      [JSON.stringify(prefs, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "warepath-worker-preferences.json";
    link.click();
    URL.revokeObjectURL(url);
  }

  function resetPreferences() {
    if (!window.confirm("Restore default worker preferences?")) return;

    try {
      saveWorkerPreferences({ ...DEFAULTS });
      setPrefs({ ...DEFAULTS });
      setMessage("Default preferences restored.");
    } catch {
      setMessage("Unable to restore browser preferences.");
    }
  }

  return (
    <section className="ws-root">
      <header className="ws-header">
        <div>
          <span className="ws-eyebrow">WORKER WORKSPACE</span>
          <h2>Worker Settings</h2>
          <p>Manage your picking and tracking preferences.</p>
        </div>
        
      </header>

      <nav className="ws-tabs" aria-label="Worker settings sections">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "active" : ""}
            aria-pressed={tab === id}
            onClick={() => { setTab(id); setMessage(""); }}
          >
            <Icon size={17} /> {label}
          </button>
        ))}
      </nav>

      <div className="ws-panel">
        {tab === "alerts" && (
          <>
            <h3>Alerts & stock rules</h3>
            <p>Configure your low-stock preferences.</p>

            <label className="ws-field">
              Low-stock threshold (units)
              <input
                type="number"
                min={0}
                value={prefs.lowStock}
                onChange={(e) => update("lowStock", Number(e.target.value))}
              />
            </label>

            <label className="ws-field">
              SKU or shelf overrides (JSON)
              <textarea
                value={prefs.skuOverrides}
                onChange={(e) => update("skuOverrides", e.target.value)}
                placeholder={'{"WEPA-1": 10, "A1": 8}'}
              />
              <small>Example {"{\"WEPA-1\": 10, \"A1\": 8}"}</small>
            </label>

            <Toggle
              label="Alert badges"
              description="Prefer visible stock alert indicators."
              checked={prefs.badges}
              onChange={(v) => update("badges", v)}
            />
          </>
        )}

        {tab === "routing" && (
          <>
            <h3>Pick lists & routing</h3>
            <p>Set your preferred picking behavior.</p>

            <label className="ws-field">
              Preferred pick-list cap
              <input
                type="number"
                min={1}
                max={12}
                value={prefs.listCap}
                onChange={(e) => update("listCap", Number(e.target.value))}
              />
            </label>

            <label className="ws-field">
              Route mode
              <select
                value={prefs.routeMode}
                onChange={(e) =>
                  update("routeMode", e.target.value as Preferences["routeMode"])
                }
              >
                <option value="shortest">Shortest route</option>
                <option value="serpentine">Serpentine</option>
                <option value="zone">Zone-based</option>
              </select>
            </label>

            <Toggle
              label="Auto-advance"
              description="Prefer the next stop after completing a pick."
              checked={prefs.autoAdvance}
              onChange={(v) => update("autoAdvance", v)}
            />
            <Toggle
              label="Include low-stock items"
              description="Allow low-stock products in suggested lists."
              checked={prefs.includeLowStock}
              onChange={(v) => update("includeLowStock", v)}
            />
          </>
        )}

        {tab === "map" && (
          <>
            <h3>Map & simulator</h3>
            <p>Current worker tracking and map preferences.</p>

            <div className="ws-info">
              <span>Tracking mode</span>
              <strong>{worker?.mode ?? "Unknown"}</strong>
            </div>
            <div className="ws-info">
              <span>Current location</span>
              <strong>
                {worker?.position
                  ? `(${worker.position.x}, ${worker.position.y})`
                  : "Waiting for location"}
              </strong>
            </div>

            <Toggle
              label="Show worker trail"
              description="Prefer recent movement history on the map."
              checked={prefs.showTrail}
              onChange={(v) => update("showTrail", v)}
            />

            <label className="ws-field">
              Preferred refresh interval (seconds)
              <input
                type="number"
                min={0}
                value={prefs.refreshSeconds}
                onChange={(e) => update("refreshSeconds", Number(e.target.value))}
              />
              <small>0 means manual refresh.</small>
            </label>
          </>
        )}

        {tab === "session" && (
          <>
            <h3>Worker session & display</h3>

            <div className="ws-info">
              <span>Connected worker</span>
              <strong>{worker?.name ?? "Unavailable"} · {worker?.id ?? "—"}</strong>
            </div>
            <div className="ws-info">
              <span>Active pick list</span>
              <strong>
                {activeList
                  ? `#${activeList.id} · ${activeList.progress.done}/${activeList.progress.total}`
                  : "No active list"}
              </strong>
            </div>

            <label className="ws-field">
              Preferred worker ID
              <input
                value={prefs.workerId}
                onChange={(e) => update("workerId", e.target.value)}
              />
            </label>
            <label className="ws-field">
              Pickup bay
              <input
                value={prefs.pickupBay}
                placeholder="e.g. Bay 1"
                onChange={(e) => update("pickupBay", e.target.value)}
              />
            </label>
            <label className="ws-field">
              Zone filter
              <select
                value={prefs.zone}
                onChange={(e) => update("zone", e.target.value)}
              >
                <option value="all">All zones</option>
                <option value="A">Zone A</option>
                <option value="B">Zone B</option>
              </select>
            </label>
            <label className="ws-field">
              Display units
              <select
                value={prefs.units}
                onChange={(e) => update("units", e.target.value as Preferences["units"])}
              >
                <option value="units">Units</option>
                <option value="cases">Cases</option>
              </select>
            </label>

            <Toggle
              label="Compact display"
              description="Prefer tighter spacing."
              checked={prefs.compact}
              onChange={(v) => update("compact", v)}
            />
            <Toggle
              label="High contrast"
              description="Prefer stronger visual contrast."
              checked={prefs.highContrast}
              onChange={(v) => update("highContrast", v)}
            />
            <Toggle
              label="Scan sound"
              description="Prefer audio feedback after a scan."
              checked={prefs.scanSound}
              onChange={(v) => update("scanSound", v)}
            />
          </>
        )}

        {tab === "data" && (
          <>
            <h3>Data & cache</h3>
            <p>Manage browser preferences and local drafts.</p>

            <div className="ws-data-actions">
              <button type="button" onClick={clearDraft}>
                <Trash2 size={17} /> Clear local draft
              </button>
              <button type="button" onClick={exportSettings}>
                <Download size={17} /> Export preferences
              </button>
              <button type="button" onClick={resetPreferences}>
                <RotateCcw size={17} /> Reset preferences
              </button>
            </div>
            <p>
              Published layout synchronization and inventory reset require
              backend integration.
            </p>
          </>
        )}

        <footer className="ws-footer">
          <button className="ws-save" type="button" onClick={save}>
            <Save size={17} /> Save preferences
          </button>
          {message && <span role="status">{message}</span>}
        </footer>
      </div>
    </section>
  );
}
