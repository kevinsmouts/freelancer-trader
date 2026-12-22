import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { gameId } from "../src/game-id.ts";
import type { LiveStatus } from "../src/live-state.ts";
import { bridgeServer } from "./server.ts";
import { simulatedGame } from "./simulated-game.ts";
import { gameWatcher } from "./watcher.ts";

// The bridge: reads the running game and serves the app with its live values.
//   node bridge/main.ts [--port 4710] [--simulate]

const PORT = Number(process.argv[process.argv.indexOf("--port") + 1]) || 4710;
const simulate = process.argv.includes("--simulate");
const appFolder = resolve(import.meta.dirname, "../dist");

const say = (text: string) => console.log(`${new Date().toLocaleTimeString()}  ${text}`);
const MESSAGES: Record<LiveStatus, string> = {
  closed: "Waiting for Freelancer to start.",
  idle: "Freelancer is running. Waiting for a single-player game to be loaded.",
  live: "Reading your game.",
  unsupported: "This version of Freelancer isn't one the bridge knows, so it won't read it.",
  denied: "Windows doesn't let the bridge read Freelancer. If the game runs as administrator, start the bridge as administrator too.",
};

function realGame() {
  const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
  return import("./windows.ts").then(({ windowsGameFinder }) => ({ find: windowsGameFinder("Freelancer.exe"), hash }));
}

/** Changes the made-up game from the keyboard: `credits 500`, `dock li01_01_base`, `loaded false`, `running false`. */
function fakeGame() {
  const { player, find, hash } = simulatedGame();
  const dock = (base: string) => (player.base = player.lastBase = gameId(base));
  dock("li01_01_base");
  createInterface({ input: process.stdin }).on("line", (line) => {
    const [what = "", value = ""] = line.trim().split(/\s+/);
    if (what === "dock") dock(value);
    else if (what === "credits") player.credits = Number(value);
    else if (what === "loaded" || what === "running" || what === "online" || what === "denied") player[what] = value === "true";
  });
  return { find, hash };
}

if (!simulate && process.platform !== "win32") {
  console.error("The bridge reads the game on Windows. Elsewhere, run it with --simulate to work on the app.");
  process.exit(1);
}
if (!existsSync(join(appFolder, "index.html"))) {
  console.error("The app isn't built yet. Run `pnpm build` first.");
  process.exit(1);
}

const { find, hash } = simulate ? fakeGame() : await realGame();
const look = gameWatcher(find, hash, Date.now);
const { server, publish } = bridgeServer(appFolder);

server.on("error", (err: NodeJS.ErrnoException) => {
  console.error(err.code === "EADDRINUSE" ? `Port ${PORT} is taken. Is the bridge already running?` : err.message);
  process.exit(1);
});
server.listen(PORT, () => {
  const addresses = Object.values(networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal);
  console.log("\nFreelancer Trader. Keep this window open while you play.\n");
  console.log(`  On this computer:   http://localhost:${PORT}`);
  for (const a of addresses) console.log(`  On another screen:  http://${a!.address}:${PORT}`);
  console.log("");
  let status: LiveStatus | undefined;
  let failure = "";
  const tick = () => {
    try {
      const state = look();
      publish(state);
      if (state.status !== status) say(MESSAGES[state.status]);
      status = state.status;
      failure = "";
    } catch (err) {
      const message = (err as Error).message;
      if (message !== failure) say(`Reading failed, trying again: ${message}`);
      failure = message;
      publish({ status: "idle" });
    }
    setTimeout(tick, 500);
  };
  tick();
});
