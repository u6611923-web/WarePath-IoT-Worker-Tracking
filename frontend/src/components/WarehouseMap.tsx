import { useMemo } from "react";
import type { Point, Shelf } from "../types";
import type { WorkerMode } from "../services/api";

export interface MapStop {
  shelf: string;
  order: number;
  done: boolean;
}

interface Props {
  layout: number[][] | null;
  shelves: Shelf[];
  stops?: MapStop[];
  selectedShelf: string | null;
  path: Point[];
  workerPosition: Point | null;
  workerMode: WorkerMode;
}

const cellColors = ["#64748b", "#60a5fa", "#22c55e", "#f1f5f9", "#e2e8f0", "#cbd5e1"];

function WepaMap({ layout, shelves, stops = [], selectedShelf, path, workerPosition }: Props & { layout: number[][] }) {
  const shapes = useMemo(() => {
    const byCode = cellColors.map(() => [] as string[]);
    layout.forEach((row, y) => row.forEach((code, x) => byCode[code + 5].push(`M${x},${y}h1v1h-1z`)));
    return byCode.map((commands) => commands.join(""));
  }, [layout]);
  const active = shelves.find((shelf) => shelf.id === selectedShelf);
  return (
    <div className="map-container">
      <div className="section-heading"><h2>WEPA Warehouse Map</h2></div>
      <p>Published warehouse layout and starting pallet counts. Pickup bays are assigned for the simulation.</p>
      <svg className="warehouse-map" viewBox={`0 0 ${layout[0].length} ${layout.length}`}
        role="img" aria-label="WEPA warehouse floor plan with the worker and selected route">
        {shapes.map((shape, i) => <path key={i} d={shape} fill={cellColors[i]} />)}
        {active && <circle cx={active.x + 0.5} cy={active.y + 0.5} r="1.3" fill="#f36532" />}
        {stops.map((stop) => {
          const shelf = shelves.find(({ id }) => id === stop.shelf);
          return shelf && <circle key={stop.order} cx={shelf.x + 0.5} cy={shelf.y + 0.5} r="0.9"
            fill={stop.done ? "#16a34a" : "#f36532"} />;
        })}
        <polyline points={path.map(({ x, y }) => `${x + 0.5},${y + 0.5}`).join(" ")}
          fill="none" stroke="#15803d" strokeWidth="0.65" strokeLinejoin="round" />
        {workerPosition && <circle cx={workerPosition.x + 0.5} cy={workerPosition.y + 0.5}
          r="1" fill="#2563eb" stroke="white" strokeWidth="0.25" />}
      </svg>
      <div className="map-legend">
        <span><i className="legend-dot shelf-dot" /> Storage</span>
        <span><i className="legend-dot selected-dot" /> Assigned pickup bay</span>
        <span><i className="legend-dot worker-dot" /> Worker</span>
        <span><i className="legend-dot route-dot" /> Route</span>
      </div>
    </div>
  );
}

export default function WarehouseMap({
  layout,
  shelves,
  stops = [],
  selectedShelf,
  path,
  workerPosition,
  workerMode,
}: Props) {
  if (layout) return <WepaMap {...{ layout, shelves, stops, selectedShelf, path, workerPosition, workerMode }} />;
  const cellSize = 70;

  const center = (p: Point) => ({
    x: p.x * cellSize + cellSize / 2,
    y: p.y * cellSize + cellSize / 2,
  });

  const route = path
    .map((p) => {
      const c = center(p);
      return `${c.x},${c.y}`;
    })
    .join(" ");

  const worker = workerPosition && center(workerPosition);

  return (
    <div className="map-container">
      <div className="section-heading">
        <h2>Warehouse Map</h2>
        <span className="live-badge">
          {workerMode === "simulation"
            ? "Simulation"
            : worker
            ? workerMode === "physical" ? "Physical" : "Live"
            : "Waiting for worker location"}
        </span>
      </div>

      <svg
        viewBox="0 0 490 630"
        className="warehouse-map"
      >
        <rect
          width="490"
          height="630"
          rx="12"
          fill="#f1f5f9"
        />

        {Array.from({ length: 9 }, (_, y) =>
          Array.from({ length: 7 }, (_, x) => (
            <rect
              key={`${x}-${y}`}
              x={x * cellSize}
              y={y * cellSize}
              width={cellSize}
              height={cellSize}
              fill="none"
              stroke="#e2e8f0"
            />
          ))
        )}

        {shelves.map((shelf) => (
          <g key={shelf.id}>
            <rect
              x={shelf.x * cellSize + 4}
              y={shelf.y * cellSize + 4}
              width={cellSize - 8}
              height={cellSize - 8}
              rx="6"
              fill={
                selectedShelf === shelf.id
                  ? "#f36532"
                  : "#cbd5e1"
              }
              stroke={
                selectedShelf === shelf.id
                  ? "#c2410c"
                  : "#94a3b8"
              }
              strokeWidth="2"
            />

            {stops
              .filter((stop) => stop.shelf === shelf.id)
              .map((stop) => (
                <g key={`stop-${stop.order}`}>
                  <circle
                    cx={shelf.x * cellSize + cellSize - 12}
                    cy={shelf.y * cellSize + 12}
                    r="11"
                    fill={stop.done ? "#16a34a" : "#f36532"}
                    stroke="white"
                    strokeWidth="2"
                  />
                  <text
                    x={shelf.x * cellSize + cellSize - 12}
                    y={shelf.y * cellSize + 12}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="12"
                    fontWeight="bold"
                    fill="white"
                  >
                    {stop.order}
                  </text>
                </g>
              ))}

            <text
              x={shelf.x * cellSize + cellSize / 2}
              y={shelf.y * cellSize + cellSize / 2}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize="18"
              fontWeight="bold"
              fill={
                selectedShelf === shelf.id
                  ? "white"
                  : "#334155"
              }
            >
              {shelf.id}
            </text>
          </g>
        ))}

        {path.length > 0 && (
          <polyline
            points={route}
            fill="none"
            stroke="#16a34a"
            strokeWidth="6"
            strokeDasharray="10 7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {path.length > 0 && (
          <circle
            cx={center(path[path.length - 1]).x}
            cy={center(path[path.length - 1]).y}
            r="10"
            fill="#16a34a"
            stroke="white"
            strokeWidth="3"
          />
        )}

        {worker && (
          <g>
            <circle
              cx={worker.x}
              cy={worker.y}
              r="14"
              fill="#2563eb"
              stroke="white"
              strokeWidth="4"
            />

            <text
              x={worker.x}
              y={worker.y + 30}
              textAnchor="middle"
              fontSize="12"
              fontWeight="bold"
              fill="#2563eb"
            >
              WORKER
            </text>
          </g>
        )}

        <text
          x="245"
          y="610"
          textAnchor="middle"
          fontSize="14"
          fontWeight="bold"
          fill="#64748b"
        >
          WAREHOUSE ENTRANCE
        </text>
      </svg>

      <div className="map-legend">
        <span>
          <i className="legend-dot shelf-dot" />
          Shelf
        </span>

        <span>
          <i className="legend-dot selected-dot" />
          Selected
        </span>

        <span>
          <i className="legend-dot worker-dot" />
          Worker
        </span>

        <span>
          <i className="legend-dot route-dot" />
          Route
        </span>
      </div>
    </div>
  );
}
