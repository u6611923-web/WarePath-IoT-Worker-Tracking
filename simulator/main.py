"""WarePath simulator: a virtual worker walking around the warehouse and picking items.

It publishes the SAME MQTT topics and message formats as the ESP32 tracker, so the
backend cannot tell the difference (and the real hardware is a drop-in replacement):

    warepath/workers/W001/location   {"x": 3, "y": 4}
    warepath/items/001/event         {"type": "picked"}

The backend can also send the worker a pick list on:

    warepath/workers/W001/tasks      {"listId": 3, "stops": [{"itemId": "001", "shelf": "A1"}, ...]}

The simulator then walks those stops in the given order. Without a list it wanders:
it picks random items that are still in stock (it asks the backend API for stock).

Usage (from the project root):
    pip install -r simulator/requirements.txt
    python3 simulator/main.py                     # follow pick lists, otherwise wander
    python3 simulator/main.py --wait-for-lists    # stand still until a pick list arrives
    python3 simulator/main.py --bad-data          # also send invalid data on purpose
    python3 simulator/main.py --picks 3 --speed 0.3
"""
import argparse
import json
import random
import sys
import threading
import time
import urllib.request
from collections import deque
from urllib.parse import urlparse

import paho.mqtt.client as mqtt

# ---- Warehouse layout (must match backend/src/data/warehouse.ts) ----
GRID_W, GRID_H = 7, 9
START = (3, 7)
WORKER_ID = "W001"
TASKS_TOPIC = f"warepath/workers/{WORKER_ID}/tasks"
SHELVES = {f"A{n}": (1, n) for n in range(1, 7)} | {f"B{n}": (5, n) for n in range(1, 7)}
ITEMS = {  # item id -> shelf
    "001": "A1", "002": "A2", "003": "A3",
    "004": "B1", "005": "B2", "006": "B3",
}


def access_cell(shelf: str) -> tuple[int, int]:
    """Cell the worker stands on to reach a shelf: right of A shelves, left of B shelves."""
    x, y = SHELVES[shelf]
    return (x + 1, y) if shelf.startswith("A") else (x - 1, y)


def shortest_path(start, goal, layout=None):
    """Breadth-first search on the grid, avoiding shelves."""
    width, height = (len(layout[0]), len(layout)) if layout else (GRID_W, GRID_H)
    blocked = (set(SHELVES.values()) if not layout else
               {(x, y) for y, row in enumerate(layout) for x, value in enumerate(row) if value >= -1})
    queue, came_from = deque([start]), {start: None}
    while queue:
        cell = queue.popleft()
        if cell == goal:
            path = []
            while cell is not None:
                path.append(cell)
                cell = came_from[cell]
            return path[::-1]
        x, y = cell
        for nxt in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if (0 <= nxt[0] < width and 0 <= nxt[1] < height
                    and nxt not in blocked and nxt not in came_from):
                came_from[nxt] = cell
                queue.append(nxt)
    return [start]


