import { beforeEach, describe, expect, it } from "vitest";
import { simulatedGame } from "./simulated-game";
import { gameWatcher } from "./watcher";

describe("game watcher", () => {
  let game: ReturnType<typeof simulatedGame>;
  let time: number;
  let look: ReturnType<typeof gameWatcher>;
  beforeEach(() => {
    game = simulatedGame();
    time = 1;
    look = gameWatcher(game.find, game.hash, () => time);
  });

  it("reads credits and the last base, also in flight", () => {
    expect(look()).toEqual({ status: "live", player: { loadedAt: 1, credits: 1000, lastBase: 0x80000003 } });
    Object.assign(game.player, { base: 0, credits: 700 });
    time = 2;
    expect(look()).toEqual({ status: "live", player: { loadedAt: 1, credits: 700, lastBase: 0x80000003 } });
  });

  it("tells a reloaded game from the one before", () => {
    look();
    game.player.loaded = false;
    expect(look()).toEqual({ status: "idle" });
    game.player.loaded = true;
    time = 9;
    expect(look().player?.loadedAt).toBe(9);
  });

  it("stays idle online, where there is no player record", () => {
    game.player.online = true;
    expect(look()).toEqual({ status: "idle" });
  });

  it("doesn't trust a record that disagrees with the screen when a game loads", () => {
    game.player.shown = 5;
    expect(look()).toEqual({ status: "idle" });
    game.player.shown = undefined;
    expect(look().status).toBe("live");
    // The screen may lag behind later on.
    game.player.shown = 5;
    expect(look().status).toBe("live");
  });

  it("doesn't take other memory for a record", () => {
    game.player.system = 0x1234;
    expect(look()).toEqual({ status: "idle" });
  });

  it.each(["exe", "server"] as const)("refuses a game whose %s it doesn't know", (file) => {
    game.player[file] = "another";
    expect(look()).toEqual({ status: "unsupported" });
  });

  it("follows the game closing and starting again", () => {
    look();
    game.player.running = false;
    expect(look()).toEqual({ status: "closed" });
    Object.assign(game.player, { running: true, denied: true });
    expect(look()).toEqual({ status: "denied" });
    game.player.denied = false;
    expect(look().status).toBe("live");
  });
});
