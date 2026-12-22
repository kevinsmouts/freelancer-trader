import { expect, it, describe } from "vitest";
import { gameId } from "./game-id";
import { baseFinder, fieldMark, takeLive } from "./live";
import { defaultSettings } from "./state";
import type { Universe } from "./types";

const universe = {
  meta: { source: "test" }, systems: [], connections: [], factions: [], commodities: [], market: [],
  bases: ["a", "b"].map((id) => ({ id, name: id, system: "s", faction: "f" })),
} satisfies Universe;
const find = baseFinder(universe.bases);
const at = (base: string, credits = 100, loadedAt = 1) => ({ loadedAt, credits, lastBase: gameId(base) });

describe("taking live values", () => {
  const start = () => defaultSettings(universe);
  const take = (settings: ReturnType<typeof start>, player: ReturnType<typeof at>) => takeLive(settings, player, find(player.lastBase));

  it("replaces what was typed, and reports a change only when there is one", () => {
    const settings = start();
    expect(take(settings, at("b"))).toEqual({ changed: true, landedAt: undefined });
    expect(settings).toMatchObject({ here: "b", credits: 100, sources: { here: "game", credits: "game" } });
    expect(take(settings, at("b")).changed).toBe(false);
  });

  it("leaves pinned fields alone but still notices a landing", () => {
    const settings = start();
    take(settings, at("a"));
    settings.credits = 5000;
    settings.sources = { here: "pinned", credits: "pinned" };
    expect(take(settings, at("b", 200))).toEqual({ changed: false, landedAt: "b" });
    expect(settings).toMatchObject({ here: "a", credits: 5000 });
  });

  it("doesn't take loading another save for a landing", () => {
    const settings = start();
    take(settings, at("a"));
    expect(take(settings, at("b", 100, 2)).landedAt).toBeUndefined();
    expect(take(settings, at("a", 100, 2)).landedAt).toBe("a");
  });

  it("keeps the current base at a base the data doesn't have", () => {
    const settings = start();
    take(settings, at("b"));
    expect(take(settings, at("story_base"))).toEqual({ changed: false, landedAt: undefined });
    expect(settings).toMatchObject({ here: "b", sources: { here: "typed" } });
    expect(take(settings, at("b")).landedAt).toBe("b");
  });
});

it("marks a value by its source and whether the game confirms it", () => {
  expect(fieldMark("game", true)).toBe("live");
  expect(fieldMark("game", false)).toBe("stale");
  expect(fieldMark("pinned", true)).toBe("pinned");
  expect(fieldMark("pinned", false)).toBe("none");
  expect(fieldMark("typed", true)).toBe("none");
});
