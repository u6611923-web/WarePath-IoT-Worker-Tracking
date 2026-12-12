# WarePath

Smart warehouse tracking and route optimization. Events flow like this:

```
Python simulator (or ESP32) --MQTT--> Mosquitto --> backend --> PostgreSQL
                                                       |
                                                  Socket.IO --> React dashboard
```

## Run it (macOS / Linux)

Open four terminals in the project root.

```bash
# 1. Database + MQTT broker (Docker Desktop must be running)
docker compose up -d

# 2. Backend  (WAREPATH_MODE=simulator means: events come from MQTT)
cd backend
npm ci
WAREPATH_MODE=simulator npm run dev

# 3. Frontend
cd frontend
npm ci
npm run dev            # open http://localhost:5173

# 4. Simulator (first time: pip install -r simulator/requirements.txt)
python3 simulator/main.py
```

Windows PowerShell: use `npm.cmd` and set the mode with `$env:WAREPATH_MODE = 'simulator'`.

Simulator options: `--speed 0.5` (seconds per step), `--picks 5` (stop after 5 picks),
`--bad-data` (also send invalid messages on purpose), `--seed 1` (repeatable run).

Modes (`WAREPATH_MODE`): `simulation` (default, built-in demo, no MQTT), `simulator`
(Python simulator over MQTT), `physical` (ESP32 over MQTT).

The database is optional: without it the backend still runs, but nothing is saved.
Backend settings: `DATABASE_URL` (default `postgres://warepath:warepath@127.0.0.1:5433/warepath`,
port 5433 because the Docker database is published there) and `MQTT_BROKER_URL`.

Useful extras:

```bash
curl localhost:3000/api/events                 # latest movement events
curl localhost:3000/api/inventory/001/history  # history of one item
curl -X POST localhost:3000/api/inventory/reset-demo   # restore demo stock
docker exec -it warepath-postgres psql -U warepath -c "select * from movement_events order by id desc limit 10;"
```

## MQTT topics

| Topic | Message |
|---|---|
| `warepath/workers/W001/location` | `{"x":3,"y":4}` (whole numbers, x 0..6, y 0..8, not a shelf cell) |
| `warepath/items/001/event` | `{"type":"picked"}` (worker must be at the shelf) or `{"type":"moved","toShelf":"B4"}` |

Optional `"source":"simulator"` or `"esp32"` in any message. Invalid messages are rejected and
written to the `system_logs` table.

## Physical worker location

Set `WAREPATH_MODE=physical` and `MQTT_BROKER_URL` in the backend environment or `backend/.env`, then start or restart the backend. Use `mqtt://HOST:PORT` or `mqtts://HOST:PORT` for TLS with certificate verification. Set `MQTT_USERNAME` and `MQTT_PASSWORD` if the broker requires them. If the frontend URL changes, set `FRONTEND_URL` on the backend to the dashboard origin and `VITE_API_URL` on the frontend to the backend API URL.

Publish UTF-8 JSON such as `{"x":2,"y":3}` to `warepath/workers/W001/location`. Coordinates must be integers in the range `x=0..6`, `y=0..8`, excluding shelf cells. The dashboard waits for the first valid location. It receives `worker:location` Socket.IO events with the same worker object as `GET /api/workers`. The latest location survives page reloads while the backend runs. Collecting an item updates stock, and Clear Route clears the dashboard selection.

For a local test, run a broker bound to loopback, start the backend in physical mode, then publish from another terminal in `backend` with the dashboard open.

```powershell
# Broker terminal
npx.cmd --yes --package aedes-cli aedes start --host 127.0.0.1 --port 1883

# Backend terminal (in backend/)
$env:WAREPATH_MODE = 'physical'
$env:MQTT_BROKER_URL = 'mqtt://127.0.0.1:1883'
npm.cmd run dev

# Publisher terminal (in backend/)
node -e "const c=require('mqtt').connect('mqtt://127.0.0.1:1883'); c.once('connect',()=>c.publish('warepath/workers/W001/location',JSON.stringify({x:2,y:3}),{qos:1},()=>c.end()))"
```

Publish again with `{x:3,y:3}` to see the marker move. Refresh the dashboard to see the latest position again.

For a physical two-aisle pilot, follow the [ESP32 device setup](hardware/warepath_tracker/README.md).
