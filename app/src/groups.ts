/**
 * How the access page groups factions and systems. The game's ids carry it: li_n_grp is Liberty's
 * navy, co_* are companies, gd_* guilds, fc_* the unlawful; systems are li01, br02, iw03…
 * Ids from a mod that follow another pattern land in "Other".
 */
export type FactionKind = "official" | "company" | "guild" | "criminal" | "other";

export const FACTION_GROUPS: { kind: FactionKind; title: string }[] = [
  { kind: "official", title: "Police and military" },
  { kind: "company", title: "Companies" },
  { kind: "guild", title: "Guilds" },
  { kind: "criminal", title: "Criminals and rebels" },
  { kind: "other", title: "Other" },
];

export function factionKind(id: string): FactionKind {
  // A nation's _m_ faction is its mining company (BMM, Krüger), not an arm of the state.
  if (/^(li|br|ku|rh)_m_/.test(id) || id.startsWith("co_")) return "company";
  if (/^(li|br|ku|rh)_/.test(id)) return "official";
  if (id.startsWith("gd_")) return "guild";
  if (id.startsWith("fc_")) return "criminal";
  return "other";
}

export const REGIONS: { prefix: string; title: string }[] = [
  { prefix: "li", title: "Liberty" },
  { prefix: "br", title: "Bretonia" },
  { prefix: "ku", title: "Kusari" },
  { prefix: "rh", title: "Rheinland" },
  { prefix: "iw", title: "Independent Worlds" },
  { prefix: "bw", title: "Border Worlds" },
  { prefix: "ew", title: "Edge Worlds" },
  { prefix: "", title: "Other" },
];

/** The region prefix of a system id, or "" when it follows no known pattern. */
export function regionOf(system: string): string {
  const prefix = /^([a-z]{2})\d/.exec(system)?.[1] ?? "";
  if (prefix === "hi") return "ew"; // Omicron Alpha and Gamma, the far end of the Edge Worlds
  return REGIONS.some((r) => r.prefix === prefix) ? prefix : "";
}
