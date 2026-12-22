import type { Universe } from "./types";

/**
 * How long it takes to get from any base to any other. Two parts: the flying itself, and hassle,
 * the time added for the chores a flight model leaves out.
 */

/** Rough flying times, used only when the data has no `travel` table (the sample data). */
export interface TravelModel {
  minutesWithinSystem: number;
  minutesPerJump: number;
}

export const DEFAULT_TRAVEL: TravelModel = { minutesWithinSystem: 3, minutesPerJump: 4 };

/** Seconds added per jump, and per docking to trade. */
export interface Hassle {
  secondsPerJump: number;
  secondsPerStop: number;
}

export const DEFAULT_HASSLE: Hassle = { secondsPerJump: 15, secondsPerStop: 30 };
export const NO_HASSLE: Hassle = { secondsPerJump: 0, secondsPerStop: 0 };

/** Minutes between bases, as flat matrices: the leg from base i to base j is at `i * size + j`. */
export interface Flights {
  size: number;
  /** Place of each base id in the rows and columns, which follow `universe.bases`. */
  index: Map<string, number>;
  /** -1 when there's no way there. */
  flying: Float64Array;
  hassle: Float64Array;
}

/** Jumps between every pair of reachable systems, by breadth-first search. */
export function jumpTable(universe: Universe): Map<string, Map<string, number>> {
  const neighbours = new Map<string, string[]>(universe.systems.map((s) => [s.id, []]));
  for (const [a, b] of universe.connections) {
    neighbours.get(a)?.push(b);
    neighbours.get(b)?.push(a);
  }
  const table = new Map<string, Map<string, number>>();
  for (const start of neighbours.keys()) {
    const dist = new Map([[start, 0]]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]!;
      for (const next of neighbours.get(current) ?? []) {
        if (!dist.has(next)) {
          dist.set(next, dist.get(current)! + 1);
          queue.push(next);
        }
      }
    }
    table.set(start, dist);
  }
  return table;
}

export function flightsBetween(universe: Universe, travel: TravelModel = DEFAULT_TRAVEL, hassle: Hassle = NO_HASSLE): Flights {
  const { bases, travel: table } = universe;
  const size = bases.length;
  const jumps = jumpTable(universe);
  const row = new Map(table?.bases.map((id, i) => [id, i]));
  const flights: Flights = {
    size,
    index: new Map(bases.map((b, i) => [b.id, i])),
    flying: new Float64Array(size * size).fill(-1),
    hassle: new Float64Array(size * size),
  };
  bases.forEach((from, i) => {
    bases.forEach((to, j) => {
      const at = i * size + j;
      if (i === j) {
        flights.flying[at] = 0;
        return;
      }
      const n = jumps.get(from.system)?.get(to.system);
      if (table) {
        const r = row.get(from.id);
        const c = row.get(to.id);
        const seconds = r === undefined || c === undefined ? -1 : table.seconds[r * table.bases.length + c]!;
        if (seconds >= 0) flights.flying[at] = seconds / 60;
      } else if (n !== undefined) {
        flights.flying[at] = travel.minutesWithinSystem + n * travel.minutesPerJump;
      }
      flights.hassle[at] = ((n ?? 0) * hassle.secondsPerJump + hassle.secondsPerStop) / 60;
    });
  });
  return flights;
}
