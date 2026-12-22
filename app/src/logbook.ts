import type { Route } from "./route";
import type { Universe } from "./types";

/** The routes the player chose to fly, newest first, and which one they are flying now. */
export interface Logbook {
  /** Id of the route on screen while flying; the others wait in the history. */
  current?: string;
  entries: FlownRoute[];
}

export interface FlownRoute {
  id: string;
  /** Milliseconds since 1970. */
  startedAt: number;
  finishedAt?: number;
  route: Route;
  /** Legs of `route` done so far. */
  done: number;
  /** Laps completed before this one; only loops have more than one. */
  laps: number;
}

export const EMPTY_LOGBOOK: Logbook = { entries: [] };

export const currentFlight = (log: Logbook) => log.entries.find((e) => e.id === log.current);

const update = (log: Logbook, id: string, change: (entry: FlownRoute) => FlownRoute): Logbook => ({
  ...log,
  entries: log.entries.map((e) => (e.id === id ? change(e) : e)),
});

/** Starts a route. Another one under way is set aside, not lost. */
export function startFlight(log: Logbook, route: Route, now: number): Logbook {
  const taken = new Set(log.entries.map((e) => e.id));
  let id = String(now);
  while (taken.has(id)) id += "+";
  return { current: id, entries: [{ id, startedAt: now, route, done: 0, laps: 0 }, ...log.entries] };
}

/** Sets how many legs are done. The last leg finishes a route, except a loop: that waits for the player to stop. */
export const setDone = (log: Logbook, id: string, done: number, now: number): Logbook =>
  update(log, id, (e) => {
    const next = Math.max(0, Math.min(done, e.route.legs.length));
    const finished = next === e.route.legs.length && e.route.kind !== "loop";
    return { ...e, done: next, finishedAt: finished ? now : undefined };
  });

/** Ticks off the next leg of the route being flown when it ends at the base just landed at. */
export function landAt(log: Logbook, base: string, now: number): Logbook {
  const flight = currentFlight(log);
  if (!flight || flight.finishedAt || flight.route.legs[flight.done]?.to !== base) return log;
  return setDone(log, flight.id, flight.done + 1, now);
}

/** Another lap of a loop, with its cargo worked out afresh. */
export const flyAgain = (log: Logbook, id: string, lap: Route): Logbook =>
  update(log, id, (e) => ({ ...e, route: lap, done: 0, laps: e.laps + 1, finishedAt: undefined }));

/** Ends a route. A loop ended after its last leg has that lap counted. */
export const finishFlight = (log: Logbook, id: string, now: number): Logbook => {
  const ended = update(log, id, (e) => ({ ...e, finishedAt: e.finishedAt ?? now }));
  return { ...ended, current: log.current === id ? undefined : log.current };
};

/** Takes the current route off the screen; it stays in the history as it is. */
export const setAside = (log: Logbook): Logbook => ({ entries: log.entries });

export const resumeFlight = (log: Logbook, id: string): Logbook => ({ ...log, current: id });

export const removeFlight = (log: Logbook, id: string): Logbook => ({
  current: log.current === id ? undefined : log.current,
  entries: log.entries.filter((e) => e.id !== id),
});

export const clearFinished = (log: Logbook): Logbook => {
  const entries = log.entries.filter((e) => !e.finishedAt);
  return { current: entries.some((e) => e.id === log.current) ? log.current : undefined, entries };
};

/** Laps flown to the end, the one just completed included. */
export const lapsDone = (e: FlownRoute) => e.laps + (e.route.kind === "loop" && e.done === e.route.legs.length ? 1 : 0);

const key = (universe: Universe) => `freelancer-trader:v1:${universe.meta.source}:logbook`;

/** The saved logbook, without routes that use bases or goods the data no longer has. */
export function loadLogbook(universe: Universe): Logbook {
  try {
    const saved = JSON.parse(localStorage.getItem(key(universe)) ?? "null") as Logbook | null;
    if (!Array.isArray(saved?.entries)) return EMPTY_LOGBOOK;
    const bases = new Set(universe.bases.map((b) => b.id));
    const goods = new Set(universe.commodities.map((c) => c.id));
    const entries = saved.entries.filter((e) =>
      e.route.legs.length > 0 && e.route.legs.every((l) => bases.has(l.from) && bases.has(l.to) && (!l.cargo || goods.has(l.cargo.commodity))),
    );
    return { current: entries.some((e) => e.id === saved.current) ? saved.current : undefined, entries };
  } catch {
    // Unreadable: start a new one.
    return EMPTY_LOGBOOK;
  }
}

export function saveLogbook(universe: Universe, log: Logbook): void {
  localStorage.setItem(key(universe), JSON.stringify(log));
}
