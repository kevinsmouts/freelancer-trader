import { beforeEach, describe, expect, it } from "vitest";
import * as book from "./logbook";
import type { Route } from "./route";
import type { Universe } from "./types";

const leg = (from: string, to: string) => ({ from, to, part: "main" as const, flying: 1, hassle: 0 });
const trip: Route = { kind: "trade", legs: [leg("a", "b")] };
const loop: Route = { kind: "loop", legs: [leg("a", "b"), leg("b", "a")] };
const universe = {
  meta: { source: "test" }, systems: [], connections: [], factions: [], commodities: [], market: [],
  bases: ["a", "b"].map((id) => ({ id, name: id, system: "s", faction: "f" })),
} satisfies Universe;

describe("logbook", () => {
  it("sets the route under way aside when another starts, and can go back to it", () => {
    let log = book.startFlight(book.EMPTY_LOGBOOK, loop, 1);
    log = book.setDone(log, log.current!, 1, 2);
    const first = log.current!;
    log = book.startFlight(log, trip, 3);
    expect(log.entries.map((e) => e.route.kind)).toEqual(["trade", "loop"]);
    log = book.resumeFlight(log, first);
    expect(book.currentFlight(log)).toMatchObject({ done: 1, route: { kind: "loop" } });
  });

  it("finishes a trip with its last leg, and takes that back when the leg is unticked", () => {
    let log = book.startFlight(book.EMPTY_LOGBOOK, trip, 1);
    log = book.setDone(log, log.current!, 1, 5);
    expect(book.currentFlight(log)?.finishedAt).toBe(5);
    log = book.setDone(log, log.current!, 0, 6);
    expect(book.currentFlight(log)?.finishedAt).toBeUndefined();
  });

  it("keeps a loop open after its last leg, and counts laps", () => {
    let log = book.startFlight(book.EMPTY_LOGBOOK, loop, 1);
    const id = log.current!;
    log = book.setDone(log, id, 2, 2);
    expect(book.currentFlight(log)).toMatchObject({ finishedAt: undefined, laps: 0 });
    log = book.flyAgain(log, id, loop);
    expect(book.currentFlight(log)).toMatchObject({ done: 0, laps: 1 });
    log = book.finishFlight(book.setDone(log, id, 2, 3), id, 4);
    expect(log.current).toBeUndefined();
    expect(book.lapsDone(log.entries[0]!)).toBe(2);
  });

  it("ticks off the next leg on landing at its end, and nothing on landing elsewhere", () => {
    const start = book.startFlight(book.EMPTY_LOGBOOK, loop, 1);
    expect(book.landAt(start, "a", 2)).toBe(start);
    let log = book.landAt(start, "b", 2);
    expect(book.currentFlight(log)?.done).toBe(1);
    log = book.landAt(log, "a", 3);
    expect(book.currentFlight(log)?.done).toBe(2);
    expect(book.landAt(log, "b", 4)).toBe(log);
    expect(book.landAt(book.setAside(start), "b", 2).entries[0]?.done).toBe(0);
  });

  it("clears only finished routes", () => {
    let log = book.startFlight(book.EMPTY_LOGBOOK, trip, 1);
    log = book.setDone(log, log.current!, 1, 2);
    log = book.startFlight(log, loop, 3);
    log = book.clearFinished(log);
    expect(log.entries.map((e) => e.route.kind)).toEqual(["loop"]);
    expect(log.current).toBe("3");
  });

  it("gives routes started at the same moment their own ids", () => {
    const log = book.startFlight(book.startFlight(book.EMPTY_LOGBOOK, trip, 1), loop, 1);
    expect(new Set(log.entries.map((e) => e.id)).size).toBe(2);
  });

  describe("saving", () => {
    const store = new Map<string, string>();
    beforeEach(() => {
      store.clear();
      globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
    });

    it("comes back after a reload, without routes the data no longer supports", () => {
      const gone: Route = { kind: "trade", legs: [leg("a", "gone")] };
      const log = book.startFlight(book.startFlight(book.EMPTY_LOGBOOK, trip, 1), gone, 2);
      book.saveLogbook(universe, log);
      const loaded = book.loadLogbook(universe);
      expect(loaded.entries.map((e) => e.id)).toEqual(["1"]);
      expect(loaded.current).toBeUndefined();
    });

    it("starts afresh when the save is unreadable", () => {
      store.set("freelancer-trader:v1:test:logbook", "{oops");
      expect(book.loadLogbook(universe)).toEqual(book.EMPTY_LOGBOOK);
    });
  });
});
