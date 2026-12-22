/**
 * Builds small UTF files for tests, in the layout lib/utf.ts reads.
 * Run directly to regenerate the fixture icon:
 *   node scripts/fixtures/build-utf.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

export interface BuildNode {
  name: string;
  children?: BuildNode[];
  data?: Buffer;
}

export function buildUtf(root: BuildNode): Buffer {
  const ENTRY = 44;
  const flat: BuildNode[] = [];
  const walk = (n: BuildNode) => {
    flat.push(n);
    n.children?.forEach(walk);
  };
  walk(root);
  const index = new Map(flat.map((n, i) => [n, i]));

  const names: Buffer[] = [];
  const nameOffset = new Map<BuildNode, number>();
  let stringSize = 0;
  for (const n of flat) {
    nameOffset.set(n, stringSize);
    const b = Buffer.from(n.name + "\0", "latin1");
    names.push(b);
    stringSize += b.length;
  }

  const datas: Buffer[] = [];
  const dataOffset = new Map<BuildNode, number>();
  let dataSize = 0;
  for (const n of flat) {
    if (!n.data) continue;
    dataOffset.set(n, dataSize);
    datas.push(n.data);
    dataSize += n.data.length;
  }

  const nodes = Buffer.alloc(flat.length * ENTRY);
  const siblingAfter = new Map<BuildNode, BuildNode>();
  for (const n of flat) n.children?.forEach((c, i) => n.children![i + 1] && siblingAfter.set(c, n.children![i + 1]!));
  flat.forEach((n, i) => {
    const at = i * ENTRY;
    const peer = siblingAfter.get(n);
    nodes.writeInt32LE(peer ? index.get(peer)! * ENTRY : 0, at);
    nodes.writeInt32LE(nameOffset.get(n)!, at + 4);
    nodes.writeInt32LE(n.data ? 0x80 : 0x10, at + 8);
    const first = n.children?.[0];
    nodes.writeInt32LE(n.data ? dataOffset.get(n)! : first ? index.get(first)! * ENTRY : 0, at + 16);
    nodes.writeInt32LE(n.data?.length ?? 0, at + 20);
    nodes.writeInt32LE(n.data?.length ?? 0, at + 24);
    nodes.writeInt32LE(n.data?.length ?? 0, at + 28);
  });

  const HEADER = 56;
  const header = Buffer.alloc(HEADER);
  header.write("UTF ", 0, "latin1");
  const nodeAt = HEADER;
  const stringAt = nodeAt + nodes.length;
  const dataAt = stringAt + stringSize;
  [257, nodeAt, nodes.length, 0, ENTRY, stringAt, stringSize, stringSize, dataAt].forEach((v, i) =>
    header.writeInt32LE(v, 4 + i * 4),
  );
  return Buffer.concat([header, nodes, ...names, ...datas]);
}

/** A 2×2 uncompressed 24-bit TGA, bottom-up: red, green on the bottom row; blue, white on top. */
export function tinyTga(): Buffer {
  const header = Buffer.alloc(18);
  header[2] = 2;
  header.writeUInt16LE(2, 12);
  header.writeUInt16LE(2, 14);
  header[16] = 24;
  // BGR order.
  const pixels = Buffer.from([0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255]);
  return Buffer.concat([header, pixels]);
}

export function tinyIcon(): Buffer {
  return buildUtf({
    name: "\\",
    children: [
      { name: "VMeshLibrary", children: [] },
      { name: "Texture library", children: [{ name: "ore.tga", children: [{ name: "MIP0", data: tinyTga() }] }] },
    ],
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = join(import.meta.dirname, "mini-install/DATA/EQUIPMENT/MODELS/ore_icon.3db");
  writeFileSync(out, tinyIcon());
  console.log(`Wrote ${out}`);
}
