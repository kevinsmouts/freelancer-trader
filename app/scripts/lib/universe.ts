import type { Base, Commodity, Faction, MapKind, MapObject, MapZone, MarketEntry, Ship, StarSystem, Universe, Vec3 } from "../../src/types.ts";
import { emblemFor, NEWS_ART, readEmblems } from "./faction-art.ts";
import { gameDirname, joinGamePath, type InstallFiles } from "./files.ts";
import { get, getAll, getNumber, sectionsNamed, type IniSection } from "./ini.ts";
import { decodeTga, encodePng } from "./image.ts";
import { GameStrings } from "./strings.ts";
import { travelTimes } from "../../src/travel.ts";
import { zoneShadow } from "./zones.ts";
import { child, parseUtf } from "./utf.ts";

export interface Extraction {
  universe: Universe;
  /** Things that looked wrong but didn't stop the extraction. */
  warnings: string[];
  /** Bases with a market but nothing in space the player can dock at (asteroid miners, story bases). */
  skippedBases: string[];
  /** Icon files to write next to the data file: relative path → PNG bytes. */
  icons: Map<string, Buffer>;
}

const lower = (s: string | undefined) => s?.toLowerCase() ?? "";

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/**
 * Builds the app's Universe from a Freelancer install.
 *
 * - A base's price for a commodity is goods.ini `price` × the multiplier (7th field) of its
 *   `MarketGood` line, rounded. The base sells the commodity when both stock fields (4th, 5th)
 *   are above zero; it buys every commodity it lists.
 * - Only bases with a commodity market are kept, and only ships some base sells.
 * - Every id is lower-cased: the game ignores case and the files mix it.
 */
