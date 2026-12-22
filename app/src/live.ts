import { gameId } from "./game-id";
import type { LivePlayer, LiveState } from "./live-state";
import type { Settings } from "./state";
import type { Base } from "./types";

/** The settings the game can fill in. */
export type LiveField = "here" | "credits";

/**
 * Where a value comes from: typed by the player, read from the game, or pinned: typed to replace
 * a live value, and kept until the player goes back to live.
 */
export type ValueSource = "typed" | "game" | "pinned";

/** What a field shows about its value. */
export type FieldMark = "none" | "live" | "stale" | "pinned";

export const fieldMark = (source: ValueSource, isLive: boolean): FieldMark =>
  source === "game" ? (isLive ? "live" : "stale") : source === "pinned" && isLive ? "pinned" : "none";

/** Finds a base by the number the game uses for it. */
export function baseFinder(bases: Base[]): (id: number) => Base | undefined {
  const byId = new Map(bases.map((b) => [gameId(b.id), b]));
  return (id) => byId.get(id);
}

/**
 * Puts what the game says into the settings, except into pinned fields. A base the data doesn't
 * have, such as a story base, leaves the current base as it was.
 *
 * `landedAt` is the base the player has flown to since the last time: not one they were at because
 * another save was loaded.
 */
export function takeLive(settings: Settings, player: LivePlayer, base: Base | undefined): { changed: boolean; landedAt?: string } {
  const before = settings.lastSeen;
  settings.lastSeen = { loadedAt: player.loadedAt, base: player.lastBase };
  const flew = before?.loadedAt === player.loadedAt && before.base !== player.lastBase;

  let changed = false;
  if (settings.sources.credits !== "pinned") {
    changed ||= settings.credits !== player.credits;
    settings.credits = player.credits;
    settings.sources.credits = "game";
  }
  if (base && settings.sources.here !== "pinned") {
    changed ||= settings.here !== base.id;
    settings.here = base.id;
    settings.sources.here = "game";
  } else if (!base && settings.sources.here === "game") {
    settings.sources.here = "typed"; // The game no longer confirms it, so it must not show as live.
  }
  return { changed, landedAt: flew ? base?.id : undefined };
}

/**
 * Listens to the bridge that serves this page. Calls back with every state, and with undefined
 * when the bridge stops answering. Without a bridge, as with `pnpm dev`, it never calls.
 */
export function listenToBridge(onState: (state: LiveState | undefined) => void): void {
  let seen = false;
  const connect = () => {
    const stream = new EventSource("api/live");
    stream.onmessage = (e: MessageEvent<string>) => {
      seen = true;
      onState(JSON.parse(e.data));
    };
    stream.onerror = () => {
      if (seen) onState(undefined);
      // The browser tries again by itself, unless something else answered in the bridge's place.
      if (seen && stream.readyState === EventSource.CLOSED) setTimeout(connect, 5000);
    };
  };
  connect();
}
