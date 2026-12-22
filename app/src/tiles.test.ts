import { describe, expect, it } from "vitest";
import { bestTiles } from "./tiles";

const options = { gap: 10, caption: 36, min: 220 };
const columns = (count: number, width = 1700, height = 950) => bestTiles(count, width, height, options).columns;

describe("bestTiles", () => {
  it("gives a lone map all the height", () => {
    expect(bestTiles(1, 1700, 950, options)).toEqual({ columns: 1, size: 914 });
  });

  it("puts two or three side by side on a wide screen, then starts a second line", () => {
    expect([2, 3, 5, 6, 8].map((n) => columns(n))).toEqual([2, 3, 3, 3, 4]);
    // Four: two lines of two (434 px each) beat one line (417 px), until the window gets wider.
    expect([columns(4), columns(4, 2400)]).toEqual([2, 4]);
  });

  it("stacks them on a tall screen", () => {
    expect(columns(2, 800, 1600)).toBe(1);
  });

  it("fits every tile in the space", () => {
    for (let n = 1; n <= 12; n++) {
      const { columns: c, size } = bestTiles(n, 1700, 950, options);
      const rows = Math.ceil(n / c);
      expect(c * size + (c - 1) * 10).toBeLessThanOrEqual(1700);
      expect(rows * (size + 36) + (rows - 1) * 10).toBeLessThanOrEqual(950);
    }
  });

  it("scrolls rather than shrink the maps past reading", () => {
    expect(bestTiles(9, 350, 700, options)).toEqual({ columns: 1, size: 350 });
  });
});
