import {
  Warehouse,
  LayoutDashboard,
  Package,
  Map,
  ClipboardList,
  Bell,
  Settings,
  BarChart3,
} from "lucide-react";
import type { WorkerMode } from "../services/api";

const navigation = [
  { name: "Dashboard", icon: LayoutDashboard },
  { name: "Inventory", icon: Package },
  { name: "Warehouse Map", icon: Map },
  { name: "Pick Lists", icon: ClipboardList },
  { name: "Alerts", icon: Bell },
  { name: "Analytics", icon: BarChart3 },
  { name: "Settings", icon: Settings },
] as const;

export type WorkspaceView = (typeof navigation)[number]["name"];

export default function Sidebar({ workerMode, view, onNavigate, administration }: {
  workerMode: WorkerMode;
  view: WorkspaceView;
  onNavigate: (view: WorkspaceView) => void;
  administration: boolean;
}) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <Warehouse size={34} />
        <div>
          <h1>WarePath</h1>
          <p>Track Smart. Move Fast.</p>
        </div>
      </div>

      <p className="menu-label">WORKSPACE</p>

      <nav>
        {navigation.filter(({ name }) => administration || name !== "Analytics").map(({ name, icon: Icon }) => (
          <button
            key={name}
            className={`nav-item ${name === view ? "active" : ""}`}
            aria-current={name === view ? "page" : undefined}
            onClick={() => onNavigate(name)}
          >
            <Icon size={20} />
            <span>{name}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="connection-status">
          <span className="status-dot" />
          {workerMode === "physical"
            ? "Physical Mode"
            : workerMode === "simulator"
            ? "Live Simulator"
            : "Simulation Mode"}
        </div>
        <p>WarePath v0.1.0</p>
        <p>Senior Project Prototype</p>
      </div>
    </aside>
  );
}
