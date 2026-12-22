/**
 * Reads the string table (RT_STRING resources) out of a Windows DLL.
 *
 * Freelancer names things by number: `ids_name = 196766`. The high 16 bits pick a DLL
 * (0 = resources.dll, then the [Resources] DLLs of freelancer.ini in order, from 1),
 * the low 16 bits pick a string in that DLL's string table.
 */

const RT_STRING = 6;

/** String id → text for one DLL. Empty map if the file isn't a readable PE. */
export function readStringTable(dll: Buffer): Map<number, string> {
  const strings = new Map<number, string>();
  if (dll.length < 0x40 || dll.toString("latin1", 0, 2) !== "MZ") return strings;
  const pe = dll.readUInt32LE(0x3c);
  if (dll.toString("latin1", pe, pe + 4) !== "PE\0\0") return strings;

  const sectionCount = dll.readUInt16LE(pe + 6);
  const optionalSize = dll.readUInt16LE(pe + 20);
  const optional = pe + 24;
  const magic = dll.readUInt16LE(optional);
  const dataDirs = optional + (magic === 0x20b ? 112 : 96);
  const resourceRva = dll.readUInt32LE(dataDirs + 2 * 8);
  if (!resourceRva) return strings;

  const sections = Array.from({ length: sectionCount }, (_, i) => {
    const s = optional + optionalSize + i * 40;
    return {
      rva: dll.readUInt32LE(s + 12),
      size: Math.max(dll.readUInt32LE(s + 8), dll.readUInt32LE(s + 16)),
      offset: dll.readUInt32LE(s + 20),
    };
  });
  const toOffset = (rva: number) => {
    const s = sections.find((x) => rva >= x.rva && rva < x.rva + x.size);
    return s ? rva - s.rva + s.offset : undefined;
  };

  const root = toOffset(resourceRva);
  if (root === undefined) return strings;

  /** Entries of a resource directory: [id, offset from root, isDirectory]. */
  const entries = (dir: number): [number, number, boolean][] => {
    const count = dll.readUInt16LE(dir + 12) + dll.readUInt16LE(dir + 14);
    return Array.from({ length: count }, (_, i) => {
      const e = dir + 16 + i * 8;
      const target = dll.readUInt32LE(e + 4);
      return [dll.readUInt32LE(e), target & 0x7fffffff, (target & 0x80000000) !== 0];
    });
  };

  const stringType = entries(root).find(([id, , isDir]) => id === RT_STRING && isDir);
  if (!stringType) return strings;

  for (const [blockId, blockDir, isDir] of entries(root + stringType[1])) {
    if (!isDir) continue;
    // Each block holds strings (blockId - 1) * 16 .. + 15. Take the first language.
    const language = entries(root + blockDir)[0];
    if (!language || language[2]) continue;
    const dataEntry = root + language[1];
    const data = toOffset(dll.readUInt32LE(dataEntry));
    const size = dll.readUInt32LE(dataEntry + 4);
    if (data === undefined) continue;

    let at = data;
    for (let i = 0; i < 16 && at + 2 <= data + size; i++) {
      const length = dll.readUInt16LE(at);
      at += 2;
      if (length > 0) strings.set((blockId - 1) * 16 + i, dll.toString("utf16le", at, at + length * 2));
      at += length * 2;
    }
  }
  return strings;
}

/** Looks up global Freelancer string ids across the game's resource DLLs. */
export class GameStrings {
  private tables: Map<number, string>[];

  /** `dlls` in game order: resources.dll first, then the [Resources] list. Missing ones as undefined. */
  constructor(dlls: (Buffer | undefined)[]) {
    this.tables = dlls.map((d) => (d ? readStringTable(d) : new Map()));
  }

  get(id: number | undefined): string | undefined {
    if (!id) return undefined;
    const text = this.tables[id >>> 16]?.get(id & 0xffff)?.trim();
    return text || undefined;
  }

  get size(): number {
    return this.tables.reduce((n, t) => n + t.size, 0);
  }
}
