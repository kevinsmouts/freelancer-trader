import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildUtf, tinyTga } from "../fixtures/build-utf.ts";
import { InstallFiles } from "./files.ts";
import { decodeTga } from "./image.ts";
import { get, getAll, parseIni } from "./ini.ts";
import { GameStrings } from "./strings.ts";
import { extractUniverse } from "./universe.ts";
import { child, parseUtf } from "./utf.ts";

const fixture = join(import.meta.dirname, "../fixtures/mini-install");

describe("parseIni", () => {
  it("reads repeated sections and keys, ignoring case, comments and CRLF", () => {
    const ini = parseIni("\uFEFF; header\r\n[BaseGood]\r\nBase = X ; trailing\r\nMarketGood = a, 1, 2\r\nmarketgood = b\r\n[basegood]\r\nbase = Y\r\n");
    expect(ini.map((s) => s.name)).toEqual(["basegood", "basegood"]);
    expect(get(ini[0]!, "base")).toBe("X");
    expect(getAll(ini[0]!, "marketgood")).toEqual([["a", "1", "2"], ["b"]]);
  });
});

describe("InstallFiles", () => {
  it("finds files by Windows-style paths whatever their case", () => {
    const files = new InstallFiles(fixture);
    expect(files.resolve("data\\equipment\\GOODS.ini")).toMatch(/DATA\/EQUIPMENT\/goods\.ini$/);
    expect(files.resolve("DATA\\nope.ini")).toBeUndefined();
  });

  it("refuses binary INI files with a clear message", () => {
    const dir = mkdtempSync(join(tmpdir(), "fl-bini-"));
    writeFileSync(join(dir, "goods.ini"), Buffer.from("BINI\x01\x00\x00\x00", "latin1"));
    expect(() => new InstallFiles(dir).readIni("goods.ini")).toThrow(/binary INI format/);
  });
});

describe("GameStrings", () => {
  it("picks the DLL from the high 16 bits and finds nothing in a missing DLL", () => {
    const strings = new GameStrings([undefined, undefined]);
    expect(strings.get((1 << 16) | 5)).toBeUndefined();
    expect(strings.get(undefined)).toBeUndefined();
  });
});

describe("parseUtf", () => {
  it("walks nested nodes and returns leaf data", () => {
    const file = buildUtf({
      name: "\\",
      children: [
        { name: "A", children: [{ name: "leaf1", data: Buffer.from("one") }, { name: "leaf2", data: Buffer.from("two") }] },
        { name: "B", children: [] },
      ],
    });
    const root = parseUtf(file);
    expect(root?.children.map((c) => c.name)).toEqual(["A", "B"]);
    expect(child(child(root, "a"), "LEAF2")?.data?.toString()).toBe("two");
  });

  it("rejects files that aren't UTF", () => {
    expect(parseUtf(Buffer.from("not a utf file at all, really not one at all"))).toBeUndefined();
  });
});

