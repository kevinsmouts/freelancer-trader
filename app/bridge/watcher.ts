import type { LivePlayer, LiveState } from "../src/live-state.ts";

/** The running game, read only. */
export interface GameProcess {
  /** Where the bytes can't be read, undefined: the game closed, or the address isn't in use. */
  read(address: number, size: number): Buffer | undefined;
  /** The program files the game has loaded. */
  modules(): GameModule[];
  close(): void;
}

export interface GameModule {
  name: string;
  path: string;
  base: number;
}

/** Finds the running game: undefined when there is none, "denied" when Windows won't open it. */
export type FindGame = () => GameProcess | "denied" | undefined;

/**
 * SHA-256 of the files whose memory layout is known. Not the version numbers: the exe of the
 * HD Edition reports 1.0.1223.11, the number of the unpatched game.
 */
export const KNOWN_FILES = {
  "freelancer.exe": "10cd298dc9ab24b72a99195c9d18bf639edd3941412f8c79473143bf62bf9ef6",
  "server.dll": "ed67317bc441e127efc9c0c037659057ae8640cdd15215dd118f89444bb32dc0",
};

/** Addresses in Freelancer.exe, from biqqles/flair (MPL-2.0), confirmed in the game. */
export const GAME = { loaded: 0x67e9d4, credits: 0x673364 };

/** `Players`, which Server.dll exports by name. It starts with a pointer to the player's record. */
export const PLAYERS_OFFSET = 0xb0260;

/** Places in the player's record, from the PlayerData layout in FLHook's FLCoreServer.h, confirmed in the game. */
export const RECORD = { ship: 0x264, credits: 0x31c, system: 0x3e0, base: 0x3ec, lastBase: 0x3f0, size: 0x3f4 };

/** Ids always have the top bit set and the next one clear. */
const isId = (n: number) => n >>> 30 === 0b10;

/**
 * Follows the game from closed to live. Each call reads it afresh; `hash` gives a file's SHA-256.
 *
 * It reads the record in the game's server library. In single player that library runs inside the
 * game; online it runs elsewhere, there is no record here, and the state stays "idle".
 */
export function gameWatcher(find: FindGame, hash: (path: string) => string, now: () => number): () => LiveState {
  let game: GameProcess | undefined;
  let checked = false;
  let supported = false;
  let players = 0;
  let loadedAt: number | undefined;

  function close(): LiveState {
    game?.close();
    game = undefined;
    checked = false;
    loadedAt = undefined;
    return { status: "closed" };
  }

  /** Looks at the game's files once Server.dll is among them. False while it isn't. */
  function checkFiles(from: GameProcess): boolean {
    const modules = from.modules();
    const file = (name: string) => modules.find((m) => m.name.toLowerCase() === name);
    const server = file("server.dll");
    if (!server) return false;
    supported = Object.entries(KNOWN_FILES).every(([name, sha]) => {
      const module = file(name);
      return module && hash(module.path) === sha;
    });
    players = server.base + PLAYERS_OFFSET;
    return true;
  }

  function readPlayer(from: GameProcess): LivePlayer | undefined {
    const record = from.read(players, 4)?.readUInt32LE();
    const bytes = record ? from.read(record, RECORD.size) : undefined;
    if (!bytes) return undefined;
    const base = bytes.readUInt32LE(RECORD.base);
    const lastBase = bytes.readUInt32LE(RECORD.lastBase);
    const credits = bytes.readInt32LE(RECORD.credits);
    const looksRight =
      isId(bytes.readUInt32LE(RECORD.ship)) && isId(bytes.readUInt32LE(RECORD.system)) &&
      (base === 0 || isId(base)) && (lastBase === 0 || isId(lastBase)) && credits >= 0;
    if (!looksRight) return undefined;
    if (loadedAt === undefined) {
      // A record left over from an earlier game wouldn't match what the screen shows.
      if (from.read(GAME.credits, 4)?.readInt32LE() !== credits) return undefined;
      loadedAt = now();
    }
    return { loadedAt, credits, lastBase };
  }

  return () => {
    if (!game) {
      const found = find();
      if (!found) return { status: "closed" };
      if (found === "denied") return { status: "denied" };
      game = found;
    }
    const loaded = game.read(GAME.loaded, 4)?.readInt32LE();
    if (loaded === undefined) return close();
    if (!checked) checked = checkFiles(game);
    if (checked && !supported) return { status: "unsupported" };
    const player = checked && loaded ? readPlayer(game) : undefined;
    if (!player) {
      loadedAt = undefined;
      return { status: "idle" };
    }
    return { status: "live", player };
  };
}
