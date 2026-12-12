-- WarePath database schema (PostgreSQL 16)
-- Runs automatically the first time `docker compose up` creates the database.

-- ---------- Reference data ----------
CREATE TABLE shelves (
  id   TEXT PRIMARY KEY,                 -- 'A1' ... 'B6'
  x    INTEGER NOT NULL,                 -- grid column (0..6)
  y    INTEGER NOT NULL,                 -- grid row    (0..8)
  UNIQUE (x, y)
);

CREATE TABLE items (
  id                TEXT PRIMARY KEY,    -- '001'
  name              TEXT NOT NULL,
  shelf_id          TEXT NOT NULL REFERENCES shelves(id),  -- last known location
  quantity          INTEGER NOT NULL CHECK (quantity >= 0),
  status            TEXT NOT NULL DEFAULT 'available'
                    CHECK (status IN ('available', 'low-stock', 'missing')),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now()     -- last event about this item
);

CREATE TABLE workers (
  id            TEXT PRIMARY KEY,        -- 'W001'
  name          TEXT NOT NULL,
  x             INTEGER,                 -- last known grid position (NULL = unknown)
  y             INTEGER,
  last_seen_at  TIMESTAMPTZ
);

-- Areas workers should not enter (used for restricted-zone alerts).
CREATE TABLE restricted_zones (
  id    SERIAL PRIMARY KEY,
  name  TEXT NOT NULL,
  x     INTEGER NOT NULL,
  y     INTEGER NOT NULL
);

-- ---------- Event history ----------
-- Every MQTT message we accept becomes one row here. This IS the "history".
CREATE TABLE movement_events (
  id          BIGSERIAL PRIMARY KEY,
  event_type  TEXT NOT NULL
              CHECK (event_type IN ('worker_moved', 'item_picked', 'item_moved')),
  worker_id   TEXT REFERENCES workers(id),
  item_id     TEXT REFERENCES items(id),
  from_x      INTEGER, from_y INTEGER, from_shelf TEXT,
  to_x        INTEGER, to_y   INTEGER, to_shelf   TEXT,
  source      TEXT NOT NULL DEFAULT 'simulator'
              CHECK (source IN ('simulator', 'esp32', 'api')),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_events_item   ON movement_events (item_id, occurred_at DESC);
CREATE INDEX idx_events_worker ON movement_events (worker_id, occurred_at DESC);

-- ---------- Pick lists ----------
CREATE TABLE pick_lists (
  id              SERIAL PRIMARY KEY,
  worker_id       TEXT REFERENCES workers(id),
  status          TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'in_progress', 'done')),
  naive_distance  INTEGER,               -- walking distance in the order listed
  optimized_distance INTEGER,            -- walking distance after route optimization
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pick_tasks (
  id            SERIAL PRIMARY KEY,
  pick_list_id  INTEGER NOT NULL REFERENCES pick_lists(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL REFERENCES items(id),
  quantity      INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  stop_order    INTEGER,                 -- position in the optimized route
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'in_progress', 'done')),
  completed_at  TIMESTAMPTZ
);

-- ---------- Alerts and logs ----------
CREATE TABLE alerts (
  id           SERIAL PRIMARY KEY,
  alert_type   TEXT NOT NULL
               CHECK (alert_type IN ('low_stock', 'missing_item', 'restricted_zone', 'stale_data')),
  severity     TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'critical')),
  item_id      TEXT REFERENCES items(id),
  worker_id    TEXT REFERENCES workers(id),
  message      TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at  TIMESTAMPTZ               -- NULL = still active
);
CREATE INDEX idx_alerts_active ON alerts (created_at DESC) WHERE resolved_at IS NULL;

CREATE TABLE system_logs (
  id          BIGSERIAL PRIMARY KEY,
  level       TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warn', 'error')),
  source      TEXT NOT NULL,             -- 'mqtt', 'api', 'alerts', ...
  message     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Sample data (same as backend/src/data/warehouse.ts) ----------
INSERT INTO shelves (id, x, y)
SELECT 'A' || n, 1, n FROM generate_series(1, 6) AS n
UNION ALL
SELECT 'B' || n, 5, n FROM generate_series(1, 6) AS n;

INSERT INTO items (id, name, shelf_id, quantity, status) VALUES
  ('001', 'Motor',   'A1', 25, 'available'),
  ('002', 'Bearing', 'A2', 40, 'available'),
  ('003', 'Cable',   'A3', 12, 'available'),
  ('004', 'Sensor',  'B1',  8, 'available'),
  ('005', 'Valve',   'B2',  3, 'low-stock'),
  ('006', 'Pump',    'B3', 15, 'available');

INSERT INTO workers (id, name, x, y, last_seen_at) VALUES ('W001', 'Worker 1', 3, 7, now());

-- Example restricted zone (bottom-right corner). Change or remove as you like.
INSERT INTO restricted_zones (name, x, y) VALUES ('Hazmat corner', 6, 8);
