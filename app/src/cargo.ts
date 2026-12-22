import type { Flights } from "./flights";
import type { Commodity, MarketEntry, Universe } from "./types";

/** What a leg carries: bought where it starts, sold where it ends. */
export interface Cargo {
  /** Commodity id. */
  commodity: string;
  /** Items bought: what fits in the hold and what the credits cover. */
  units: number;
  /** Units of a perishable good that decay on the way; 0 for goods that keep. */
  unitsLost: number;
  buyPrice: number;
  sellPrice: number;
}

export const cargoProfit = (c: Cargo) => (c.units - c.unitsLost) * c.sellPrice - c.units * c.buyPrice;

/** One good worth carrying on one leg. */
interface Offer {
  commodity: string;
  buyPrice: number;
  sellPrice: number;
  /** Most units the hold takes. */
  fits: number;
  /** Units lost to decay on this leg, if that many are aboard. */
  decays: number;
}

/** The most a load can be, given the credits; undefined when it wouldn't profit. */
export function load(commodity: Commodity, prices: { buy: number; sell: number }, flyingMinutes: number, hold: number, credits: number): Cargo | undefined {
  const units = Math.min(Math.floor(hold / commodity.volume), Math.floor(credits / prices.buy));
  if (units <= 0) return undefined;
  // Perishables lose one unit every decaySeconds, counted over the flight.
  const unitsLost = commodity.decaySeconds ? Math.min(units, Math.floor((flyingMinutes * 60) / commodity.decaySeconds)) : 0;
  const cargo = { commodity: commodity.id, units, unitsLost, buyPrice: prices.buy, sellPrice: prices.sell };
  return cargoProfit(cargo) > 0 ? cargo : undefined;
}

export interface CargoQuery {
  /** Bases where the player can dock. */
  open: ReadonlySet<string>;
  hold: number;
  /** Commodity ids the player won't carry. */
  avoid?: ReadonlySet<string>;
}

/** The best cargo for every leg between open bases, whatever the credits. */
export interface CargoBook {
  /** The most profitable cargo from base i to base j (indices as in `Flights`), or undefined to fly empty. */
  best(i: number, j: number, credits: number): Cargo | undefined;
  /** Its profit alone, without building the cargo. */
  profit(leg: number, credits: number): number;
  /** Profit per leg with unlimited credits: no smaller wallet beats it. */
  ceiling: Float64Array;
}

export function cargoBook(universe: Universe, flights: Flights, query: CargoQuery): CargoBook {
  const { size, index, flying } = flights;
  const commodities = new Map(universe.commodities.map((c) => [c.id, c]));
  const markets = new Map<string, MarketEntry[]>();
  for (const m of universe.market) {
    if (!query.open.has(m.base) || query.avoid?.has(m.commodity) || !index.has(m.base)) continue;
    const list = markets.get(m.commodity);
    list ? list.push(m) : markets.set(m.commodity, [m]);
  }

  const offers: (Offer[] | undefined)[] = new Array(size * size);
  const ceiling = new Float64Array(size * size);
  /** Credits from which the ceiling is reached, as every hold-full is affordable. */
  const enough = new Float64Array(size * size);
  for (const [id, entries] of markets) {
    const commodity = commodities.get(id);
    if (!commodity) continue;
    const fits = Math.floor(query.hold / commodity.volume);
    if (fits <= 0) continue;
    for (const buy of entries) {
      if (!buy.sells || buy.price <= 0) continue;
      const i = index.get(buy.base)!;
      for (const sell of entries) {
        if (sell.price <= buy.price) continue;
        const leg = i * size + index.get(sell.base)!;
        if (flying[leg]! < 0) continue;
        const decays = commodity.decaySeconds ? Math.floor((flying[leg]! * 60) / commodity.decaySeconds) : 0;
        const full = (fits - Math.min(fits, decays)) * sell.price - fits * buy.price;
        // Decay takes the same units from a small load as from a full one, so a small load can't do better.
        if (full <= 0) continue;
        (offers[leg] ??= []).push({ commodity: id, buyPrice: buy.price, sellPrice: sell.price, fits, decays });
        ceiling[leg] = Math.max(ceiling[leg]!, full);
        enough[leg] = Math.max(enough[leg]!, fits * buy.price);
      }
    }
  }

  const unitsOf = (o: Offer, credits: number) => Math.min(o.fits, Math.floor(credits / o.buyPrice));
  const profitOf = (o: Offer, credits: number) => {
    const units = unitsOf(o, credits);
    return (units - Math.min(units, o.decays)) * o.sellPrice - units * o.buyPrice;
  };

  return {
    ceiling,
    profit(leg, credits) {
      if (credits >= enough[leg]!) return ceiling[leg]!;
      let best = 0;
      for (const o of offers[leg]!) {
        const p = profitOf(o, credits);
        if (p > best) best = p;
      }
      return best;
    },
    best(i, j, credits) {
      let best: Offer | undefined;
      let most = 0;
      for (const o of offers[i * size + j] ?? []) {
        const p = profitOf(o, credits);
        if (p > most) [most, best] = [p, o];
      }
      if (!best) return undefined;
      const units = unitsOf(best, credits);
      return { commodity: best.commodity, units, unitsLost: Math.min(units, best.decays), buyPrice: best.buyPrice, sellPrice: best.sellPrice };
    },
  };
}
