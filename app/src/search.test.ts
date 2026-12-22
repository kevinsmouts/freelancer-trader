import { describe, expect, it } from "vitest";
import { findPlaces, matches } from "./search";
import type { Base } from "./types";

const systems = [
  { id: "aa01", name: "Alder" },
  { id: "bb01", name: "Birch" },
];
const base = (id: string, name: string, system: string): Base => ({ id, name, system, faction: "f" });
const bases = [base("a1", "Planet Birchwood", "aa01"), base("b1", "Çedar Station", "bb01"), base("b2", "Planet Oak", "bb01")];

describe("search", () => {
  it("ignores case, accents and word order", () => {
    expect(matches("Planet Curaçao", "curacao pla")).toBe(true);
    expect(matches("Planet Curaçao", "curacao moon")).toBe(false);
    expect(matches("Anything", "")).toBe(true);
  });

  it("finds the system a base is in", () => {
    const { hits, best } = findPlaces(systems, bases, "cedar");
    expect(hits.map((h) => [h.system.id, h.bases.map((b) => b.id)])).toEqual([["bb01", ["b1"]]]);
    expect(best).toEqual({ system: "bb01", base: "b1" });
  });

  it("shows the closest name first, whatever its place in the list", () => {
    const { hits, best } = findPlaces(systems, bases, "birch");
    expect(hits.map((h) => h.system.id)).toEqual(["aa01", "bb01"]);
    expect(best).toEqual({ system: "bb01", base: undefined });
  });

  it("has no best match when nothing matches", () => {
    expect(findPlaces(systems, bases, "zzz")).toEqual({ hits: [], best: undefined });
  });
});