export function extractUniverse(files: InstallFiles, source: string): Extraction {
  const warnings: string[] = [];
  const warn = (msg: string) => warnings.push(msg);

  const freelancerIni = files.readIni("EXE/freelancer.ini");
  if (!freelancerIni) throw new Error(`No EXE/freelancer.ini under ${files.root}. Is this a Freelancer install folder?`);

  // [Data] lists the game's data files, relative to DATA. It can appear more than once.
  const dataSections = sectionsNamed(freelancerIni, "data");
  const dataFiles = (key: string) =>
    dataSections.flatMap((s) => getAll(s, key).map((v) => joinGamePath("DATA", v[0] ?? "")));
  const readAll = (key: string) =>
    dataFiles(key).flatMap((path) => {
      const ini = files.readIni(path);
      if (!ini) warn(`freelancer.ini lists ${path}, which isn't there.`);
      return ini ?? [];
    });

  // Names: resources.dll first, then the [Resources] DLLs in order.
  const dllNames = ["resources.dll", ...sectionsNamed(freelancerIni, "resources").flatMap((s) => getAll(s, "dll").map((v) => v[0] ?? ""))];
  const strings = new GameStrings(
    dllNames.map((dll) => {
      const bytes = files.readBytes(joinGamePath("EXE", dll));
      if (!bytes) warn(`Name file EXE/${dll} is missing; some names will show as internal ids.`);
      return bytes;
    }),
  );
  const name = (section: IniSection, key: string, fallback: string) => strings.get(getNumber(section, key)) ?? fallback;

  // Goods: commodity base prices, and the package → hull → ship chain for ships.
  const goods = readAll("goods");
  const basePrice = new Map<string, number>();
  const itemIcon = new Map<string, string>();
  const hullShip = new Map<string, string>();
  const packageHull = new Map<string, string>();
  for (const g of sectionsNamed(goods, "good")) {
    const nickname = lower(get(g, "nickname"));
    const category = lower(get(g, "category"));
    if (category === "commodity") {
      basePrice.set(nickname, getNumber(g, "price") ?? 0);
      const icon = get(g, "item_icon");
      if (icon) itemIcon.set(nickname, icon);
    }
    if (category === "shiphull") hullShip.set(nickname, lower(get(g, "ship")));
    if (category === "ship") packageHull.set(nickname, lower(get(g, "hull")));
  }

  // Commodity names and volumes come from the equipment files.
  const equipment = readAll("equipment");
  const commodities = new Map<string, Commodity>();
  for (const c of sectionsNamed(equipment, "commodity")) {
    const id = lower(get(c, "nickname"));
    if (!basePrice.has(id)) continue;
    const commodity: Commodity = { id, name: name(c, "ids_name", id), volume: getNumber(c, "volume") ?? 1 };
    // Decay drains a unit's hit points; one unit is lost each time a unit's worth is gone.
    const decay = getNumber(c, "decay_per_second") ?? 0;
    const hitPoints = getNumber(c, "hit_pts") ?? 0;
    if (decay > 0 && hitPoints > 0) commodity.decaySeconds = hitPoints / decay;
    commodities.set(id, commodity);
  }
  for (const id of basePrice.keys()) {
    if (!commodities.has(id)) commodities.set(id, { id, name: id, volume: 1 });
  }

  // Markets: commodity prices per base, and which bases sell which ship packages.
  const market: MarketEntry[] = [];
  const soldPackages = new Set<string>();
  for (const bg of sectionsNamed(readAll("markets"), "basegood")) {
    const base = lower(get(bg, "base"));
    for (const v of getAll(bg, "marketgood")) {
      const good = lower(v[0]);
      if (packageHull.has(good)) {
        soldPackages.add(good);
        continue;
      }
      const price = basePrice.get(good);
      if (price === undefined) continue;
      const multiplier = Number(v[6]);
      if (!Number.isFinite(multiplier) || multiplier <= 0 || price <= 0) {
        warn(`Skipped ${good} at ${base}: price ${price} × multiplier ${v[6]}.`);
        continue;
      }
      market.push({
        base,
        commodity: good,
        price: Math.round(price * multiplier),
        sells: Number(v[3]) > 0 && Number(v[4]) > 0,
      });
    }
  }

  // Map: systems and bases from universe.ini; factions and jump connections from each system file.
  const universePath = dataFiles("universe")[0] ?? "DATA\\universe\\universe.ini";
  const universeIni = files.readIni(universePath);
  if (!universeIni) throw new Error(`Can't find the universe file ${universePath}.`);
  const universeDir = gameDirname(universePath);

  // Solar archetypes: their type (PLANET, SUN, JUMP_HOLE...) and radius, for the map.
  const solarArch = new Map(
    sectionsNamed(readAll("solar"), "solar").map((a) => [
      lower(get(a, "nickname")),
      { type: lower(get(a, "type")), radius: getNumber(a, "solar_radius") },
    ]),
  );

  // Archetypes the player can dock at: stations with a berth, planets' docking rings.
  // Asteroid miners and other NPC-only "bases" only have moorings for NPC ships.
  const playerDockable = new Set(
    sectionsNamed(readAll("solar"), "solar")
      .filter((s) => getAll(s, "docking_sphere").some((v) => ["berth", "ring"].includes(lower(v[0]))))
      .map((s) => lower(get(s, "nickname"))),
  );

  // Planet archetypes: a base on one of these is a planet, any other base a station.
  const planetArchetypes = new Set(
    sectionsNamed(readAll("solar"), "solar")
      .filter((s) => lower(get(s, "type")) === "planet")
      .map((s) => lower(get(s, "nickname"))),
  );

  const systems: StarSystem[] = [];
  const connectionKeys = new Set<string>();
  const baseFaction = new Map<string, string>();
  const planetBases = new Set<string>();
  const mapObjects: MapObject[] = [];
  const mapZones: MapZone[] = [];
  for (const s of sectionsNamed(universeIni, "system")) {
    const id = lower(get(s, "nickname"));
    systems.push({ id, name: name(s, "strid_name", id) });
    const file = get(s, "file");
    const systemIni = file ? files.readIni(joinGamePath(universeDir, file)) : undefined;
    if (!systemIni) {
      warn(`System ${id} has no readable file (${file ?? "none listed"}).`);
      continue;
    }
    for (const obj of sectionsNamed(systemIni, "object")) {
      const mapObject = toMapObject(id, obj, playerDockable, solarArch, (o) => name(o, "ids_name", ""));
      if (mapObject) mapObjects.push(mapObject);
      const target = lower(get(obj, "goto"));
      if (target && target !== id) connectionKeys.add([id, target].sort().join("|"));
      const onBase = lower(get(obj, "base"));
      if (onBase && planetArchetypes.has(lower(get(obj, "archetype")))) planetBases.add(onBase);
      // The object the player docks at says whose base it is.
      const base = lower(get(obj, "dock_with") ?? get(obj, "base"));
      if (base && playerDockable.has(lower(get(obj, "archetype"))) && !baseFaction.has(base)) {
        baseFaction.set(base, lower(get(obj, "reputation")) || "unknown");
      }
    }
    // Nebulae and asteroid fields name the zone they fill.
    const zones = new Map(sectionsNamed(systemIni, "zone").map((z) => [lower(get(z, "nickname")), z]));
    for (const kind of ["nebula", "asteroids"] as const) {
      for (const field of sectionsNamed(systemIni, kind)) {
        const zone = zones.get(lower(get(field, "zone")));
        const shadow = zone && zoneShadow(zone);
        if (!shadow) continue;
        const fog = zone.entries.find((e) => e.key === "property_fog_color")?.values.map(Number);
        mapZones.push({
          system: id,
          kind,
          name: name(zone, "ids_name", "") || undefined,
          ...shadow,
          color: kind === "nebula" && fog?.length === 3 && fog.every(Number.isFinite) ? (fog as [number, number, number]) : undefined,
        });
      }
    }
  }
  const systemIds = new Set(systems.map((s) => s.id));
  const connections = [...connectionKeys]
    .map((k) => k.split("|") as [string, string])
    .filter(([a, b]) => systemIds.has(a) && systemIds.has(b));

  const marketBases = new Set(market.map((m) => m.base));
  const bases: Base[] = [];
  const skippedBases: string[] = [];
  for (const b of sectionsNamed(universeIni, "base")) {
    const id = lower(get(b, "nickname"));
    if (!marketBases.has(id)) continue;
    const faction = baseFaction.get(id);
    if (!faction) {
      skippedBases.push(`${name(b, "strid_name", id)} (${id})`);
      continue;
    }
    bases.push({
      id,
      name: name(b, "strid_name", id),
      system: lower(get(b, "system")),
      faction,
      kind: planetBases.has(id) ? "planet" : "station",
    });
    const baseFile = get(b, "file");
    const baseIni = baseFile ? files.readIni(joinGamePath("DATA", baseFile)) : undefined;
    if (baseIni?.some((s) => s.entries.some((e) => e.key === "price_variance"))) {
      warn(`${id} sets price_variance: its prices change on every visit, so the figures here are averages.`);
    }
  }
  const baseIds = new Set(bases.map((b) => b.id));
  const universeBaseIds = new Set(sectionsNamed(universeIni, "base").map((b) => lower(get(b, "nickname"))));
  for (const id of marketBases) if (!universeBaseIds.has(id)) warn(`Market lists ${id}, which universe.ini doesn't have.`);

  // Contraband: the goods lawful factions scan ships for. Pirates list goods too, but to rob them.
  const factionProps = files.readIni("DATA/missions/faction_prop.ini");
  const scanners = new Map<string, Set<string>>();
  if (!factionProps) warn("DATA/missions/faction_prop.ini is missing, so contraband isn't known.");
  for (const f of sectionsNamed(factionProps ?? [], "factionprops")) {
    if (lower(get(f, "legality")) !== "lawful") continue;
    if (getNumber(f, "scan_chance") === 0) continue;
    for (const v of getAll(f, "scan_for_cargo")) {
      const good = lower(v[0]);
      if (!scanners.has(good)) scanners.set(good, new Set());
      scanners.get(good)!.add(lower(get(f, "affiliation")));
    }
  }

  // Factions: names from initialworld.ini, only those that own a base or scan for contraband.
  const usedFactions = new Set(bases.map((b) => b.faction));
  if (factionProps) {
    for (const c of commodities.values()) {
      c.scannedBy = [...(scanners.get(c.id) ?? [])].sort();
      for (const f of c.scannedBy) usedFactions.add(f);
    }
  }
  const factions: Faction[] = [];
  for (const g of sectionsNamed(files.readIni("DATA/initialworld.ini") ?? [], "group")) {
    const id = lower(get(g, "nickname"));
    if (usedFactions.delete(id)) factions.push({ id, name: name(g, "ids_name", id) });
  }
  for (const id of usedFactions) factions.push({ id, name: id === "unknown" ? "Unknown faction" : id });

  // Ships: only ones a base sells, via package → hull → ship.
  const soldShips = new Set([...soldPackages].map((p) => hullShip.get(packageHull.get(p) ?? "")).filter(Boolean));
  const ships: Ship[] = [];
  for (const s of sectionsNamed(readAll("ships"), "ship")) {
    const id = lower(get(s, "nickname"));
    if (!soldShips.has(id)) continue;
    const hold = getNumber(s, "hold_size");
    if (hold === undefined) continue;
    const type = get(s, "type");
    ships.push({ id, name: name(s, "ids_name", id), hold, class: type ? titleCase(type) : undefined });
  }

  // Icons: each commodity's item_icon is a UTF file whose texture library holds a TGA picture.
  const tradedCommodities = [...commodities.values()].filter((c) => market.some((m) => m.commodity === c.id));
  const icons = new Map<string, Buffer>();
  const noIcon: string[] = [];
  for (const c of tradedCommodities) {
    const png = readIcon(files, itemIcon.get(c.id));
    if (!png) {
      noIcon.push(c.name);
      continue;
    }
    c.icon = `icons/${c.id}.png`;
    icons.set(c.icon, png);
  }
  if (noIcon.length) warn(`No readable icon for ${noIcon.length} commodit${noIcon.length === 1 ? "y" : "ies"}: ${noIcon.join(", ")}.`);

  // Faction emblems: the nations' flags and the few others the game draws.
  const newsArt = files.readBytes(NEWS_ART);
  const emblems = newsArt ? readEmblems(newsArt) : new Map<string, Buffer>();
  if (!emblems.size) warn(`No faction emblems: ${NEWS_ART} is missing or has none of the flags.`);
  for (const f of factions) {
    const emblem = emblemFor(f.id, emblems);
    if (!emblem) continue;
    f.icon = `icons/faction_${emblem}.png`;
    icons.set(f.icon, emblems.get(emblem)!);
  }

  const travel = travelTimes(mapObjects, bases.map((b) => b.id));
  const unreachable = travel.seconds.filter((t) => t < 0).length;
  if (unreachable) warn(`${unreachable} base-to-base trips have no path on the map; the app treats them as unreachable.`);

  return {
    skippedBases,
    icons,
    universe: {
      meta: { source, note: `Extracted from a Freelancer install (${source}).` },
      systems,
      connections,
      factions: factions.sort((a, b) => a.name.localeCompare(b.name)),
      commodities: tradedCommodities,
      bases,
      market: market.filter((m) => baseIds.has(m.base)),
      ships: ships.sort((a, b) => a.hold - b.hold || a.name.localeCompare(b.name)),
      travel,
      map: { objects: mapObjects, zones: mapZones },
    },
    warnings,
  };
}

