/**
 * The game data the app runs on. One JSON file in public/data/ holds a whole
 * universe in this shape; scripts/extract.ts makes it from the game's own files.
 */
export interface Universe {
  meta: {
    /** "sample" for made-up data, otherwise where the data came from. */
    source: string;
    note?: string;
  };
  systems: StarSystem[];
  /** Jump gates and jump holes, as undirected pairs of system ids. */
  connections: [string, string][];
  /** Factions that own a base or scan for contraband. */
  factions: Faction[];
  commodities: Commodity[];
  bases: Base[];
  market: MarketEntry[];
  /** Ships the player can fly, for the ship picker. Optional: without it the player types a hold size. */
  ships?: Ship[];
  /** Flight times between bases, worked out from the game map. Without it the app estimates from jump counts. */
  travel?: TravelTable;
  /** The game map, for drawing systems and tracing a trip across them. */
  map?: GameMap;
}

export type Vec3 = [number, number, number];

/** What an object on the map is. A base is the object you dock at (a station, or a planet's docking ring). */
export type MapKind = "base" | "ring" | "gate" | "hole" | "planet" | "sun";

/** One object of a system: something you fly through, dock at, or steer by. */
export interface MapObject {
  /** Lower-cased system and object nicknames. */
  system: string;
  nickname: string;
  /** Game coordinates in metres: x east, y up, z south. */
  pos: Vec3;
  kind: MapKind;
  /** Display name, for planets and suns. */
  name?: string;
  /** Radius in metres, for planets and suns. */
  radius?: number;
  /** The base this object docks you at. */
  docksAt?: string;
  /** For a gate or hole: where it leads. */
  goto?: { system: string; object: string };
  /** For a trade lane ring: the next ring along the lane. */
  nextRing?: string;
}

/** A nebula or asteroid field, as the ellipse it covers seen from above. */
export interface MapZone {
  system: string;
  kind: "nebula" | "asteroids";
  name?: string;
  /** Centre, in metres (x east, z south). */
  x: number;
  z: number;
  /** Half-axes in metres, and the angle of the first one in degrees, clockwise from east. */
  rx: number;
  rz: number;
  angle: number;
  /** Fog colour for nebulae, as the game gives it. */
  color?: [number, number, number];
}

export interface GameMap {
  objects: MapObject[];
  zones: MapZone[];
}

export interface TravelTable {
  /** Base ids, in the order of the rows and columns of `seconds`. */
  bases: string[];
  /** Seconds from bases[i] to bases[j] at `seconds[i * bases.length + j]`, docking included; -1 when unreachable. */
  seconds: number[];
}

export interface Ship {
  id: string;
  name: string;
  /** Cargo hold size in units (shiparch.ini `hold_size`). */
  hold: number;
  /** Grouping in the picker, e.g. "Freighter". */
  class?: string;
}

export interface StarSystem {
  id: string;
  name: string;
}

export interface Faction {
  id: string;
  name: string;
  /** Emblem, as a path relative to the data file: its own or its nation's flag. Most factions have none. */
  icon?: string;
}

export interface Commodity {
  id: string;
  name: string;
  /** Cargo units one item takes up in the hold. */
  volume: number;
  /**
   * Perishable goods: seconds between each unit lost from the hold, whatever the stack size.
   * In the game files that's `hit_pts / decay_per_second`. Missing for goods that keep.
   */
  decaySeconds?: number;
  /** Lawful factions that scan ships for this good, by id. Empty when none does; missing when the data doesn't say. */
  scannedBy?: string[];
  /** Picture of the good, as a path relative to this data file. Missing when the game has none we can read. */
  icon?: string;
}

export interface Base {
  id: string;
  name: string;
  system: string;
  faction: string;
  /** Planets you land on through a docking ring; everything else (battleships, freeports…) is a station. */
  kind?: "planet" | "station";
}

/**
 * A commodity's price at one base. The base pays this price when you sell to it.
 * `sells` is true when you can also buy the commodity there, at the same price.
 */
export interface MarketEntry {
  base: string;
  commodity: string;
  price: number;
  sells: boolean;
}
