import { cargoProfit, load, type Cargo } from "./cargo";
import { flightsBetween, NO_HASSLE, type Hassle, type TravelModel } from "./flights";
import type { Route, RouteLeg } from "./route";
import type { Base, Commodity, MarketEntry, Universe } from "./types";

/** What every kind of plan needs to know about the player. */
export interface PlayerQuery {
  /** The base the player is docked at. */
  here: string;
  /** Bases the player can or wants to dock at. `here` always counts. */
  accessible: ReadonlySet<string>;
  /** Cargo hold size in units. */
  hold: number;
  credits: number;
  /** Commodity ids the player won't carry. */
  avoid?: ReadonlySet<string>;
  travel?: TravelModel;
  hassle?: Hassle;
}

export interface TradeQuery extends PlayerQuery {
  /** How to order the trades. Default: profit per trip. */
  rankBy?: RankBy;
}

/** "profit": most credits per trip. "profitPerMinute": most credits per minute, hassle included. */
export type RankBy = "profit" | "profitPerMinute";

/** One good bought at one base and sold at another. */
export interface Trade {
  commodity: Commodity;
  buyAt: Base;
  sellAt: Base;
  cargo: Cargo;
  profit: number;
  /** Minutes in all, hassle included: to the buy base, then to the sell base. */
  minutes: number;
  profitPerMinute: number;
  /** The empty flight to the buy base (none when buying where you are), then the loaded one. */
  legs: RouteLeg[];
}

export const tradeRoute = (trade: Trade): Route => ({ kind: "trade", legs: trade.legs });

export function findTrades(universe: Universe, query: TradeQuery): Trade[] {
  const flights = flightsBetween(universe, query.travel, query.hassle ?? NO_HASSLE);
  const bases = new Map(universe.bases.map((b) => [b.id, b]));
  const commodities = new Map(universe.commodities.map((c) => [c.id, c]));
  if (!bases.has(query.here)) return [];

  const leg = (from: string, to: string, part: RouteLeg["part"]): RouteLeg | undefined => {
    const at = flights.index.get(from)! * flights.size + flights.index.get(to)!;
    return flights.flying[at]! < 0 ? undefined : { from, to, part, flying: flights.flying[at]!, hassle: flights.hassle[at]! };
  };

  const docked = (id: string) => id === query.here || query.accessible.has(id);
  const entries = universe.market.filter((m) => docked(m.base) && bases.has(m.base) && !query.avoid?.has(m.commodity));
  const byCommodity = new Map<string, MarketEntry[]>();
  for (const m of entries) {
    const list = byCommodity.get(m.commodity);
    list ? list.push(m) : byCommodity.set(m.commodity, [m]);
  }

  const trades: Trade[] = [];
  for (const buy of entries) {
    const commodity = commodities.get(buy.commodity);
    if (!buy.sells || !commodity || buy.price <= 0) continue;
    const approach = buy.base === query.here ? undefined : leg(query.here, buy.base, "approach");
    if (!approach && buy.base !== query.here) continue;

    for (const sell of byCommodity.get(buy.commodity) ?? []) {
      if (sell.base === buy.base || sell.price <= buy.price) continue;
      const loaded = leg(buy.base, sell.base, "main");
      if (!loaded) continue;
      const cargo = load(commodity, { buy: buy.price, sell: sell.price }, loaded.flying, query.hold, query.credits);
      if (!cargo) continue;
      const profit = cargoProfit(cargo);
      const minutes = (approach ? approach.flying + approach.hassle : 0) + loaded.flying + loaded.hassle;
      trades.push({
        commodity,
        buyAt: bases.get(buy.base)!,
        sellAt: bases.get(sell.base)!,
        cargo,
        profit,
        minutes,
        profitPerMinute: profit / minutes,
        legs: [...(approach ? [approach] : []), { ...loaded, cargo }],
      });
    }
  }

  return query.rankBy === "profitPerMinute"
    ? trades.sort((a, b) => b.profitPerMinute - a.profitPerMinute || b.profit - a.profit)
    : trades.sort((a, b) => b.profit - a.profit || a.minutes - b.minutes);
}