describe("decodeTga", () => {
  it("decodes true-colour pixels and flips bottom-up rows", () => {
    const image = decodeTga(tinyTga());
    expect(image).toMatchObject({ width: 2, height: 2 });
    // Top row: blue, white. Bottom row: red, green.
    expect([...image!.pixels]).toEqual([0, 0, 255, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
  });

  it("decodes colour-mapped, run-length encoded pixels", () => {
    const header = Buffer.alloc(18);
    header.set([0, 1, 9], 0); // colour map, RLE colour-mapped
    header.writeUInt16LE(2, 5); // 2 palette entries
    header[7] = 24;
    header.writeUInt16LE(3, 12);
    header.writeUInt16LE(1, 14);
    header[16] = 8;
    header[17] = 0x20; // top-down
    const palette = Buffer.from([0, 0, 0, 255, 0, 0]); // black, blue (BGR)
    const pixels = Buffer.from([0x82, 1]); // run of 3 × entry 1
    const image = decodeTga(Buffer.concat([header, palette, pixels]));
    expect([...image!.pixels]).toEqual([0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255]);
  });
});

describe("extractUniverse", () => {
  const { universe, warnings, skippedBases, icons } = extractUniverse(new InstallFiles(fixture), "mini");
  const price = (base: string, commodity: string) =>
    universe.market.find((m) => m.base === base && m.commodity === commodity);

  it("prices goods at base price × multiplier, rounded", () => {
    expect(price("aa01_01_base", "commodity_ore")).toMatchObject({ price: 90, sells: true });
    expect(price("aa01_01_base", "commodity_gems")).toMatchObject({ price: 167, sells: false });
    expect(price("bb01_01_base", "commodity_ore")).toMatchObject({ price: 250, sells: false });
  });

  it("lower-cases every id", () => {
    expect(universe.bases.map((b) => b.id).sort()).toEqual(["aa01_01_base", "bb01_01_base"]);
    expect(universe.systems.map((s) => s.id)).toEqual(["aa01", "bb01"]);
  });

  it("leaves out bases the player can't dock at", () => {
    expect(skippedBases).toEqual(["aa01_miner (aa01_miner)"]);
    expect(universe.market.some((m) => m.base === "aa01_miner")).toBe(false);
  });

  it("tells planets from stations by the archetype of the object the base sits on", () => {
    expect(universe.bases.map((b) => `${b.id}:${b.kind}`).sort()).toEqual(["aa01_01_base:station", "bb01_01_base:planet"]);
  });

  it("takes a base's faction from the object you dock at", () => {
    expect(universe.bases.find((b) => b.id === "bb01_01_base")?.faction).toBe("bb_grp");
    expect(universe.factions.map((f) => f.id)).toEqual(["aa_grp", "bb_grp"]);
  });

  it("works out flight times between bases from the map", () => {
    // aa01 station → gate 6 000 m (20 s) → jump (15 s) → docking ring 2 400 m (8 s) → dock (20 s).
    expect(universe.travel?.bases).toEqual(["aa01_01_base", "bb01_01_base"]);
    expect(universe.travel?.seconds).toEqual([0, 63, 63, 0]);
  });

  it("exports the map: what each object is, and fields seen from above", () => {
    const aa01 = universe.map!.objects.filter((o) => o.system === "aa01");
    // The miner can't take the player, so it's neither a base nor drawn.
    expect(aa01.map((o) => [o.nickname, o.kind])).toEqual([
      ["aa01_01", "base"],
      ["aa01_to_bb01", "gate"],
    ]);
    expect(universe.map!.zones).toEqual([
      { system: "aa01", kind: "nebula", x: 3000, z: 2000, rx: 4000, rz: 2000, angle: 0, color: [40, 28, 120] },
    ]);
  });

  it("links systems through jump gates once per pair", () => {
    expect(universe.connections).toEqual([["aa01", "bb01"]]);
  });

  it("keeps only ships a base sells, with their hold", () => {
    expect(universe.ships).toEqual([{ id: "sparrow", name: "sparrow", hold: 30, class: "Fighter" }]);
  });

  it("reads commodity volume and decay", () => {
    const gems = universe.commodities.find((c) => c.id === "commodity_gems");
    expect(gems).toMatchObject({ volume: 2, decaySeconds: 25 });
    expect(universe.commodities.find((c) => c.id === "commodity_ore")?.decaySeconds).toBeUndefined();
  });

  it("marks as contraband only what lawful factions scan for", () => {
    expect(universe.commodities.find((c) => c.id === "commodity_gems")?.scannedBy).toEqual(["aa_grp"]);
    // Pirates scan for ore, to rob it.
    expect(universe.commodities.find((c) => c.id === "commodity_ore")?.scannedBy).toEqual([]);
  });

  it("turns a commodity's icon into a PNG and warns about unreadable ones", () => {
    expect(universe.commodities.find((c) => c.id === "commodity_ore")?.icon).toBe("icons/commodity_ore.png");
    expect(icons.get("icons/commodity_ore.png")?.subarray(1, 4).toString()).toBe("PNG");
    expect(universe.commodities.find((c) => c.id === "commodity_gems")?.icon).toBeUndefined();
    expect(warnings.some((w) => w.includes("No readable icon for 1 commodity"))).toBe(true);
  });

  it("falls back to internal ids when the name DLLs are missing, and says so", () => {
    expect(universe.bases[0]?.name).toBe("aa01_01_base");
    expect(warnings.some((w) => w.includes("names.dll"))).toBe(true);
  });
});
