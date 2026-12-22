import { cargoBook } from "./cargo";
import { flightsBetween } from "./flights";
import { legsThrough, type RouteLeg } from "./route";
import type { PlayerQuery } from "./trades";
import type { Universe } from "./types";

export interface GoToQuery extends Omit<PlayerQuery, "here"> {
  from: string;
  to: string;
  /** Most minutes to add to the direct flight, hassle included. */
  maxDetour: number;
  part: RouteLeg["part"];
}

/** One way to a destination. */
export interface GoToOption {
  /** Stops added on the way. */
  added: 0 | 1 | 2;
  legs: RouteLeg[];
  profit: number;
  /** Minutes more than flying there directly. */
  detour: number;
}

/**
 * The best ways to a destination: directly, and with one and two stops added. Each is the most
 * profitable within the detour, the shorter one on a tie, with the profit of a leg paying for the
 * next. A version with more stops is left out unless it earns more than those with fewer.
 * Empty when there is no way there.
 */
export function findGoTo(universe: Universe, query: GoToQuery): GoToOption[] {
  const { from, to, credits } = query;
  const flights = flightsBetween(universe, query.travel, query.hassle);
  const { size, index, flying, hassle } = flights;
  const start = index.get(from);
  const end = index.get(to);
  if (start === undefined || end === undefined || start === end) return [];
  // The player has to dock at the destination anyway, whatever the access page says.
  const open = new Set([...query.accessible, from, to]);
  const book = cargoBook(universe, flights, { open, hold: query.hold, avoid: query.avoid });

  const minutes = (i: number, j: number) => {
    const leg = i * size + j;
    return flying[leg]! < 0 ? Infinity : flying[leg]! + hassle[leg]!;
  };
  const direct = minutes(start, end);
  if (direct === Infinity) return [];
  const limit = direct + query.maxDetour + 1e-9;
  const between = [...open].flatMap((id) => index.get(id) ?? []).filter((i) => i !== start && i !== end);
  const sale = (i: number, j: number, wallet: number) => wallet + (book.ceiling[i * size + j]! > 0 ? book.profit(i * size + j, wallet) : 0);

  type Way = { via: number[]; wallet: number; time: number };
  const better = (way: Way, than: Way | undefined) =>
    !than || way.wallet > than.wallet || (way.wallet === than.wallet && way.time < than.time);
  const straight: Way = { via: [], wallet: sale(start, end, credits), time: direct };
  let one: Way | undefined;
  let two: Way | undefined;
  for (const a of between) {
    const toA = minutes(start, a);
    if (toA > limit) continue;
    const atA = sale(start, a, credits);
    const viaA = { via: [a], wallet: sale(a, end, atA), time: toA + minutes(a, end) };
    if (viaA.time <= limit && better(viaA, one)) one = viaA;
    for (const b of between) {
      if (b === a) continue;
      const time = toA + minutes(a, b) + minutes(b, end);
      if (time > limit) continue;
      const viaB = { via: [a, b], wallet: sale(b, end, sale(a, b, atA)), time };
      if (better(viaB, two)) two = viaB;
    }
  }

  const options: GoToOption[] = [];
  let most = -1;
  for (const way of [straight, one, two]) {
    if (!way || way.wallet - credits <= most) continue;
    most = way.wallet - credits;
    options.push({
      added: way.via.length as 0 | 1 | 2,
      legs: legsThrough([from, ...way.via.map((i) => universe.bases[i]!.id), to], query.part, credits, flights, book),
      profit: most,
      detour: way.time - direct,
    });
  }
  return options;
}
