import { cargoBook } from "./cargo";
import { flightsBetween } from "./flights";
import { figures, legsThrough, type Route } from "./route";
import type { PlayerQuery } from "./trades";
import type { Universe } from "./types";

export interface LoopQuery extends PlayerQuery {
  /** Most different stops in a loop. */
  maxStops: 2 | 3;
  /** Only loops that pass through `here`, starting there. */
  throughHere?: boolean;
}

/** The best loop through some systems, and the others through the same systems in the same order. */
export interface LoopGroup {
  best: Route;
  /** Next best first, at most `SIMILAR`. */
  similar: Route[];
}

const GROUPS = 40;
const SIMILAR = 5;

/**
 * Ranks every loop of two or three open bases by the profit per minute of its first lap, starting
 * with the player's credits and spending what each sale brings on the next load.
 *
 * - A loop counts once, starting where its first lap earns most, or else closest to the player.
 * - The flight to its start isn't counted: it is flown once.
 * - A leg may be empty.
 * - A loop is dropped when leaving out one of its stops earns more per minute.
 */
export function findLoops(universe: Universe, query: LoopQuery): LoopGroup[] {
  const { credits } = query;
  const flights = flightsBetween(universe, query.travel, query.hassle);
  const { size, index, flying, hassle } = flights;
  const here = index.get(query.here);
  if (here === undefined) return [];
  const open = new Set([...query.accessible, query.here]);
  const book = cargoBook(universe, flights, { open, hold: query.hold, avoid: query.avoid });
  const { ceiling, profit } = book;

  const minutes = flying.map((f, leg) => (f < 0 ? Infinity : f + hassle[leg]!));
  const toStart = (i: number) => minutes[here * size + i]!;
  const stops = [...open].flatMap((id) => index.get(id) ?? []).filter((i) => toStart(i) < Infinity).sort((a, b) => a - b);

  const found: { stops: number[]; rate: number }[] = [];

  /** Profit of a lap from each stop in turn; the best start wins, the closer one on a tie. */
  let start = 0;
  function bestLap(lap: number[]): number {
    let most = -1;
    for (let s = 0; s < lap.length; s++) {
      if (query.throughHere && lap[s] !== here) continue;
      let wallet = credits;
      for (let n = 0; n < lap.length; n++) {
        const from = lap[(s + n) % lap.length]!;
        const to = lap[(s + n + 1) % lap.length]!;
        wallet += profit(from * size + to, wallet);
      }
      const earned = wallet - credits;
      if (earned > most || (earned === most && toStart(lap[s]!) < toStart(lap[start]!))) [most, start] = [earned, s];
    }
    return most;
  }
  const keep = (lap: number[], rate: number) => found.push({ stops: [...lap.slice(start), ...lap.slice(0, start)], rate });

  // There and back. The rates are kept: a loop of three has to beat the pairs inside it.
  const pairRate = new Float64Array(size * size);
  for (const a of stops) {
    for (const b of stops) {
      if (b <= a || (query.throughHere && a !== here && b !== here)) continue;
      const time = minutes[a * size + b]! + minutes[b * size + a]!;
      if (time === Infinity || ceiling[a * size + b]! + ceiling[b * size + a]! <= 0) continue;
      const lap = [a, b];
      const earned = bestLap(lap);
      if (earned <= 0) continue;
      pairRate[a * size + b] = pairRate[b * size + a] = earned / time;
      keep(lap, earned / time);
    }
  }

  if (query.maxStops === 3) {
    for (const a of stops) {
      // `a` is the lowest of the three, so each loop comes up once per direction.
      for (const b of stops) {
        if (b <= a) continue;
        const ab = a * size + b;
        for (const c of stops) {
          if (c <= a || c === b || (query.throughHere && a !== here && b !== here && c !== here)) continue;
          const bc = b * size + c;
          const ca = c * size + a;
          const time = minutes[ab]! + minutes[bc]! + minutes[ca]!;
          const toBeat = Math.max(pairRate[ab]!, pairRate[bc]!, pairRate[ca]!);
          // Even with unlimited credits it wouldn't beat them: most loops end here, cheaply.
          if (!((ceiling[ab]! + ceiling[bc]! + ceiling[ca]!) / time > toBeat)) continue;
          const lap = [a, b, c];
          const earned = bestLap(lap);
          if (earned / time > toBeat) keep(lap, earned / time);
        }
      }
    }
  }

  found.sort((x, y) => y.rate - x.rate);

  // Fold loops through the same systems, in the same order, under the best of them.
  const groups = new Map<string, number[][]>();
  for (const loop of found) {
    const key = cycleKey(loop.stops.map((i) => universe.bases[i]!.system));
    const group = groups.get(key);
    if (group) {
      if (group.length <= SIMILAR) group.push(loop.stops);
    } else if (groups.size < GROUPS) {
      groups.set(key, [loop.stops]);
    }
  }

  const toRoute = (lap: number[]): Route => {
    const ids = lap.map((i) => universe.bases[i]!.id);
    const approach = ids[0] === query.here ? [] : legsThrough([query.here, ids[0]!], "approach", credits, flights, book);
    return { kind: "loop", legs: [...approach, ...legsThrough([...ids, ids[0]!], "main", credits, flights, book)] };
  };
  return [...groups.values()].map(([best, ...similar]) => ({ best: toRoute(best!), similar: similar.map(toRoute) }));
}

/** The same text for a cycle wherever it is started. */
function cycleKey(cycle: string[]): string {
  return cycle.map((_, i) => [...cycle.slice(i), ...cycle.slice(0, i)].join(">")).sort()[0]!;
}

/** The same loop for another lap, reloaded for the credits and hold the player has now. */
export function nextLap(universe: Universe, route: Route, query: PlayerQuery): Route {
  const lap = route.legs.filter((leg) => leg.part === "main");
  const stops = [lap[0]!.from, ...lap.map((leg) => leg.to)];
  const flights = flightsBetween(universe, query.travel, query.hassle);
  const book = cargoBook(universe, flights, { open: new Set(stops), hold: query.hold, avoid: query.avoid });
  const next: Route = { kind: "loop", legs: legsThrough(stops, "main", query.credits, flights, book) };
  // Nothing affordable: keep the old lap rather than an empty one.
  return figures(next).profit > 0 ? next : { kind: "loop", legs: lap };
}
