/**
 * Freelancer's "UTF" container (.3db, .cmp, .txm…): a tree of named nodes, leaves holding bytes.
 * Layout as Librelancer (MIT) reads it: after the "UTF " tag, nine int32s give the format
 * version (257) and where the node, string and data blocks are. Each node is
 * { peer, name, flags, pad, child, allocated, size }: `peer` is the next sibling and `child` the
 * first child (both offsets into the node block, 0 = none). For a leaf, `child` is the
 * data's offset into the data block.
 */

const INTERMEDIATE = 0x10;

export interface UtfNode {
  name: string;
  children: UtfNode[];
  /** A leaf's bytes. */
  data?: Buffer;
}

export function parseUtf(file: Buffer): UtfNode | undefined {
  if (file.length < 40 || file.toString("latin1", 0, 4) !== "UTF ") return undefined;
  const int = (at: number) => file.readInt32LE(at);
  if (int(4) !== 257) return undefined;
  const nodeBlock = int(8);
  const stringBlock = int(24);
  const stringSize = int(32);
  const dataBlock = int(36);

  const nameAt = (offset: number) => {
    const start = stringBlock + offset;
    const end = file.indexOf(0, start);
    return file.toString("latin1", start, end === -1 || end > stringBlock + stringSize ? stringBlock + stringSize : end);
  };

  const read = (offset: number, depth: number): UtfNode => {
    const at = nodeBlock + offset;
    const node: UtfNode = { name: nameAt(int(at + 4)), children: [] };
    const child = int(at + 16);
    if (int(at + 8) & INTERMEDIATE) {
      // Depth and visited guards keep a corrupt file from looping forever.
      const seen = new Set<number>();
      for (let next = child; next > 0 && depth < 32 && !seen.has(next); next = int(nodeBlock + next)) {
        seen.add(next);
        node.children.push(read(next, depth + 1));
      }
    } else {
      const start = dataBlock + child;
      node.data = file.subarray(start, start + int(at + 24));
    }
    return node;
  };

  return read(0, 0);
}

/** Child by name, ignoring case like the game does. */
export function child(node: UtfNode | undefined, name: string): UtfNode | undefined {
  const lower = name.toLowerCase();
  return node?.children.find((c) => c.name.toLowerCase() === lower);
}
