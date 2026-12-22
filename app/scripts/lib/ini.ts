/**
 * Freelancer's text INI format: `[Section]` headers, `key = a, b, c` lines, `;` comments.
 * Section names repeat (one `[Base]` per base), and so do keys (one `MarketGood` per good),
 * so a file is a list of sections and a section is a list of entries.
 * Section names and keys are lower-cased: the game ignores their case.
 */
export interface IniSection {
  name: string;
  entries: IniEntry[];
}

export interface IniEntry {
  key: string;
  values: string[];
}

export function parseIni(text: string): IniSection[] {
  const sections: IniSection[] = [];
  let current: IniSection | undefined;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, "").trim();
    if (!line) continue;
    const header = line.match(/^\[(.+)\]$/);
    if (header) {
      current = { name: header[1]!.trim().toLowerCase(), entries: [] };
      sections.push(current);
      continue;
    }
    if (!current) continue;
    const eq = line.indexOf("=");
    const key = (eq === -1 ? line : line.slice(0, eq)).trim().toLowerCase();
    const values = eq === -1 ? [] : line.slice(eq + 1).split(",").map((v) => v.trim());
    current.entries.push({ key, values });
  }
  return sections;
}

/** First value of the first entry with this key. */
export function get(section: IniSection, key: string): string | undefined {
  return section.entries.find((e) => e.key === key)?.values[0];
}

/** First value as a number, or undefined when missing or not a number. */
export function getNumber(section: IniSection, key: string): number | undefined {
  const v = get(section, key);
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function getAll(section: IniSection, key: string): string[][] {
  return section.entries.filter((e) => e.key === key).map((e) => e.values);
}

export function sectionsNamed(sections: IniSection[], name: string): IniSection[] {
  return sections.filter((s) => s.name === name);
}
