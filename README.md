# WarePath

From the project root, run these in separate PowerShell terminals. Open [the dashboard](http://localhost:5173).

```powershell
cd backend
npm.cmd ci
npm.cmd run dev
```

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Simulation is the default and needs neither a broker nor a separate simulator.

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
