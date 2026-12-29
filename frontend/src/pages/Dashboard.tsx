import { useState, useEffect, useRef } from "react";

import {
  Package,
  Boxes,
  AlertTriangle,
  Route,
  MapPin,
  CheckCircle,
  RotateCcw,
  RefreshCw,
} from "lucide-react";

import WorkerSettings from "../components/WorkerSettings";
import Sidebar from "../components/Sidebar";
import type { WorkspaceView } from "../components/Sidebar";
import WarehouseMap from "../components/WarehouseMap";
import ItemList from "../components/ItemList";
import LiveEvents from "../components/LiveEvents";
import { Alerts, Analytics, PickLists, Settings } from "../components/WorkspaceViews";
import ItemDetail from "../components/ItemDetail";
import InventoryImport from "../components/InventoryImport";
import type { Account } from "../services/api";
import OptimizedPickLists, { PickListRouteSummary } from "../components/PickLists";


import { api, subscribeToLive } from "../services/api";

import type {
  Worker,
  WarehouseStats,
  RouteResult,
  WorkerMode,
  PickList,
} from "../services/api";

import type {
  WarehouseItem,
  Point,
  Shelf,
  LiveEvent,
} from "../types";

function samePosition(first: Point | null, second: Point | null) {
  return first?.x === second?.x && first?.y === second?.y;
}

const PICK_LIST_KEY = "warepath.pick-list";
const THRESHOLD_KEY = "warepath.alert-threshold";