class Simulator:
    def __init__(self, args):
        self.args = args
        self.rng = random.Random(args.seed)
        self.position = START
        self.stops: list[tuple[str, str]] = []
        self.list_id = None
        self.lock = threading.Lock()
        self.announced_waiting = False
        self.announced_empty = False
        self.layout = None
        self.pickup_cells = {}
        try:
            with urllib.request.urlopen(args.api.rstrip("/") + "/api/routes/layout", timeout=2) as response:
                data = json.load(response)
            if data["cells"]:
                with urllib.request.urlopen(args.api.rstrip("/") + "/api/routes/shelves", timeout=2) as response:
                    self.pickup_cells = {shelf["id"]: (shelf["access"]["x"], shelf["access"]["y"])
                                         for shelf in json.load(response)}
                self.layout = data["cells"]
                self.position = data["start"]["x"], data["start"]["y"]
        except (OSError, ValueError, KeyError, TypeError):
            pass
        host, port = self.parse_broker(args.broker)
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="warepath-simulator")
        self.client.on_connect = self.on_connect
        self.client.on_message = self.on_message
        try:
            self.client.connect(host, port, keepalive=30)
        except OSError as error:
            sys.exit(f"Cannot reach the MQTT broker at {host}:{port} ({error}).\n"
                     "Start it with:  docker compose up -d")
        self.client.loop_start()

    def on_connect(self, client, userdata, flags, reason_code, properties):
        client.subscribe(TASKS_TOPIC, qos=1)

    def on_message(self, client, userdata, message):
        """A pick list (or an empty list = nothing to do) from the backend."""
        try:
            data = json.loads(message.payload.decode("utf-8"))
            stops = [(stop["itemId"], stop["shelf"]) for stop in data.get("stops", [])
                     if isinstance(stop.get("itemId"), str)
                     and stop.get("shelf") in (self.pickup_cells if self.layout else SHELVES)]
        except (ValueError, KeyError, AttributeError):
            return
        with self.lock:
            self.list_id = data.get("listId")
            self.stops = stops
        if stops:
            print(f"\n[pick list #{self.list_id}] received stops: {', '.join(item for item, _ in stops)}")

    def fetch_stock(self):
        """Current stock per item id from the backend API, or None if it cannot be reached."""
        try:
            url = self.args.api.rstrip("/") + "/api/inventory"
            with urllib.request.urlopen(url, timeout=2) as response:
                return [(item["id"], item["shelf"]) for item in json.load(response)
                        if item["quantity"] > 0 and item["shelf"] in (self.pickup_cells if self.layout else SHELVES)]
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def next_item(self):
        """Pick list stop first; otherwise a random item that is in stock; None = nothing to do."""
        with self.lock:
            if self.stops:
                self.announced_waiting = False
                return self.stops[0]
        if self.args.wait_for_lists:
            if not self.announced_waiting:
                print("Waiting for a pick list (create and start one on the dashboard)...")
                self.announced_waiting = True
            return None
        stock = self.fetch_stock()
        choices = (list(ITEMS.items()) if not self.layout else []) if stock is None else stock
        if not choices:
            if not self.announced_empty:
                print("Everything is out of stock. Restock with:  curl -X POST localhost:3000/api/inventory/reset-demo")
                self.announced_empty = True
            return None
        self.announced_empty = False
        return self.rng.choice(choices)

    @staticmethod
    def parse_broker(value: str):
        parsed = urlparse(value if "://" in value else f"mqtt://{value}")
        return parsed.hostname or "127.0.0.1", parsed.port or 1883

    def publish(self, topic: str, payload, label: str = ""):
        text = payload if isinstance(payload, str) else json.dumps(payload)
        self.client.publish(topic, text, qos=1).wait_for_publish(timeout=5)
        print(f"  -> {topic}  {text}{'   <-- ' + label if label else ''}")

    def publish_location(self, cell):
        x, y = cell
        self.publish(f"warepath/workers/{WORKER_ID}/location",
                     {"x": x, "y": y, "source": "simulator"})

    def publish_pick(self, item_id):
        self.publish(f"warepath/items/{item_id}/event",
                     {"type": "picked", "source": "simulator"})

    def maybe_send_bad_data(self):
        """With --bad-data, occasionally publish something the backend must reject."""
        if not self.args.bad_data or self.rng.random() > 0.2:
            return
        bad = self.rng.choice(["outside", "shelf", "malformed", "stranger", "far_pick"])
        loc = f"warepath/workers/{WORKER_ID}/location"
        if bad == "outside":
            self.publish(loc, {"x": 12, "y": 4}, "BAD: outside the warehouse")
        elif bad == "shelf":
            self.publish(loc, {"x": 1, "y": 3}, "BAD: inside a shelf")
        elif bad == "malformed":
            self.publish(loc, "{not json", "BAD: malformed message")
        elif bad == "stranger":
            self.publish("warepath/workers/W999/location", {"x": 3, "y": 3}, "BAD: unknown worker")
        else:
            item = self.rng.choice(list(ITEMS))
            if self.position != access_cell(ITEMS[item]):
                self.publish(f"warepath/items/{item}/event", {"type": "picked"},
                             "BAD: pick while not at the shelf")

    def run(self):
        print(f"Simulator running as {WORKER_ID}. Press Ctrl+C to stop.")
        self.publish_location(self.position)
        picks = 0
        while self.args.picks == 0 or picks < self.args.picks:
            stop = self.next_item()
            if stop is None:
                time.sleep(1.0)
                continue
            item, shelf = stop
            goal = self.pickup_cells[shelf] if self.layout else access_cell(shelf)
            print(f"\nNext: item {item} on shelf {shelf}, walking to {goal}")
            for cell in shortest_path(self.position, goal, self.layout)[1:]:
                time.sleep(self.args.speed)
                self.position = cell
                self.publish_location(cell)
                if not self.layout:
                    self.maybe_send_bad_data()
            time.sleep(self.args.pick_delay)
            self.publish_pick(item)
            with self.lock:
                if stop in self.stops:
                    self.stops.remove(stop)
            picks += 1
        print(f"\nDone: {picks} picks.")

    def stop(self):
        self.client.loop_stop()
        self.client.disconnect()


def main():
    parser = argparse.ArgumentParser(description="WarePath worker simulator")
    parser.add_argument("--broker", default="mqtt://127.0.0.1:1883", help="MQTT broker URL")
    parser.add_argument("--speed", type=float, default=1.0, help="seconds per grid step")
    parser.add_argument("--pick-delay", type=float, default=1.5, help="seconds before each pick")
    parser.add_argument("--picks", type=int, default=0, help="stop after N picks (0 = forever)")
    parser.add_argument("--api", default="http://127.0.0.1:3000", help="backend URL (used to read stock)")
    parser.add_argument("--wait-for-lists", action="store_true",
                        help="do nothing until the backend sends a pick list")
    parser.add_argument("--bad-data", action="store_true", help="also publish invalid messages")
    parser.add_argument("--seed", type=int, default=None, help="random seed for repeatable runs")
    simulator = Simulator(parser.parse_args())
    try:
        simulator.run()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        simulator.stop()


if __name__ == "__main__":
    main()
