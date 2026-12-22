import { describe, expect, it } from "vitest";
import { findGoTo } from "./go-to";
import { findLoops, nextLap } from "./loops";
import { figures, legProfit, routeKey, stopsOf, type Route } from "./route";
import type { Universe } from "./types";

/**
 * Five bases with their own flight times. a, b and c trade in a ring; d is a pointless stop next
 * to a; far is on its own system's edge.
 */
const ids = ["a", "b", "c", "d", "far"];
const minutes = [
  [0, 5, 5, 1, 20],
  [5, 0, 5, 5, 20],
  [5, 5, 0, 5, 20],
  [1, 5, 5, 0, 20],
  [20, 20, 20, 20, 0],
];
const universe: Universe = {
  meta: { source: "test" },
  systems: ids.map((id) => ({ id: `s-${id}`, name: id })),
  connections: ids.slice(1).map((id) => ["s-a", `s-${id}`]),
  factions: [{ id: "f", name: "F" }],
  commodities: ["ab", "bc", "ca", "ba"].map((id) => ({ id, name: id, volume: 1 })),
  bases: ids.map((id) => ({ id, name: id, system: `s-${id}`, faction: "f" })),
  market: [
    ...[["ab", "a", "b", 100, 200], ["bc", "b", "c", 100, 200], ["ca", "c", "a", 100, 200], ["ba", "b", "a", 100, 110]].flatMap(
      ([commodity, from, to, buy, sell]) => [
        { commodity: commodity as string, base: from as string, price: buy as number, sells: true },
        { commodity: commodity as string, base: to as string, price: sell as number, sells: false },
      ],
    ),
  ],
  travel: { bases: ids, seconds: minutes.flat().map((m) => m * 60) },
};
const rich = { accessible: new Set(ids), hold: 10, credits: 1_000_000 };
const stops = (r: Route) => stopsOf(r.legs.filter((l) => l.part === "main")).join("");

describe("findLoops", () => {
  it("ranks loops by profit per minute and starts them closest to the player", () => {
    const [first] = findLoops(universe, { ...rich, here: "b", maxStops: 3 });
    // 3 × 1 000 in 15 minutes, against 1 100 in 10 for a-b-a.
    expect(stops(first!.best)).toBe("bcab");
    expect(figures(first!.best)).toMatchObject({ profit: 3000, minutes: 15, profitPerMinute: 200, approach: 0 });
  });

  it("leaves the approach out of the figures but keeps it as a leg", () => {
    const [first] = findLoops(universe, { ...rich, here: "d", maxStops: 3 });
    expect(first!.best.legs.map((l) => `${l.from}${l.to}:${l.part}`)).toEqual(["da:approach", "ab:main", "bc:main", "ca:main"]);
    expect(figures(first!.best)).toMatchObject({ minutes: 15, approach: 1 });
  });

  it("can stop at two stops, with an empty leg back", () => {
    const loops = findLoops(universe, { ...rich, here: "c", maxStops: 2 }).map((g) => g.best);
    expect(loops.every((r) => r.legs.filter((l) => l.part === "main").length === 2)).toBe(true);
    const bc = loops.find((r) => stops(r) === "cbc")!;
    expect(bc.legs.map((l) => l.cargo?.commodity)).toEqual([undefined, "bc"]);
  });

  it("drops a longer loop when leaving a stop out earns more per minute", () => {
    // d adds a minute and no profit to a-b-a.
    const all = findLoops(universe, { ...rich, here: "a", maxStops: 3 }).flatMap((g) => [g.best, ...g.similar]);
    expect(all.some((r) => stops(r).includes("d") && r.legs.length === 3)).toBe(false);
  });

  it("can insist on the current base, and starts there", () => {
    const loops = findLoops(universe, { ...rich, here: "c", maxStops: 3, throughHere: true });
    expect(loops.length).toBeGreaterThan(0);
    expect(loops.every((g) => stops(g.best).startsWith("c") && g.best.legs[0]!.part === "main")).toBe(true);
  });

  it("spends what each leg earns on the next", () => {
    // 100 credits buy 1 unit, sold for 200; that buys 2, then 4: 800 at the end.
    const [first] = findLoops(universe, { ...rich, here: "a", credits: 100, maxStops: 3 });
    expect(first!.best.legs.map((l) => l.cargo?.units)).toEqual([1, 2, 4]);
    expect(figures(first!.best).profit).toBe(700);
  });

  it("keeps to open bases and wanted goods", () => {
    const closed = findLoops(universe, { ...rich, here: "a", accessible: new Set(["b"]), maxStops: 3 });
    expect(closed.map((g) => stops(g.best))).toEqual(["aba"]);
    const avoiding = findLoops(universe, { ...rich, here: "a", maxStops: 3, avoid: new Set(["ab", "bc", "ca", "ba"]) });
    expect(avoiding).toEqual([]);
  });

  it("folds loops through the same systems under the best one", () => {
    const twin: Universe = { ...universe, systems: [...universe.systems], bases: universe.bases.map((b) => (b.id === "d" ? { ...b, system: "s-a" } : b)) };
    twin.market = [...twin.market, { commodity: "ab", base: "d", price: 120, sells: true }, { commodity: "ca", base: "d", price: 190, sells: false }];
    const groups = findLoops(twin, { ...rich, here: "a", maxStops: 3 });
    expect(stops(groups[0]!.best)).toBe("abca");
    expect(groups[0]!.similar.map(stops)).toContain("dbcd");
  });

  it("finds the same best loop as trying every one", () => {
    // A repeatable jumble of prices and times over eight bases.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const names = [..."abcdefgh"];
    const jumble: Universe = {
      ...universe,
      systems: names.map((id) => ({ id, name: id })),
      connections: names.slice(1).map((id, i) => [names[i]!, id]),
      bases: names.map((id) => ({ id, name: id, system: id, faction: "f" })),
      commodities: ["x", "y", "z"].map((id) => ({ id, name: id, volume: 1, decaySeconds: id === "z" ? 60 : undefined })),
      market: names.flatMap((base) => ["x", "y", "z"].map((commodity) => ({ base, commodity, price: 10 + Math.floor(random() * 300), sells: random() < 0.5 }))),
      travel: { bases: names, seconds: names.flatMap((a) => names.map((b) => (a === b ? 0 : 60 + Math.floor(random() * 900)))) },
    };
    const at = (a: string, b: string) => jumble.travel!.seconds[names.indexOf(a) * 8 + names.indexOf(b)]!;
    const price = (base: string, c: string) => jumble.market.find((m) => m.base === base && m.commodity === c)!;
    for (const credits of [150, 2_000, 1_000_000]) {
      const lapRate = (lap: string[]) => {
        let wallet = credits;
        let seconds = 0;
        lap.forEach((from, n) => {
          const to = lap[(n + 1) % lap.length]!;
          seconds += at(from, to);
          wallet += Math.max(0, ...["x", "y", "z"].filter((c) => price(from, c).sells).map((c) => {
            const units = Math.min(20, Math.floor(wallet / price(from, c).price));
            const lost = c === "z" ? Math.min(units, Math.floor(at(from, to) / 60)) : 0;
            return (units - lost) * price(to, c).price - units * price(from, c).price;
          }));
        });
        return ((wallet - credits) / seconds) * 60;
      };
      const every = names.flatMap((a) => names.flatMap((b) => (a === b ? [] : [[a, b], ...names.filter((c) => c !== a && c !== b).map((c) => [a, b, c])])));
      const best = Math.max(...every.map(lapRate));
      const [first] = findLoops(jumble, { here: "a", accessible: new Set(names), hold: 20, credits, maxStops: 3 });
      expect(figures(first!.best).profitPerMinute).toBeCloseTo(best, 6);
    }
  });
});

