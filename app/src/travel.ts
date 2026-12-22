import type { MapObject, TravelTable, Vec3 } from "./types";

/**
 * Travel across the game map: object positions, trade lanes and jumps. Shared by the extractor,
 * which builds the flight-time table, and the app, which traces the path of a trip.
 *
 * The map becomes a graph. Its points are where bases dock, trade lane rings and jump
 * gates/holes. Inside a system you can cruise in a straight line between any two points;
 * along a trade lane you ride from any ring to any other ring of the same lane; a gate or
 * hole takes you to its partner in the next system.
 *
 * Speeds are FLCompanion's defaults, not values the engine reads from files (see
 * docs/research/commodity-price-data.md §1.6). Ignored for now: zones that slow you
 * (nebulae, asteroid fields) and obstacles in the straight cruise line.
 */
export const TRAVEL = {
  /** Metres per second at cruise. */
  cruise: 300,
  /** Metres per second inside a trade lane. */
  lane: 2000,
  /** Seconds to line up with a ring and enter the lane. */
  laneEntry: 10,
  /** Seconds through a jump gate or hole. */
  jump: 15,
  /** Seconds to dock on arrival. */
  dock: 20,
};

export type Via = "cruise" | "lane" | "jump";

/** One point of a trip: where you are, and how you got there from the point before. */
export interface PathStep {
  object: MapObject;
  via?: Via;
}

export interface Path {
  steps: PathStep[];
  /** Seconds, docking at the end included. */
  seconds: number;
}

interface Edge {
  to: number;
  seconds: number;
  via: Via;
}

