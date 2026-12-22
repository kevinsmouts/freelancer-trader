import { describe, expect, it } from "vitest";
import { buildGraph, shortestPath, TRAVEL, travelTimes } from "./travel";
import type { MapObject } from "./types";

// System a: two bases, a trade lane, and a gate to system b. System c can't be reached.
//
//   a1 (0) ── r1 (3 000) ══ lane ══ r2 (43 000) ── gate (46 000)  ⇒  b: gate (0) ── b1 (600)
const objects: MapObject[] = [
  { system: "a", nickname: "a1_dock", kind: "base", pos: [0, 0, 0], docksAt: "a1" },
  { system: "a", nickname: "a2_dock", kind: "base", pos: [900, 0, 0], docksAt: "a2" },
  { system: "a", nickname: "r1", kind: "ring", pos: [3000, 0, 0], nextRing: "r2" },
  { system: "a", nickname: "r2", kind: "ring", pos: [43000, 0, 0] },
  { system: "a", nickname: "a_to_b", kind: "gate", pos: [46000, 0, 0], goto: { system: "b", object: "b_to_a" } },
  { system: "b", nickname: "b_to_a", kind: "gate", pos: [0, 0, 0], goto: { system: "a", object: "a_to_b" } },
  { system: "b", nickname: "b1_dock", kind: "base", pos: [600, 0, 0], docksAt: "b1" },
  { system: "c", nickname: "c1_dock", kind: "base", pos: [0, 0, 0], docksAt: "c1" },
];

const table = travelTimes(objects, ["a1", "a2", "b1", "c1"]);
const time = (from: string, to: string) =>
  table.seconds[table.bases.indexOf(from) * table.bases.length + table.bases.indexOf(to)];

describe("travelTimes", () => {
  it("cruises straight between bases in one system, then docks", () => {
    expect(time("a1", "a2")).toBe(Math.round(900 / TRAVEL.cruise + TRAVEL.dock));
  });

  it("takes the trade lane and the gate when that's faster than cruising", () => {
    const expected =
      3000 / TRAVEL.cruise + // a1 to the first ring
      TRAVEL.laneEntry + 40000 / TRAVEL.lane + // along the lane
      3000 / TRAVEL.cruise + // last ring to the gate
      TRAVEL.jump +
      600 / TRAVEL.cruise + // gate to b1
      TRAVEL.dock;
    expect(time("a1", "b1")).toBe(Math.round(expected));
    expect(expected).toBeLessThan(46000 / TRAVEL.cruise); // cruising the whole way would be slower
  });

  it("rides lanes both ways", () => {
    expect(time("b1", "a1")).toBe(time("a1", "b1"));
  });

  it("marks bases with no path as unreachable, and a base to itself as 0", () => {
    expect(time("a1", "c1")).toBe(-1);
    expect(time("c1", "a1")).toBe(-1);
    expect(time("a1", "a1")).toBe(0);
  });

  it("traces the path it times: cruise to the lane, ride it, cruise to the gate, jump, cruise in", () => {
    const path = shortestPath(buildGraph(objects), "a1", "b1")!;
    expect(path.steps.map((s) => s.object.nickname)).toEqual(["a1_dock", "r1", "r2", "a_to_b", "b_to_a", "b1_dock"]);
    expect(path.steps.map((s) => s.via)).toEqual([undefined, "cruise", "lane", "cruise", "jump", "cruise"]);
    expect(path.seconds).toBe(time("a1", "b1"));
    expect(shortestPath(buildGraph(objects), "a1", "c1")).toBeUndefined();
  });
});
