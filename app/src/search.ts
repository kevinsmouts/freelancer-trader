import type { Base, StarSystem } from "./types";

/** Lower case, without accents: "curacao" finds Planet Curaçao. */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word typed appears somewhere in the text, in any order. */
export function matches(text: string, query: string): boolean {
  const t = fold(text);
  return fold(query).split(/\s+/).every((word) => t.includes(word));
}

/** How well a name answers what was typed: 0 the whole name, 1 its start, 2 the start of a word, 3 anywhere. */
function closeness(name: string, query: string): number {
  const n = fold(name);
  const q = fold(query).trim();
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  return n.includes(` ${q}`) ? 2 : 3;
}

export interface PlaceHit {
  system: StarSystem;
  /** The bases that matched; empty when only the system's own name did. */
  bases: Base[];
}

/**
 * Systems whose name matches or that hold a matching base, in the order given, and the single
 * closest match, which is the one to show straight away.
 */
export function findPlaces(systems: StarSystem[], bases: Base[], query: string) {
  const hits: PlaceHit[] = [];
  let best: { system: string; base?: string; score: number } | undefined;
  const offer = (score: number, system: string, base?: string) => {
    if (!best || score < best.score) best = { system, base, score };
  };
  for (const system of systems) {
    const named = matches(system.name, query);
    const found = bases.filter((b) => b.system === system.id && matches(b.name, query));
    if (!named && !found.length) continue;
    hits.push({ system, bases: found });
    if (named) offer(closeness(system.name, query), system.id);
    for (const b of found) offer(closeness(b.name, query), system.id, b.id);
  }
  return { hits, best: best && { system: best.system, base: best.base } };
}