export interface TravelGraph {
  points: MapObject[];
  edges: Edge[][];
  bySystem: Map<string, number[]>;
  dockPoint: Map<string, number>;
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function buildGraph(objects: MapObject[]): TravelGraph {
  // Graph points: docking objects, gates and holes, lane rings, and objects a gate leads to.
  const byKey = new Map(objects.map((o) => [`${o.system}|${o.nickname}`, o]));
  const points: MapObject[] = [];
  const index = new Map<string, number>();
  const add = (o: MapObject | undefined) => {
    if (!o) return undefined;
    const key = `${o.system}|${o.nickname}`;
    if (!index.has(key)) {
      index.set(key, points.length);
      points.push(o);
    }
    return index.get(key)!;
  };

  const dockPoint = new Map<string, number>();
  for (const o of objects) {
    if (o.docksAt && !dockPoint.has(o.docksAt)) dockPoint.set(o.docksAt, add(o)!);
    if (o.goto || o.nextRing) add(o);
  }

  // Explicit edges: jumps, and lane rides between any two rings of a lane.
  const edges: Edge[][] = [];
  const link = (from: number, to: number, seconds: number, via: Via) => (edges[from] ??= []).push({ to, seconds, via });

  for (const o of objects) {
    if (!o.goto) continue;
    const from = index.get(`${o.system}|${o.nickname}`)!;
    const to = add(byKey.get(`${o.goto.system}|${o.goto.object}`));
    if (to !== undefined) link(from, to, TRAVEL.jump, "jump");
  }

  const hasPrev = new Set(objects.filter((o) => o.nextRing).map((o) => `${o.system}|${o.nextRing}`));
  for (const start of objects) {
    if (!start.nextRing || hasPrev.has(`${start.system}|${start.nickname}`)) continue;
    // Walk the lane from its first ring, adding up the distance along it.
    const lane: { point: number; along: number }[] = [];
    const seen = new Set<string>();
    let ring: MapObject | undefined = start;
    let along = 0;
    while (ring && !seen.has(ring.nickname)) {
      seen.add(ring.nickname);
      const previous = lane.at(-1);
      if (previous) along += distance(points[previous.point]!.pos, ring.pos);
      lane.push({ point: add(ring)!, along });
      ring = ring.nextRing ? byKey.get(`${ring.system}|${ring.nextRing}`) : undefined;
    }
    for (const a of lane) {
      for (const b of lane) {
        if (a !== b) link(a.point, b.point, TRAVEL.laneEntry + Math.abs(a.along - b.along) / TRAVEL.lane, "lane");
      }
    }
  }

  // Cruise edges are implicit: every point reaches every other point of its system.
  const bySystem = new Map<string, number[]>();
  points.forEach((p, i) => bySystem.set(p.system, [...(bySystem.get(p.system) ?? []), i]));
  return { points, edges, bySystem, dockPoint };
}

/** Seconds between every pair of bases, docking included; -1 when there is no path. */
export function travelTimes(objects: MapObject[], baseIds: string[]): TravelTable {
  const graph = buildGraph(objects);
  const seconds: number[] = [];
  for (const from of baseIds) {
    const start = graph.dockPoint.get(from);
    const best = start === undefined ? undefined : shortestFrom(graph, start).best;
    for (const to of baseIds) {
      const end = graph.dockPoint.get(to);
      if (from === to) seconds.push(0);
      else if (!best || end === undefined || !Number.isFinite(best[end]!)) seconds.push(-1);
      else seconds.push(Math.round(best[end]! + TRAVEL.dock));
    }
  }
  return { bases: baseIds, seconds };
}

/** The fastest path from one base to another, or undefined if there is none. */
export function shortestPath(graph: TravelGraph, fromBase: string, toBase: string): Path | undefined {
  const start = graph.dockPoint.get(fromBase);
  const end = graph.dockPoint.get(toBase);
  if (start === undefined || end === undefined) return undefined;
  if (start === end) return { steps: [{ object: graph.points[start]! }], seconds: 0 };
  const { best, previous, via } = shortestFrom(graph, start);
  if (!Number.isFinite(best[end]!)) return undefined;
  const steps: PathStep[] = [];
  for (let at = end; at !== -1; at = previous[at]!) steps.unshift({ object: graph.points[at]!, via: via[at] });
  return { steps, seconds: Math.round(best[end]! + TRAVEL.dock) };
}

/** Dijkstra over explicit edges plus cruise between all points of a system. */
function shortestFrom({ points, edges, bySystem }: TravelGraph, start: number) {
  const best = new Array<number>(points.length).fill(Infinity);
  const previous = new Int32Array(points.length).fill(-1);
  const via: (Via | undefined)[] = new Array(points.length);
  const done = new Uint8Array(points.length);
  best[start] = 0;
  const heap = new MinHeap();
  heap.push(0, start);
  while (heap.size) {
    const [time, at] = heap.pop()!;
    if (done[at]) continue;
    done[at] = 1;
    const here = points[at]!;
    const relax = (to: number, cost: number, how: Via) => {
      if (time + cost < best[to]!) {
        best[to] = time + cost;
        previous[to] = at;
        via[to] = how;
        heap.push(best[to]!, to);
      }
    };
    for (const to of bySystem.get(here.system) ?? []) {
      if (!done[to]) relax(to, distance(here.pos, points[to]!.pos) / TRAVEL.cruise, "cruise");
    }
    for (const edge of edges[at] ?? []) if (!done[edge.to]) relax(edge.to, edge.seconds, edge.via);
  }
  return { best, previous, via };
}

class MinHeap {
  private items: [number, number][] = [];

  get size() {
    return this.items.length;
  }

  push(key: number, value: number) {
    const items = this.items;
    items.push([key, value]);
    for (let i = items.length - 1; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (items[parent]![0] <= items[i]![0]) break;
      [items[parent], items[i]] = [items[i]!, items[parent]!];
      i = parent;
    }
  }

  pop(): [number, number] | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length && last) {
      items[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && items[l]![0] < items[smallest]![0]) smallest = l;
        if (r < items.length && items[r]![0] < items[smallest]![0]) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i]!, items[smallest]!];
        i = smallest;
      }
    }
    return top;
  }
}