describe("nextLap", () => {
  it("reloads a loop for the credits the player has now, without the approach", () => {
    const [first] = findLoops(universe, { ...rich, here: "d", credits: 100, maxStops: 3 });
    const next = nextLap(universe, first!.best, { ...rich, here: "a", credits: 100_000 });
    expect(next.legs.map((l) => l.part)).toEqual(["main", "main", "main"]);
    expect(next.legs.every((l) => l.cargo?.units === 10)).toBe(true);
  });

  it("keeps the last lap when nothing is affordable", () => {
    const [first] = findLoops(universe, { ...rich, here: "a", maxStops: 3 });
    expect(figures(nextLap(universe, first!.best, { ...rich, here: "a", credits: 0 })).profit).toBe(3000);
  });
});

describe("findGoTo", () => {
  const query = { ...rich, from: "a", to: "c", part: "main" as const };

  it("offers the direct way, then stops that earn more within the detour", () => {
    const options = findGoTo(universe, { ...query, maxDetour: 5 });
    // Directly there's nothing to sell; through b both legs pay.
    expect(options.map((o) => [o.added, o.profit, o.detour])).toEqual([[0, 0, 0], [1, 2000, 5]]);
    expect(options[1]!.legs.map(legProfit)).toEqual([1000, 1000]);
  });

  it("leaves out ways longer than the detour allows", () => {
    expect(findGoTo(universe, { ...query, maxDetour: 4.9 }).map((o) => o.added)).toEqual([0]);
  });

  it("counts hassle in the detour", () => {
    const hassle = { secondsPerJump: 0, secondsPerStop: 60 };
    expect(findGoTo(universe, { ...query, maxDetour: 5, hassle }).map((o) => o.added)).toEqual([0]);
    expect(findGoTo(universe, { ...query, maxDetour: 6, hassle })[1]).toMatchObject({ added: 1, detour: 6 });
  });

  it("goes to a closed destination but doesn't stop at closed bases on the way", () => {
    expect(findGoTo(universe, { ...query, accessible: new Set(), maxDetour: 30 }).map((o) => o.added)).toEqual([0]);
    expect(findGoTo(universe, { ...query, accessible: new Set(["b"]), maxDetour: 30 }).map((o) => o.added)).toEqual([0, 1]);
  });

  it("has nothing to offer when already there", () => {
    expect(findGoTo(universe, { ...query, to: "a", maxDetour: 10 })).toEqual([]);
  });
});

describe("routeKey", () => {
  it("ignores amounts but not goods", () => {
    const rate = (credits: number) => routeKey(findLoops(universe, { ...rich, credits, here: "a", maxStops: 3 })[0]!.best);
    expect(rate(100)).toBe(rate(100_000));
  });
});
