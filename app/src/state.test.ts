import { beforeEach, describe, expect, it } from "vitest";
import { loadSettings, openBases, saveSettings, tradingFactions, tradingSystems } from "./state";
import type { Universe } from "./types";

// Two factions across two systems, plus a faction and a system with no bases.
const universe: Universe = {
  meta: { source: "test" },
  systems: [
    { id: "ny", name: "New York" },
    { id: "ca", name: "California" },
    { id: "empty", name: "Empty" },
  ],
  connections: [["ny", "ca"]],
  factions: [
    { id: "navy", name: "Navy" },
    { id: "rogues", name: "Rogues" },
    { id: "ghosts", name: "Ghosts" },
  ],
  commodities: [],
  bases: [
    { id: "ny-navy", name: "NY Navy", system: "ny", faction: "navy" },
    { id: "ny-rogues", name: "NY Rogues", system: "ny", faction: "rogues" },
    { id: "ca-navy", name: "CA Navy", system: "ca", faction: "navy" },
    { id: "ca-rogues", name: "CA Rogues", system: "ca", faction: "rogues" },
  ],
  market: [],
};

describe("openBases", () => {
  it("opens a base only when both its faction and its system are on", () => {
    expect([...openBases(universe, ["navy"], ["ny", "ca"])]).toEqual(["ny-navy", "ca-navy"]);
    expect([...openBases(universe, ["navy", "rogues"], ["ca"])]).toEqual(["ca-navy", "ca-rogues"]);
    expect([...openBases(universe, ["rogues"], ["ny"])]).toEqual(["ny-rogues"]);
    expect(openBases(universe, [], ["ny", "ca"]).size).toBe(0);
  });

  it("offers only factions and systems that have bases", () => {
    expect(tradingFactions(universe).map((f) => f.id)).toEqual(["navy", "rogues"]);
    expect(tradingSystems(universe).map((s) => s.id)).toEqual(["ny", "ca"]);
  });
});

describe("loadSettings", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    globalThis.localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as Storage;
  });

  it("starts with every faction and system on", () => {
    const s = loadSettings(universe);
    expect(s.factions).toEqual(["navy", "rogues"]);
    expect(s.systems).toEqual(["ny", "ca"]);
  });

  it("keeps saved choices, dropping ids the data no longer has", () => {
    saveSettings(universe, { ...loadSettings(universe), factions: ["rogues", "gone"], systems: ["ca"] });
    const s = loadSettings(universe);
    expect(s.factions).toEqual(["rogues"]);
    expect(s.systems).toEqual(["ca"]);
  });

  it("turns an old list of ticked bases into the factions and systems they belong to", () => {
    store.set("freelancer-trader:v1:test", JSON.stringify({ accessible: ["ca-navy"] }));
    const s = loadSettings(universe);
    expect(s.factions).toEqual(["navy"]);
    expect(s.systems).toEqual(["ca"]);
    expect("accessible" in s).toBe(false);
  });

  it("fills in the planning choices older saves lack, and drops a destination or good that is gone", () => {
    store.set("freelancer-trader:v1:test", JSON.stringify({ hold: 80, destination: "gone", avoid: ["gone"], hassle: { secondsPerJump: 5 } }));
    expect(loadSettings(universe)).toMatchObject({
      hold: 80, destination: "", avoid: [], mode: "trades", maxStops: 3, hassle: { secondsPerJump: 5, secondsPerStop: 30 },
    });
  });
});
