import { describe, expect, it } from "vitest";
import { parseIni } from "./ini.ts";
import { zoneShadow } from "./zones.ts";

const zone = (body: string) => parseIni(`[zone]\nnickname = z\npos = 1000, 50, -2000\n${body}`)[0]!;

describe("zoneShadow", () => {
  it("draws a sphere as a circle of its radius", () => {
    expect(zoneShadow(zone("shape = SPHERE\nsize = 5000"))).toEqual({ x: 1000, z: -2000, rx: 5000, rz: 5000, angle: 0 });
  });

  it("keeps an unturned ellipsoid's x and z half-axes", () => {
    expect(zoneShadow(zone("shape = ELLIPSOID\nsize = 30000, 8000, 12000"))).toMatchObject({ rx: 30000, rz: 12000, angle: 0 });
  });

  it("turns an ellipsoid spun about the vertical axis", () => {
    const shadow = zoneShadow(zone("shape = ELLIPSOID\nsize = 30000, 8000, 12000\nrotate = 0, 90, 0"))!;
    // A quarter turn about y swaps which way the long axis points: same half-axes, at ±90°.
    expect(shadow.rx).toBe(30000);
    expect(shadow.rz).toBe(12000);
    expect(Math.abs(shadow.angle)).toBe(90);
  });

  it("stands a tipped-over ellipsoid on the map by its other axes", () => {
    // Tipped 90° about x, the vertical half-axis (8 000) now lies along z.
    expect(zoneShadow(zone("shape = ELLIPSOID\nsize = 30000, 8000, 12000\nrotate = 90, 0, 0"))).toMatchObject({ rx: 30000, rz: 8000 });
  });

  it("halves a box's sides, and skips shapes it doesn't draw", () => {
    expect(zoneShadow(zone("shape = BOX\nsize = 4000, 1000, 2000"))).toMatchObject({ rx: 2000, rz: 1000 });
    expect(zoneShadow(zone("shape = RING\nsize = 4000, 1000, 2000"))).toBeUndefined();
  });
});
