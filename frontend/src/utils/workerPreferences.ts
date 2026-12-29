export const WORKER_PREFS_KEY = "warepath.worker.preferences.v1";

export interface WorkerPreferences {
  lowStock: number;
  skuOverrides: string;
  badges: boolean;
  listCap: number;
  routeMode: "shortest" | "serpentine" | "zone";
  autoAdvance: boolean;
  includeLowStock: boolean;
  showTrail: boolean;
  pickupBay: string;
  refreshSeconds: number;
  workerId: string;
  zone: string;
  units: "units" | "cases";
  compact: boolean;
  highContrast: boolean;
  scanSound: boolean;
}

export const DEFAULT_WORKER_PREFS: WorkerPreferences = {
  lowStock: 5, skuOverrides: "{}", badges: true, listCap: 12,
  routeMode: "shortest", autoAdvance: true, includeLowStock: true,
  showTrail: true, pickupBay: "", refreshSeconds: 30, workerId: "W001",
  zone: "all", units: "units", compact: false, highContrast: false,
  scanSound: false,
};

export function readWorkerPreferences(): WorkerPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(WORKER_PREFS_KEY) ?? "{}");
    return { ...DEFAULT_WORKER_PREFS, ...saved };
  } catch {
    return { ...DEFAULT_WORKER_PREFS };
  }
}

export function saveWorkerPreferences(prefs: WorkerPreferences): void {
  localStorage.setItem(WORKER_PREFS_KEY, JSON.stringify(prefs));
  window.dispatchEvent(new Event("warepath:worker-preferences"));
}

export function stockThreshold(prefs: WorkerPreferences, item: { id: string; shelf: string }): number {
  try {
    const overrides = JSON.parse(prefs.skuOverrides) as Record<string, unknown>;
    const value = overrides[item.id] ?? overrides[item.shelf];
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : prefs.lowStock;
  } catch {
    return prefs.lowStock;
  }
}

export function isLowStock(prefs: WorkerPreferences, item: { id: string; shelf: string; quantity: number }): boolean {
  return item.quantity <= stockThreshold(prefs, item);
}
