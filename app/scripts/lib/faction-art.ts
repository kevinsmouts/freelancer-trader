import { factionKind } from "../../src/groups.ts";
import { cropRgba, decodeTga, encodePng } from "./image.ts";
import { child, parseUtf } from "./utf.ts";

/** The news pictures: the only place the game draws its flags. */
export const NEWS_ART = "DATA/INTERFACE/NEURONET/NEWSVENDOR/newsvendor.txm";

/**
 * Where each emblem sits in the news pictures, as fractions of the picture (left, top, width,
 * height), so it holds whatever size a mod redraws them at. The game has no logo per faction:
 * only the four nations' flags and the Blood Dragons' emblem exist.
 */
const EMBLEMS: { id: string; texture: string; box: [number, number, number, number] }[] = [
  { id: "li", texture: "news_flag_li", box: [0.08, 0.165, 0.86, 0.7] },
  { id: "br", texture: "news_flags", box: [0.727, 0.135, 0.263, 0.515] },
  { id: "ku", texture: "news_flags", box: [0.13, 0.615, 0.74, 0.225] },
  { id: "rh", texture: "news_flags", box: [0.318, 0.325, 0.44, 0.25] },
  { id: "fc_bd_grp", texture: "news_blood_dragon", box: [0.06, 0.145, 0.88, 0.7] },
];

/** PNGs of the emblems found in the news art file, by nation prefix (li, br, ku, rh) or faction id. */
export function readEmblems(newsArt: Buffer): Map<string, Buffer> {
  const library = child(parseUtf(newsArt), "Texture library");
  const out = new Map<string, Buffer>();
  for (const { id, texture, box } of EMBLEMS) {
    const data = child(child(library, texture), "MIP0")?.data;
    const image = data && decodeTga(data);
    if (!image) continue;
    const [x, y, w, h] = box;
    const { width, height } = image;
    out.set(id, encodePng(cropRgba(image, Math.round(x * width), Math.round(y * height), Math.round(w * width), Math.round(h * height))));
  }
  return out;
}

/** The emblem a faction flies: its own, or its nation's if it's an arm of the state (li_n_grp, not the mining company br_m_grp). */
export const emblemFor = (faction: string, emblems: Map<string, Buffer>) =>
  [faction, ...(factionKind(faction) === "official" ? [faction.split("_")[0]!] : [])].find((id) => emblems.has(id));