function readPreference(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function savePreference(key: string, value: number | string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export default function Dashboard({ account, onSignOut, onAdministration }: {
  account: Account;
  onSignOut: () => void;
  onAdministration?: () => void;
}) {
  const administration = account.role === "admin";
  const [view, setView] = useState<WorkspaceView>("Dashboard");
  const [pickList, setPickList] = useState<string[]>(() => {
    const saved = readPreference(PICK_LIST_KEY);
    return Array.isArray(saved)
      ? [...new Set(saved.filter((id): id is string => typeof id === "string"))]
      : [];
  });
  const [threshold, setThreshold] = useState(() => {
    const saved = readPreference(THRESHOLD_KEY);
    return typeof saved === "number" && Number.isSafeInteger(saved) && saved >= 0 ? saved : 5;
  });

  useEffect(() => {
    savePreference(PICK_LIST_KEY, pickList);
  }, [pickList]);
  const [inventory, setInventory] =
    useState<WarehouseItem[]>([]);

  const [shelves, setShelves] =
    useState<Shelf[]>([]);
  const [layout, setLayout] = useState<number[][] | null>(null);

  const [selectedItem, setSelectedItem] =
    useState<WarehouseItem | null>(null);

  const [workerPosition, setWorkerPosition] =
    useState<Point | null>(null);
  const [workerData, setWorkerData] = useState<Worker | null>(null);
  const [workerMode, setWorkerMode] = useState<WorkerMode>("simulation");

  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [pickLists, setPickLists] = useState<PickList[]>([]);
  const [focusedListId, setFocusedListId] = useState<number | null>(null);

  const [route, setRoute] =
    useState<RouteResult | null>(null);

  const [stats, setStats] =
    useState<WarehouseStats>({
      totalStock: 0,
      totalProducts: 0,
      lowStock: 0,
      pickedCount: 0,
    });

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const actionLock = useRef(false);
  const selectedRef = useRef<WarehouseItem | null>(null);
  const locationUpdates = useRef(0);
  const physicalLocation = useRef<{ position: Point | null; revision: number }>({
    position: null,
    revision: 0,
  });

  async function loadDashboard() {
    if (actionLock.current) return;

    actionLock.current = true;

    try {
      setLoading(true);
      setError("");
      const locationUpdatesAtRequest = locationUpdates.current;

      const [
        inventoryData,
        statsData,
        workerData,
        shelfData,
        layoutData,
        pickListData,
      ] = await Promise.all([
        api.getInventory(),
        api.getStats(),
        api.getWorker(),
        api.getShelves(),
        api.getLayout(),
        api.getPickLists(),
      ]);

      setInventory(inventoryData);
      setStats(statsData);
      setWorkerMode(workerData.mode);
      setWorkerData(workerData);
      if (locationUpdates.current === locationUpdatesAtRequest) {
        physicalLocation.current.position = workerData.position;
        setWorkerPosition(workerData.position);
      }
      setShelves(shelfData);
      setLayout(layoutData.cells);
      setPickLists(pickListData);

      setSelectedItem(null);
      setRoute(null);
      setMessage("");
      setConnected(true);
    } catch (err) {
      setConnected(false);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to connect to backend"
      );
    } finally {
      setLoading(false);
      actionLock.current = false;
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  useEffect(() => {
    selectedRef.current = selectedItem;
  }, [selectedItem]);

  // All modes publish inventory events. Only MQTT modes accept live worker positions.
  useEffect(() => {
    let subscribed = true;

    const unsubscribe = subscribeToLive({
      onWorker: (worker) => {
        setWorkerData(worker);
        if (workerMode === "simulation") return;
        locationUpdates.current += 1;
        if (samePosition(physicalLocation.current.position, worker.position)) {
          return;
        }

        physicalLocation.current = {
          position: worker.position,
          revision: physicalLocation.current.revision + 1,
        };
        setWorkerPosition(worker.position);

        // Live re-routing: the worker moved, so recalculate the selected route.
        const selected = selectedRef.current;
        if (!selected || selected.quantity === 0) return;
        api.getRoute(selected.id)
          .then((result) => {
            if (
              selectedRef.current?.id === selected.id
              && samePosition(result.start, physicalLocation.current.position)
            ) {
              setRoute(result);
            }
          })
          .catch(() => {
            if (selectedRef.current?.id === selected.id) setRoute(null);
          });
      },
      onInventory: ({ inventory: latest, stats: latestStats }) => {
        setInventory(latest);
        setStats(latestStats);
      },
      onEvent: (event) => {
        setEvents((previous) =>
          [event, ...previous.filter((e) => e.id !== event.id)].slice(0, 15)
        );
      },
      onPickLists: setPickLists,
    });

    if (administration) api.getEvents(15).then((history) => {
      if (!subscribed) return;
      setEvents((current) => {
        const received = new Set(current.map((event) => event.id));
        return [...current, ...history.filter((event) => !received.has(event.id))].slice(0, 15);
      });
    }).catch(() => undefined);

    return () => {
      subscribed = false;
      unsubscribe();
    };
  }, [workerMode, administration]);

  async function refreshPickLists() {
    try {
      setPickLists(await api.getPickLists());
    } catch {
      /* the next live update will fix it */
    }
  }

  async function selectItem(item: WarehouseItem) {
    if (actionLock.current || !connected) return;

    // Out of stock: no route, but the history and last known shelf are still useful.
    if (item.quantity === 0) {
      setSelectedItem(item);
      setRoute(null);
      setError("");
      setMessage(`${item.name} is out of stock. Last known shelf: ${item.shelf}.`);
      return;
    }

    actionLock.current = true;
    const locationRevision = physicalLocation.current.revision;
    const routeWasInvalidated = () =>
      workerMode !== "simulation" && physicalLocation.current.revision !== locationRevision;

    try {
      setBusy(true);
      setError("");
      setMessage("");
      setSelectedItem(item);
      setRoute(null);

      const result = await api.getRoute(item.id);
      if (routeWasInvalidated()) return;
      if (
        workerMode !== "simulation"
        && !samePosition(result.start, physicalLocation.current.position)
      ) {
        setSelectedItem(null);
        return;
      }

      setRoute(result);
      setSelectedItem(result.item);
      if (workerMode === "simulation") setWorkerPosition(result.start);
    } catch (err) {
      if (routeWasInvalidated()) return;
      setError(
        err instanceof Error
          ? err.message
          : "Route calculation failed"
      );
    } finally {
      setBusy(false);
      actionLock.current = false;
    }
  }

  async function collectItem() {
    if (
      !selectedItem ||
      !route ||
      actionLock.current ||
      !connected
    ) return;

    actionLock.current = true;

    try {
      setBusy(true);
      setError("");

      const result = await api.collectItem(
        selectedItem.id
      );

      setInventory((previous) =>
        previous.map((item) =>
          item.id === result.item.id
            ? result.item
            : item
        )
      );

      setStats(result.stats);
      setPickList((items) => items.includes(result.item.id) ? items.filter((id) => id !== result.item.id) : items);
      if (workerMode === "simulation") setWorkerPosition(result.workerPosition);
      setMessage(result.message);
      void refreshPickLists();

      setSelectedItem(null);
      setRoute(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to collect item"
      );

      setMessage("");
      setRoute(null);
    } finally {
      setBusy(false);
      actionLock.current = false;
    }
  }

  async function resetWorker() {
    if (
      actionLock.current ||
      !connected
    ) return;

    actionLock.current = true;

    try {
      setBusy(true);
      setError("");

      const result = await api.resetWorker();

      if (workerMode === "simulation") setWorkerPosition(result.workerPosition);
      setSelectedItem(null);
      setRoute(null);
      setMessage(result.message);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to reset worker"
      );

      setMessage("");
      setRoute(null);
    } finally {
      setBusy(false);
      actionLock.current = false;
    }
  }

  // The map shows the selected item's route, otherwise the pick list being picked (or chosen).
  const focusedList =
    pickLists.find((list) => list.status === "in_progress") ??
    pickLists.find((list) => list.id === focusedListId && list.status !== "done") ??
    null;
  const mapPath = route?.path ?? focusedList?.path ?? [];
  const mapStops = (focusedList?.stops ?? []).map((stop) => ({
    shelf: stop.shelf,
    order: stop.order,
    done: stop.status === "done",
  }));
  const detailItem = selectedItem
    ? inventory.find((item) => item.id === selectedItem.id) ?? selectedItem
    : null;

  const routeMessage = route
    ? `Route calculated to shelf ${route.item.shelf}`
    : selectedItem && busy ? "Calculating route..." : message;

  const statCards = [
    {
      label: "Total Stock",
      value: stats.totalStock,
      icon: Boxes,
      color: "orange",
    },
    {
      label: "Products",
      value: stats.totalProducts,
      icon: Package,
      color: "blue",
    },
    {
      label: "Low Stock",
      value: stats.lowStock,
      icon: AlertTriangle,
      color: "yellow",
    },
    {
      label: "Items Picked",
      value: stats.pickedCount,
      icon: CheckCircle,
      color: "green",
    },
  ];

  const inventoryPanel = (
    <ItemList
      demoNames={layout !== null}
      items={inventory}
      selectedItem={selectedItem}
      onSelect={selectItem}
    />
  );

  const mapPanel = (
    <WarehouseMap
      layout={layout}
      shelves={shelves}
      stops={mapStops}
      selectedShelf={selectedItem?.shelf ?? null}
      path={mapPath}
      workerPosition={workerPosition}
      workerMode={workerMode}
    />
  );

  const summaryList = focusedList ?? pickLists.find((list) => list.id === focusedListId);
  const pickRoutePanel = summaryList && (
    <section className="pick-card pick-map-summary" aria-label="Pick list route">
      <div className="pick-card-head"><h3>Pick list #{summaryList.id}</h3></div>
      <PickListRouteSummary list={summaryList} />
    </section>
  );

  const routePanel = (
    <div className="route-panel wp-route">
      <div className="route-icon">
        <Route size={24} />
      </div>

      <div className="route-info">
        <h2>Route Optimization</h2>

        {selectedItem ? (
          <>
            <p>
              <MapPin size={16} />
              {selectedItem.name} — Shelf {selectedItem.shelf}
            </p>
            <p>
              Algorithm: {route?.algorithm ?? "Dijkstra"}
            </p>
            <p>
              Distance: {route
                ? route.distance + " grid units"
                : "Unavailable"}
            </p>
          </>
        ) : (
          <p>Select an inventory item to calculate a route.</p>
        )}

        {routeMessage && (
          <p className="route-message">{routeMessage}</p>
        )}
      </div>

      <div className="route-actions">
        <button
          className="primary-button"
          disabled={!route || busy || !connected}
          onClick={collectItem}
        >
          <CheckCircle size={17} />
          {busy ? "Processing..." : "Collect Item"}
        </button>

        <button
          className="secondary-button"
          disabled={busy || !connected}
          onClick={resetWorker}
        >
          <RotateCcw size={17} />
          {workerMode !== "simulation"
            ? "Clear Route"
            : "Reset Worker"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="app-layout wp-modern">

      <Sidebar
        workerMode={workerMode}
        view={view}
        onNavigate={setView}
        administration={administration}
      />

      <main className="main-content">

        <header className="wp-topbar">
          <div>
            <span className="wp-breadcrumb">
              {administration ? "Warehouse workspace" : "Floor worker"} / {view}
            </span>
            <h1>{view === "Dashboard"
              ? "Warehouse Overview"
              : view}</h1>
          </div>

          <div className="header-actions">
            <span>{account.name}</span>
            {onAdministration && <button className="secondary-button" onClick={onAdministration}>Administration</button>}
            <button className="secondary-button" onClick={onSignOut}>Sign out</button>
            <div className={
              "header-status " + (connected ? "" : "offline")
            }>
              <span className="status-dot" />
              {connected ? "Connected" : "Backend Offline"}
            </div>

            <button
              className="secondary-button"
              onClick={loadDashboard}
              disabled={loading || busy}
            >
              <RefreshCw size={16} />
              Refresh
            </button>
          </div>
        </header>

        {view === "Dashboard" && (
          <section className="wp-hero">
            <div className="wp-hero-content">
              <h2>Warehouse Operations</h2>
              <p>
                Manage inventory, monitor worker locations
                and optimize warehouse routes.
              </p>

              <button
                className="wp-hero-button"
                onClick={() => setView("Warehouse Map")}
              >
                <MapPin size={17} />
                View Warehouse Map
              </button>
            </div>

            <div className="wp-hero-art" aria-hidden="true">
              <Boxes size={118} strokeWidth={0.8} />
            </div>
          </section>
        )}

        {error && (
          <div className="error-banner">
            <AlertTriangle size={20} />
            <div>
              <strong>Connection or operation issue</strong>
              <p>{error}</p>
            </div>
          </div>
        )}

{view === "Settings" ? (
  <>
    <WorkerSettings
      worker={
        workerData
          ? { ...workerData, position: workerPosition }
          : null
      }
      lists={pickLists}
      connected={connected}
    />

    <Settings
      threshold={threshold}
      onSave={(value) => {
        setThreshold(value);
        return savePreference(THRESHOLD_KEY, value);
      }}
    />
  </>
) : loading ? (
          <div className="loading-panel">
            Loading warehouse data...
          </div>

        ) : view === "Pick Lists" ? (
          <>
            <OptimizedPickLists
              inventory={inventory}
              lists={pickLists}
              focusedId={focusedListId}
              workerMode={workerMode}
              onFocus={setFocusedListId}
              onWatch={() => setView("Dashboard")}
              onChanged={refreshPickLists}
            />

            <PickLists
              inventory={inventory}
              pickList={pickList}
              canRoute={connected && !busy && workerPosition !== null}
              onAdd={(id) =>
                setPickList((items) =>
                  items.includes(id) ? items : [...items, id]
                )
              }
              onRemove={(id) =>
                setPickList((items) =>
                  items.filter((itemId) => itemId !== id)
                )
              }
              onRoute={(item) => {
                setView("Dashboard");
                void selectItem(item);
              }}
            />
          </>

        ) : view === "Alerts" ? (
          <Alerts
            inventory={inventory}
            threshold={threshold}
          />

        ) : view === "Analytics" ? (
          <Analytics
            inventory={inventory}
            events={events}
          />

        ) : view === "Dashboard" ? (
          <>

            <div className="wp-metrics">
              {statCards.map(
                ({ label, value, icon: Icon, color }) => (
                  <div className="stat-card" key={label}>
                    <div className="wp-metric-top">
                      <p>{label}</p>
                      <div className={"stat-icon " + color}>
                        <Icon size={22} />
                      </div>
                    </div>

                    <h2>{connected ? value : "—"}</h2>

                    <small className="wp-metric-caption">
                      {connected
                        ? "Warehouse statistics"
                        : "Data unavailable"}
                    </small>
                  </div>
                )
              )}
            </div>

            <div className="wp-dashboard-grid">

              <div className="wp-map-stack">
                {pickRoutePanel}
                {mapPanel}
                {routePanel}

                {administration && detailItem && (
                  <ItemDetail item={detailItem} />
                )}
              </div>

              <div className="wp-side-stack">
                {inventoryPanel}

                {administration && <LiveEvents
                  events={events}
                  mode={workerMode}
                />}
              </div>

            </div>
          </>

        ) : (
          <div className="wp-single-view">

            {administration && view === "Inventory" && <InventoryImport connected={connected} onImported={() => void loadDashboard()} />}
            {view !== "Warehouse Map" && inventoryPanel}
            {view === "Warehouse Map" && pickRoutePanel}
            {view !== "Inventory" && mapPanel}

            {administration && detailItem && (
              <ItemDetail item={detailItem} />
            )}

            {routePanel}
          </div>
        )}

      </main>
    </div>
  );
}
