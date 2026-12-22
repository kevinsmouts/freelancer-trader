import type { Base, Commodity, MarketEntry, Universe } from "./types";

/**
 * Rough travel times, used only when the data has no `travel` table (the sample data):
 * every leg costs a flat in-system time, plus a fixed time per jump.
 */
export interface TravelModel {
  minutesWithinSystem: number;
  minutesPerJump: number;
}

export const DEFAULT_TRAVEL: TravelModel = { minutesWithinSystem: 3, minutesPerJump: 4 };

export interface RouteQuery {
  /** The base the player is docked at. */
  here: string;
  /** Bases the player can or wants to dock at. `here` always counts. */
  accessible: ReadonlySet<string>;
  /** Cargo hold size in units. */
  hold: number;
  credits: number;
  travel?: TravelModel;
  /** How to order the trades. Default: profit per trip. */
  rankBy?: RankBy;
}

/** "profit": most credits per trip. "profitPerMinute": most credits per minute of flying. */
export type RankBy = "profit" | "profitPerMinute";

export interface Route {
  commodity: Commodity;
  buyAt: Base;
  sellAt: Base;
  buyPrice: number;
  sellPrice: number;
  /** Items bought: what fits in the hold and what the credits cover. */
  units: number;
  /** Units of a perishable good that decay between buying and selling; 0 for goods that keep. */
  unitsLost: number;
  /** Credits from selling what's left, minus what the whole load cost. */
  profit: number;
  /** Minutes from `here` to the buy base; 0 when buying where you are. */
  minutesToBuy: number;
  /** Minutes from the buy base to the sell base. */
  minutesToSell: number;
  profitPerMinute: number;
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

export function findRoutes(universe: Universe, query: RouteQuery): Route[] {
  const travel = query.travel ?? DEFAULT_TRAVEL;
  const jumps = jumpTable(universe);
  const bases = new Map(universe.bases.map((b) => [b.id, b]));
  const commodities = new Map(universe.commodities.map((c) => [c.id, c]));
  const here = bases.get(query.here);
  if (!here) return [];

  // Flight times from the game map when the data has them, otherwise the rough estimate.
  const table = universe.travel;
  const row = new Map(table?.bases.map((id, i) => [id, i]));
  const minutesBetween = (from: Base, to: Base): number | undefined => {
    if (from.id === to.id) return 0;
    if (table) {
      const i = row.get(from.id);
      const j = row.get(to.id);
      const seconds = i === undefined || j === undefined ? -1 : table.seconds[i * table.bases.length + j]!;
      return seconds < 0 ? undefined : seconds / 60;
    }
    const n = jumps.get(from.system)?.get(to.system);
    return n === undefined ? undefined : travel.minutesWithinSystem + n * travel.minutesPerJump;
  };

  const docked = (id: string) => id === query.here || query.accessible.has(id);
  const entries = universe.market.filter((m) => docked(m.base));
  const buyable = entries.filter((m) => m.sells);
  const sellableByCommodity = new Map<string, MarketEntry[]>();
  for (const m of entries) {
    const list = sellableByCommodity.get(m.commodity) ?? [];
    list.push(m);
    sellableByCommodity.set(m.commodity, list);
  }

  const routes: Route[] = [];
  for (const buy of buyable) {
    const commodity = commodities.get(buy.commodity);
    const buyAt = bases.get(buy.base);
    if (!commodity || !buyAt || buy.price <= 0) continue;
    const units = Math.min(Math.floor(query.hold / commodity.volume), Math.floor(query.credits / buy.price));
    if (units <= 0) continue;
    const minutesToBuy = minutesBetween(here, buyAt);
    if (minutesToBuy === undefined) continue;

    for (const sell of sellableByCommodity.get(buy.commodity) ?? []) {
      const sellAt = bases.get(sell.base);
      if (!sellAt || sell.base === buy.base || sell.price <= buy.price) continue;
      const minutesToSell = minutesBetween(buyAt, sellAt);
      if (minutesToSell === undefined) continue;
      // Perishables lose one unit every decaySeconds, counted from purchase to sale.
      const unitsLost = commodity.decaySeconds
        ? Math.min(units, Math.floor((minutesToSell * 60) / commodity.decaySeconds))
        : 0;
      const profit = (units - unitsLost) * sell.price - units * buy.price;
      if (profit <= 0) continue;
      routes.push({
        commodity,
        buyAt,
        sellAt,
        buyPrice: buy.price,
        sellPrice: sell.price,
        units,
        unitsLost,
        profit,
        minutesToBuy,
        minutesToSell,
        profitPerMinute: profit / (minutesToBuy + minutesToSell),
      });
    }
  }

  const minutes = (r: Route) => r.minutesToBuy + r.minutesToSell;
  return query.rankBy === "profitPerMinute"
    ? routes.sort((a, b) => b.profitPerMinute - a.profitPerMinute || b.profit - a.profit)
    : routes.sort((a, b) => b.profit - a.profit || minutes(a) - minutes(b));
}
