/**
 * Reads a Freelancer install and writes the app's data file.
 *
 *   pnpm extract "/path/to/Freelancer" [--out public/data/universe.json]
 *
 * Run it again only after installing or changing a mod: vanilla prices never change.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { InstallFiles } from "./lib/files.ts";
import { extractUniverse } from "./lib/universe.ts";

// pnpm hands a "--" separator on to the script, where npm swallows it.
const args = process.argv.slice(2).filter((a) => a !== "--");
const outFlag = args.indexOf("--out");
const out = outFlag === -1
  ? resolve(dirname(fileURLToPath(import.meta.url)), "../public/data/universe.json")
  : resolve(args.splice(outFlag, 2)[1] ?? "");
const install = args[0];

if (!install) {
  console.error('Usage: pnpm extract "/path/to/Freelancer" [--out file.json]');
  process.exit(1);
}

const root = resolve(install);
const { universe, warnings, skippedBases, icons } = extractUniverse(new InstallFiles(root), basename(root));

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(universe) + "\n");

// Icons go next to the data file; clear old ones so a re-run leaves no strays.
rmSync(join(dirname(out), "icons"), { recursive: true, force: true });
for (const [path, png] of icons) {
  mkdirSync(dirname(join(dirname(out), path)), { recursive: true });
  writeFileSync(join(dirname(out), path), png);
}

const u = universe;
console.log(`Read ${root}`);
console.log(
  `  ${u.systems.length} systems, ${u.connections.length} jump connections, ${u.bases.length} trading bases, ` +
    `${u.factions.length} factions, ${u.commodities.length} commodities, ${u.market.length} prices, ${u.ships?.length ?? 0} ships, ${icons.size} icons`,
);
console.log(`Wrote ${out}`);
if (skippedBases.length) {
  console.log(`\nLeft out ${skippedBases.length} base(s) with a market but nowhere for the player to dock:`);
  console.log(`  ${skippedBases.join(", ")}`);
}
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`);
  for (const w of warnings) console.log(`  - ${w}`);
}