/** PNG of the first decodable texture in an icon's UTF file, or undefined. */
function readIcon(files: InstallFiles, path: string | undefined): Buffer | undefined {
  if (!path) return undefined;
  const bytes = files.readBytes(joinGamePath("DATA", path));
  const library = bytes && child(parseUtf(bytes), "Texture library");
  for (const texture of library?.children ?? []) {
    const data = child(texture, "MIP0")?.data;
    const image = data && decodeTga(data);
    if (image) return encodePng(image);
  }
  return undefined;
}

/** A system-file object as the map needs it, or undefined if it's none of the kinds drawn or flown through. */
function toMapObject(
  system: string,
  obj: IniSection,
  playerDockable: Set<string>,
  solarArch: Map<string, { type: string; radius?: number }>,
  nameOf: (obj: IniSection) => string,
): MapObject | undefined {
  const pos = obj.entries.find((e) => e.key === "pos")?.values.map(Number);
  if (!pos || pos.length < 3 || pos.some((n) => !Number.isFinite(n))) return undefined;
  const archetype = lower(get(obj, "archetype"));
  const arch = solarArch.get(archetype);
  const dockBase = lower(get(obj, "dock_with") ?? get(obj, "base"));
  const docksAt = dockBase && playerDockable.has(archetype) ? dockBase : undefined;
  const gotoValues = obj.entries.find((e) => e.key === "goto")?.values;
  const goto = gotoValues?.[0] && gotoValues[1] ? { system: lower(gotoValues[0]), object: lower(gotoValues[1]) } : undefined;
  const nextRing = lower(get(obj, "next_ring")) || undefined;
  const isRing = arch?.type === "tradelane_ring" || Boolean(nextRing) || Boolean(get(obj, "prev_ring"));

  const kind: MapKind | undefined = docksAt
    ? "base"
    : goto
      ? arch?.type === "jump_hole" ? "hole" : "gate"
      : isRing
        ? "ring"
        : arch?.type === "planet"
          ? "planet"
          : arch?.type === "sun"
            ? "sun"
            : undefined;
  if (!kind) return undefined;
  const drawn = kind === "planet" || kind === "sun";
  return {
    system,
    nickname: lower(get(obj, "nickname")),
    pos: pos.slice(0, 3).map(Math.round) as Vec3,
    kind,
    name: drawn ? nameOf(obj) || undefined : undefined,
    radius: drawn ? arch?.radius : undefined,
    docksAt,
    goto,
    nextRing,
  };
}
