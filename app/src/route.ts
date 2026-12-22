import { cargoProfit, type Cargo, type CargoBook } from "./cargo";
import type { Flights } from "./flights";

/**
 * A route: legs flown in order, each carrying one good or nothing. Plain data with ids only,
 * so it can cross to a worker and be saved while the player flies it.
 */
export interface Route {
  kind: "trade" | "loop" | "go-to";
  legs: RouteLeg[];
}

export interface RouteLeg {
  /** Base ids. */
  from: string;
  to: string;
  /** "approach" gets the player to where the route starts; "back" is the way home from a destination. */
  part: "approach" | "main" | "back";
  /** Minutes in flight, and minutes added for the chores around it. */
  flying: number;
  hassle: number;
  /** Missing when the leg is flown empty. */
  cargo?: Cargo;
}

export const legMinutes = (leg: RouteLeg) => leg.flying + leg.hassle;
export const legProfit = (leg: RouteLeg) => (leg.cargo ? cargoProfit(leg.cargo) : 0);

export interface RouteFigures {
  profit: number;
  minutes: number;
  hassle: number;
  profitPerMinute: number;
  /** Minutes to the start of a loop, flown once and counted in none of the other figures; 0 for other routes. */
  approach: number;
}

export function figures(route: Route): RouteFigures {
  const sum = (legs: RouteLeg[], of: (leg: RouteLeg) => number) => legs.reduce((total, leg) => total + of(leg), 0);
  // A loop is flown again and again, its approach once. For anything else the approach is part of the trip.
  const isOnce = (leg: RouteLeg) => route.kind === "loop" && leg.part === "approach";
  const counted = route.legs.filter((leg) => !isOnce(leg));
  const profit = sum(counted, legProfit);
  const minutes = sum(counted, legMinutes);
  return {
    profit,
    minutes,
    hassle: sum(counted, (leg) => leg.hassle),
    profitPerMinute: minutes > 0 ? profit / minutes : 0,
    approach: sum(route.legs.filter(isOnce), legMinutes),
  };
}

/** Tells two routes apart, whatever the amounts carried. */
export const routeKey = (route: Route) =>
  [route.kind, ...route.legs.map((l) => `${l.from}>${l.to}:${l.cargo?.commodity ?? ""}`)].join("|");

/** The bases of a route in order, first to last. */
export const stopsOf = (legs: RouteLeg[]) => (legs[0] ? [legs[0].from, ...legs.map((l) => l.to)] : []);

/** Legs through the given bases, each with its best cargo, the profit of one paying for the next. */
export function legsThrough(stops: string[], part: RouteLeg["part"], credits: number, flights: Flights, book: CargoBook): RouteLeg[] {
  let wallet = credits;
  return stops.slice(1).map((to, n) => {
    const from = stops[n]!;
    const i = flights.index.get(from)!;
    const j = flights.index.get(to)!;
    const leg: RouteLeg = {
      from,
      to,
      part,
      flying: flights.flying[i * flights.size + j]!,
      hassle: flights.hassle[i * flights.size + j]!,
      cargo: part === "approach" ? undefined : book.best(i, j, wallet),
    };
    wallet += legProfit(leg);
    return leg;
  });
}
