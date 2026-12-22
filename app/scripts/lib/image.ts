import { crc32, deflateSync } from "node:zlib";

/** An image as straight RGBA bytes, top row first. */
export interface Rgba {
  width: number;
  height: number;
  pixels: Buffer;
}

/**
 * Decodes the TGA images inside Freelancer's texture libraries: true-colour (16, 24 or 32 bit)
 * and colour-mapped, plain or run-length encoded. Returns undefined for anything else.
 */
export function decodeTga(tga: Buffer): Rgba | undefined {
  if (tga.length < 18) return undefined;
  const idLength = tga[0]!;
  const hasMap = tga[1] === 1;
  const type = tga[2]!;
  const mapFirst = tga.readUInt16LE(3);
  const mapLength = tga.readUInt16LE(5);
  const mapDepth = tga[7]!;
  const width = tga.readUInt16LE(12);
  const height = tga.readUInt16LE(14);
  const depth = tga[16]!;
  const descriptor = tga[17]!;
  const rle = type >= 9;
  const base = rle ? type - 8 : type;
  if ((base !== 1 && base !== 2) || !width || !height) return undefined;

  /** Reads one pixel value of the given bit depth as RGBA. */
  const colour = (at: number, bits: number): [number, number, number, number] => {
    if (bits === 32) return [tga[at + 2]!, tga[at + 1]!, tga[at]!, tga[at + 3]!];
    if (bits === 24) return [tga[at + 2]!, tga[at + 1]!, tga[at]!, 255];
    if (bits === 16 || bits === 15) {
      const v = tga.readUInt16LE(at);
      const five = (x: number) => Math.round((x * 255) / 31);
      return [five((v >> 10) & 31), five((v >> 5) & 31), five(v & 31), bits === 16 && !(v & 0x8000) ? 0 : 255];
    }
    return [0, 0, 0, 0];
  };

  let at = 18 + idLength;
  const palette: [number, number, number, number][] = [];
  if (hasMap) {
    const step = Math.ceil(mapDepth / 8);
    for (let i = 0; i < mapLength; i++, at += step) palette[mapFirst + i] = colour(at, mapDepth);
  }
  const step = Math.ceil(depth / 8);
  const pixel = (): [number, number, number, number] => {
    const p = base === 1 ? palette[tga[at]!] ?? [0, 0, 0, 0] : colour(at, depth);
    at += step;
    return p;
  };

  const count = width * height;
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count && at < tga.length; ) {
    let run = 1;
    let repeat = false;
    if (rle) {
      const header = tga[at++]!;
      run = (header & 0x7f) + 1;
      repeat = (header & 0x80) !== 0;
    }
    const first = pixel();
    for (let k = 0; k < run && i < count; k++, i++) {
      const p = repeat || k === 0 ? first : pixel();
      out.set(p, i * 4);
    }
  }

  // TGA stores rows bottom-up unless bit 5 of the descriptor says otherwise.
  if (!(descriptor & 0x20)) {
    const row = width * 4;
    const flipped = Buffer.alloc(out.length);
    for (let y = 0; y < height; y++) out.copy(flipped, (height - 1 - y) * row, y * row, (y + 1) * row);
    return { width, height, pixels: flipped };
  }
  return { width, height, pixels: out };
}

/** The part of an image inside a box, clipped to its edges and made opaque. */
export function cropRgba(image: Rgba, x: number, y: number, width: number, height: number): Rgba {
  const w = Math.max(1, Math.min(width, image.width - x));
  const h = Math.max(1, Math.min(height, image.height - y));
  const pixels = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) {
    const from = ((y + row) * image.width + x) * 4;
    image.pixels.copy(pixels, row * w * 4, from, from + w * 4);
  }
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  return { width: w, height: h, pixels };
}

/** Encodes RGBA as a PNG file. */
export function encodePng({ width, height, pixels }: Rgba): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "latin1");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits per channel, RGBA, no interlace
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
