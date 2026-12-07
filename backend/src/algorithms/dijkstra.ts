import type { Point } from "../types";
import { gridWidth, gridHeight } from "../data/warehouse";

export function dijkstra(
  start: Point,
  end: Point,
  blocked: Point[],
  width = gridWidth,
  height = gridHeight
): Point[] {
  const key = (p: Point) => `${p.x},${p.y}`;
  const blockedSet = new Set(blocked.map(key));

  const distances = new Map<string, number>();
  const previous = new Map<string, Point>();
  const visited = new Set<string>();

  const queue: { point: Point; distance: number }[] = [
    { point: start, distance: 0 },
  ];

  distances.set(key(start), 0);

  const directions = [
    { x: 0, y: -1 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 1, y: 0 },
  ];

  while (queue.length > 0) {
    queue.sort((a, b) => a.distance - b.distance);

    const current = queue.shift()!;
    const currentKey = key(current.point);

    if (visited.has(currentKey)) continue;
    visited.add(currentKey);

    if (currentKey === key(end)) {
      const path: Point[] = [];
      let point: Point | undefined = end;

      while (point) {
        path.unshift(point);
        point = previous.get(key(point));
      }

      return path;
    }

    for (const direction of directions) {
      const next = {
        x: current.point.x + direction.x,
        y: current.point.y + direction.y,
      };

      const nextKey = key(next);

      if (
        next.x < 0 ||
        next.y < 0 ||
        next.x >= width ||
        next.y >= height ||
        blockedSet.has(nextKey) ||
        visited.has(nextKey)
      ) continue;

      const distance = current.distance + 1;

      if (distance < (distances.get(nextKey) ?? Infinity)) {
        distances.set(nextKey, distance);
        previous.set(nextKey, current.point);
        queue.push({ point: next, distance });
      }
    }
  }

  return [];
}
