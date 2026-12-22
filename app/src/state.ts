import { DEFAULT_HASSLE, DEFAULT_TRAVEL, type Hassle, type TravelModel } from "./flights";
import type { LiveField, ValueSource } from "./live";
import type { RankBy } from "./trades";
import type { Universe } from "./types";

/** What the player has told the app. Saved in the browser between visits. */
export interface Settings {
  here: string;
  /** Factions that let the player dock: the reputation side of access. */
  factions: string[];
  /** Systems the player can reach or is willing to go to: the map-progress side. */
  systems: string[];
  /** Picked ship id, or "" when the player typed their own hold size. */
  ship: string;
  hold: number;
  credits: number;
  buyHereOnly: boolean;
  rankBy: RankBy;
  /** Which list the access panel shows. */
  pickerTab: PickerTab;
  travel: TravelModel;
  hassle: Hassle;
  /** Commodity ids the player won't carry. */
  avoid: string[];
  mode: PlanMode;
  /** Loops: most stops, and whether they must pass through `here`. */
  maxStops: 2 | 3;
  throughHere: boolean;
  /** Go to: the destination ("" when none is picked), most minutes added each way, and whether to come back. */
  destination: string;
  maxDetour: number;
  andBack: boolean;
  /** Where the values the game can fill in come from. */
  sources: Record<LiveField, ValueSource>;
  /** The game last heard from and the base it was at, to notice a landing even across a reload of the page. */
  lastSeen?: { loadedAt: number; base: number };
}

/** The three kinds of plan on the main page. */
export type PlanMode = "trades" | "loops" | "go-to";

export type PickerTab = "factions" | "systems" | "bases";

/**
 * The bases open to the player: run by a faction that lets them dock, in a system they can reach.
 * Access is the crossing of the two, never a list of bases ticked one by one.
 */
export function openBases(universe: Universe, factions: Iterable<string>, systems: Iterable<string>): Set<string> {
  const f = new Set(factions);
  const s = new Set(systems);
  return new Set(universe.bases.filter((b) => f.has(b.faction) && s.has(b.system)).map((b) => b.id));
}

/** Factions and systems that have at least one base, the only ones worth a tick box. */
export const tradingFactions = (universe: Universe) =>
  universe.factions.filter((f) => universe.bases.some((b) => b.faction === f.id));
export const tradingSystems = (universe: Universe) =>
  universe.systems.filter((s) => universe.bases.some((b) => b.system === s.id));

const key = (universe: Universe) => `freelancer-trader:v1:${universe.meta.source}`;

export function defaultSettings(universe: Universe): Settings {
  return {
    here: universe.bases[0]?.id ?? "",
    factions: tradingFactions(universe).map((f) => f.id),
    systems: tradingSystems(universe).map((s) => s.id),
    ship: "",
    hold: 50,
    credits: 10_000,
    buyHereOnly: false,
    rankBy: "profit",
    pickerTab: "factions",
    travel: { ...DEFAULT_TRAVEL },
    hassle: { ...DEFAULT_HASSLE },
    avoid: [],
    mode: "trades",
    maxStops: 3,
    throughHere: false,
    destination: "",
    maxDetour: 10,
    andBack: false,
    sources: { here: "typed", credits: "typed" },
  };
}

/** Saved settings, with ids that no longer exist in the data dropped. */
export function loadSettings(universe: Universe): Settings {
  const defaults = defaultSettings(universe);
  let saved: Partial<Settings> & { accessible?: unknown } = {};
  try {
    saved = JSON.parse(localStorage.getItem(key(universe)) ?? "{}");
  } catch {
    // Unreadable settings: start from the defaults.
  }
  const known = new Set(universe.bases.map((b) => b.id));
  const ids = (list: unknown, valid: { id: string }[]) => {
    const ok = new Set(valid.map((v) => v.id));
    return Array.isArray(list) ? list.filter((id): id is string => ok.has(id)) : undefined;
  };
  // Settings saved before access split into factions and systems held a list of base ids:
  // keep every faction and system that had a ticked base.
  const oldBases = Array.isArray(saved.accessible)
    ? universe.bases.filter((b) => (saved.accessible as unknown[]).includes(b.id))
    : undefined;
  const ship = universe.ships?.find((s) => s.id === saved.ship);
  const { accessible: _old, groupBy: _oldGroupBy, ...kept } = saved as typeof saved & { groupBy?: unknown };
  return {
    ...defaults,
    ...kept,
    // A picked ship's hold comes from the data, in case the data changed since the last visit.
    ship: ship?.id ?? "",
    hold: ship?.hold ?? saved.hold ?? defaults.hold,
    here: saved.here && known.has(saved.here) ? saved.here : defaults.here,
    factions:
      ids(saved.factions, tradingFactions(universe)) ??
      (oldBases ? [...new Set(oldBases.map((b) => b.faction))] : defaults.factions),
    systems:
      ids(saved.systems, tradingSystems(universe)) ??
      (oldBases ? [...new Set(oldBases.map((b) => b.system))] : defaults.systems),
    rankBy: saved.rankBy === "profitPerMinute" ? "profitPerMinute" : "profit",
    pickerTab: saved.pickerTab === "systems" || saved.pickerTab === "bases" ? saved.pickerTab : "factions",
    travel: { ...defaults.travel, ...saved.travel },
    hassle: { ...defaults.hassle, ...saved.hassle },
    sources: { ...defaults.sources, ...saved.sources },
    avoid: ids(saved.avoid, universe.commodities) ?? defaults.avoid,
    mode: saved.mode === "loops" || saved.mode === "go-to" ? saved.mode : "trades",
    maxStops: saved.maxStops === 2 ? 2 : 3,
    destination: saved.destination && known.has(saved.destination) ? saved.destination : defaults.destination,
  };
}

export function saveSettings(universe: Universe, settings: Settings): void {
  localStorage.setItem(key(universe), JSON.stringify(settings));
}
