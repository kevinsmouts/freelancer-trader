import { GAME, KNOWN_FILES, PLAYERS_OFFSET, RECORD, type FindGame, type GameProcess } from "./watcher.ts";

const SERVER_BASE = 0x6ce0000;
const RECORD_AT = 0x1d6ffb84;

/** A stand-in for the running game, for the tests and for working on the app without the game. */
export function simulatedGame() {
  const player = {
    running: true, loaded: true, online: false, denied: false,
    ship: 0x80000001, system: 0x80000002, base: 0x80000003, lastBase: 0x80000003,
    credits: 1000,
    /** What the screen shows, when it differs from the record. */
    shown: undefined as number | undefined,
    exe: KNOWN_FILES["freelancer.exe"], server: KNOWN_FILES["server.dll"],
  };

  const int = (n: number) => {
    const bytes = Buffer.alloc(4);
    bytes.writeInt32LE(n | 0);
    return bytes;
  };
  const process: GameProcess = {
    read(address, size) {
      if (!player.running) return undefined;
      if (address === GAME.loaded) return int(player.loaded ? 1 : 0);
      if (address === GAME.credits) return int(player.shown ?? player.credits);
      if (address === SERVER_BASE + PLAYERS_OFFSET) return int(player.online ? 0 : RECORD_AT);
      if (address !== RECORD_AT) return undefined;
      const record = Buffer.alloc(size);
      for (const field of ["ship", "credits", "system", "base", "lastBase"] as const) int(player[field]).copy(record, RECORD[field]);
      return record;
    },
    modules: () => [
      { name: "Freelancer.exe", path: "exe", base: 0x400000 },
      { name: "Server.dll", path: "server", base: SERVER_BASE },
    ],
    close() {},
  };
  const find: FindGame = () => (!player.running ? undefined : player.denied ? "denied" : process);
  const hash = (path: string) => (path === "exe" ? player.exe : player.server);
  return { player, find, hash };
}
