import { describe, expect, it } from "vitest";
import { buildUtf, tinyTga } from "../fixtures/build-utf.ts";
import { emblemFor, readEmblems } from "./faction-art.ts";
import { cropRgba, decodeTga } from "./image.ts";

const newsArt = buildUtf({
  name: "\\",
  children: [{ name: "Texture library", children: [{ name: "news_flag_li", children: [{ name: "MIP0", data: tinyTga() }] }] }],
});

describe("faction emblems", () => {
  it("cuts out the emblems whose picture is there, as PNGs", () => {
    const emblems = readEmblems(newsArt);
    expect([...emblems.keys()]).toEqual(["li"]);
    expect(emblems.get("li")!.subarray(1, 4).toString()).toBe("PNG");
    expect(readEmblems(Buffer.from("not a UTF file at all, just some text")).size).toBe(0);
  });

  it("prefers a faction's own emblem, then its nation's flag, else none", () => {
    const emblems = new Map(["li", "fc_bd_grp"].map((id) => [id, Buffer.alloc(0)]));
    expect(emblemFor("fc_bd_grp", emblems)).toBe("fc_bd_grp");
    expect(emblemFor("li_n_grp", emblems)).toBe("li");
    expect(emblemFor("fc_x_grp", emblems)).toBeUndefined();
    expect(emblemFor("li_m_grp", emblems)).toBeUndefined();
  });

  it("crops the box asked for, clipped to the picture", () => {
    // tinyTga: blue, white on the top row; red, green on the bottom one.
    const image = decodeTga(tinyTga())!;
    expect([...cropRgba(image, 1, 0, 1, 1).pixels]).toEqual([255, 255, 255, 255]);
    expect(cropRgba(image, 1, 1, 5, 5)).toMatchObject({ width: 1, height: 1 });
  });
});
