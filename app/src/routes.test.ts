import { describe, expect, it } from "vitest";
import { findRoutes, jumpTable } from "./routes";
import type { Universe } from "./types";

// Three systems in a line: a - b - c, plus an unconnected system z.
const universe: Universe = {
  meta: { source: "test" },
  systems: [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
    { id: "z", name: "Z" },
  ],
  connections: [
    ["a", "b"],
    ["b", "c"],
  ],
  factions: [{ id: "f", name: "F" }],
  commodities: [
    { id: "ore", name: "Ore", volume: 1 },
    { id: "hull", name: "Hull", volume: 2 },
    // Loses a unit every 60 seconds.
    { id: "fish", name: "Fish", volume: 1, decaySeconds: 60 },
  ],
  bases: [
    { id: "a1", name: "A1", system: "a", faction: "f" },
    { id: "a2", name: "A2", system: "a", faction: "f" },
    { id: "c1", name: "C1", system: "c", faction: "f" },
    { id: "z1", name: "Z1", system: "z", faction: "f" },
  ],
  market: [
    { base: "a1", commodity: "ore", price: 100, sells: true },
    { base: "a2", commodity: "ore", price: 150, sells: false },
    { base: "c1", commodity: "ore", price: 300, sells: false },
    { base: "z1", commodity: "ore", price: 1000, sells: false },
    { base: "a1", commodity: "hull", price: 50, sells: true },
    { base: "a2", commodity: "hull", price: 80, sells: false },
    { base: "a2", commodity: "fish", price: 10, sells: true },
    { base: "a1", commodity: "fish", price: 30, sells: false },
    { base: "c1", commodity: "fish", price: 300, sells: false },
  ],
};

const travel = { minutesWithinSystem: 2, minutesPerJump: 5 };
const all = new Set(universe.bases.map((b) => b.id));

describe("jumpTable", () => {
  it("counts jumps between connected systems and leaves out unconnected ones", () => {
    const t = jumpTable(universe);
    expect(t.get("a")?.get("c")).toBe(2);
    expect(t.get("c")?.get("a")).toBe(2);
    expect(t.get("a")?.has("z")).toBe(false);
  });
});

describe("findRoutes", () => {
  it("ranks by profit per trip by default", () => {
    const routes = findRoutes(universe, { here: "a1", accessible: all, hold: 10, credits: 100_000, travel });
    // a1 -> c1: 10 x 200 = 2000. a1 -> a2: 10 x 50 = 500. Hull a1 -> a2: 5 x 30 = 150.
    expect(routes.filter((r) => r.commodity.id !== "fish").map((r) => `${r.commodity.id}:${r.sellAt.id}`)).toEqual(["ore:c1", "ore:a2", "hull:a2"]);
  });

  it("can rank by profit per minute instead", () => {
    const routes = findRoutes(universe, { here: "a1", accessible: all, hold: 10, credits: 100_000, travel, rankBy: "profitPerMinute" });
    // a1 -> a2: 10 x 50 = 500 in 2 min = 250/min. a1 -> c1: 10 x 200 = 2000 in 12 min = 166/min.
    expect(routes.filter((r) => r.commodity.id !== "fish").map((r) => `${r.commodity.id}:${r.sellAt.id}`)).toEqual(["ore:a2", "ore:c1", "hull:a2"]);
    expect(routes[0]).toMatchObject({ units: 10, profit: 500, minutesToBuy: 0, minutesToSell: 2 });
    expect(routes[1]).toMatchObject({ profit: 2000, minutesToSell: 12 });
  });

  it("only docks at accessible bases, plus the one you are at", () => {
    const routes = findRoutes(universe, { here: "a1", accessible: new Set(["c1"]), hold: 10, credits: 100_000, travel });
    expect(routes.map((r) => r.sellAt.id)).toEqual(["c1"]);
  });

  it("skips bases in systems you cannot reach", () => {
    const routes = findRoutes(universe, { here: "a1", accessible: all, hold: 10, credits: 100_000, travel });
    expect(routes.some((r) => r.sellAt.id === "z1")).toBe(false);
  });

  it("limits units by hold space and commodity volume", () => {
    const routes = findRoutes(universe, { here: "a1", accessible: all, hold: 9, credits: 100_000, travel });
    expect(routes.find((r) => r.commodity.id === "hull")?.units).toBe(4);
  });

  it("limits units by credits", () => {
    const routes = findRoutes(universe, { here: "a1", accessible: all, hold: 10, credits: 350, travel });
    expect(routes.find((r) => r.commodity.id === "ore")?.units).toBe(3);
  });

  it("counts the trip to the buy base when you are elsewhere", () => {
    const routes = findRoutes(universe, { here: "c1", accessible: all, hold: 10, credits: 100_000, travel });
    const r = routes.find((x) => x.commodity.id === "ore" && x.sellAt.id === "a2");
    expect(r).toMatchObject({ minutesToBuy: 12, minutesToSell: 2 });
    expect(r?.profitPerMinute).toBeCloseTo(500 / 14);
  });

  it("subtracts perishable cargo that decays on the way to the sale", () => {
    const routes = findRoutes(universe, { here: "a2", accessible: all, hold: 10, credits: 100_000, travel });
    // a2 -> a1 is 2 min: 2 of 10 fish lost, 8 x 30 - 10 x 10 = 140.
    expect(routes.find((r) => r.commodity.id === "fish" && r.sellAt.id === "a1")).toMatchObject({ unitsLost: 2, profit: 140 });
    // a2 -> c1 is 12 min: every fish rots, so the trade is dropped.
    expect(routes.some((r) => r.commodity.id === "fish" && r.sellAt.id === "c1")).toBe(false);
  });

  it("drops a perishable trade that decay makes unprofitable", () => {
    const slow = { minutesWithinSystem: 7, minutesPerJump: 5 };
    // 7 min: 7 of 10 lost, 3 x 30 - 10 x 10 = -10.
    const routes = findRoutes(universe, { here: "a2", accessible: all, hold: 10, credits: 100_000, travel: slow });
    expect(routes.some((r) => r.commodity.id === "fish")).toBe(false);
  });

  it("uses the data's flight times when it has them", () => {
    const withTimes: Universe = {
      ...universe,
      // a1 → a2 takes 5 min, a1 → c1 takes 1 min; c1 → a2 has no path.
      travel: { bases: ["a1", "a2", "c1"], seconds: [0, 300, 60, 300, 0, 60, 60, -1, 0] },
    };
    const routes = findRoutes(withTimes, { here: "a1", accessible: all, hold: 10, credits: 100_000, travel });
    expect(routes.find((r) => r.commodity.id === "ore" && r.sellAt.id === "a2")?.minutesToSell).toBe(5);
    expect(routes.find((r) => r.commodity.id === "ore" && r.sellAt.id === "c1")?.minutesToSell).toBe(1);
    // z1 isn't in the table, so it can't be reached.
    expect(routes.some((r) => r.sellAt.id === "z1")).toBe(false);
  });
});
