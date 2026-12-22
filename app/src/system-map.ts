import { placeLabels, type Label } from "./labels";
import type { PathStep } from "./travel";
import type { Base, MapObject, MapZone, Universe } from "./types";

/**
 * A system drawn from the game map, seen from above like the in-game nav map (north up, 8×8 grid),
 * with the legs of a trip traced on it.
 */

const SIZE = 360;

export interface Leg {
  /** The part of the path inside this system, in order. */
  steps: PathStep[];
  /** "empty" flies to the buy base, "loaded" carries the cargo to the sell base. */
  load: "empty" | "loaded";
}

export interface Pin {
  object: MapObject;
  label: string;
  role: "you" | "buy" | "sell" | "found";
}

export interface SystemMapData {
  objects: MapObject[];
  zones: MapZone[];
}

/** The map grouped by system, built once. */
export function indexMap(universe: Universe): Map<string, SystemMapData> {
  const bySystem = new Map<string, SystemMapData>();
  const entry = (id: string) => bySystem.get(id) ?? bySystem.set(id, { objects: [], zones: [] }).get(id)!;
  for (const o of universe.map?.objects ?? []) entry(o.system).objects.push(o);
  for (const z of universe.map?.zones ?? []) entry(z.system).zones.push(z);
  return bySystem;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Fits a system into a square of `size`: the scale, and the map's x and z in picture units. */
function frame({ objects, zones }: SystemMapData, size: number) {
  // A square around everything drawn, with a margin.
  const xs: number[] = [];
  const zs: number[] = [];
  for (const o of objects) xs.push(o.pos[0]), zs.push(o.pos[2]);
  for (const z of zones) {
    const r = Math.max(z.rx, z.rz) * 0.7; // most of a field, not its far rim
    xs.push(z.x - r, z.x + r), zs.push(z.z - r, z.z + r);
  }
  if (xs.length === 0) return undefined;
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const extent = Math.max(maxX - minX, maxZ - minZ, 20_000) * 1.12;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const k = size / extent;
  const px = (x: number) => +((x - cx) * k + size / 2).toFixed(1);
  const pz = (z: number) => +((z - cz) * k + size / 2).toFixed(1);
  return { k, px, pz };
}

/** A system at a glance, for lists: its fields, lanes, sun, planets and bases, without any text. */
export function systemThumbSvg(data: SystemMapData, bases: Map<string, Base>): string {
  const size = 64;
  const view = frame(data, size);
  if (!view) return "";
  const { k, px, pz } = view;
  const at = (o: MapObject) => `${px(o.pos[0])} ${pz(o.pos[2])}`;
  const dot = (o: MapObject, cls: string, r: number) => `<circle class="${cls}" cx="${px(o.pos[0])}" cy="${pz(o.pos[2])}" r="${r}"/>`;
  const byNick = new Map(data.objects.map((o) => [o.nickname, o]));
  const zones = data.zones.map(
    (z) => `<ellipse class="zone ${z.kind}" cx="${px(z.x)}" cy="${pz(z.z)}" rx="${(z.rx * k).toFixed(1)}" ry="${(z.rz * k).toFixed(1)}"
      transform="rotate(${z.angle} ${px(z.x)} ${pz(z.z)})" ${z.kind === "nebula" && z.color ? `style="--fog:rgb(${z.color.join(",")})"` : ""}/>`,
  );
  const lanes = data.objects
    .filter((o) => o.kind === "ring" && o.nextRing && byNick.has(o.nextRing))
    .map((o) => `M${at(o)}L${at(byNick.get(o.nextRing!)!)}`);
  const dots = data.objects.map((o) => {
    if (o.kind === "sun") return dot(o, "sun", 3);
    if (o.kind !== "base" || !o.docksAt) return "";
    const base = bases.get(o.docksAt);
    return base ? dot(o, `base-dot ${base.kind ?? "station"}`, 2) : "";
  });
  return `<svg class="system-map thumb" viewBox="0 0 ${size} ${size}" aria-hidden="true">${zones.join("")}<path class="lane" d="${lanes.join("")}"/>${dots.join("")}</svg>`;
}

export function systemMapSvg(
  data: SystemMapData,
  options: { legs: Leg[]; pins: Pin[]; bases: Map<string, Base>; systemName: (id: string) => string; /** Picture units across: more of them leaves more room between the labels. */ size?: number },
): string {
  const { objects, zones } = data;
  const size = options.size ?? SIZE;

  const view = frame(data, size);
  if (!view) return "";
  const { k, px, pz } = view;
  const at = (o: MapObject) => `${px(o.pos[0])},${pz(o.pos[2])}`;

  const parts: string[] = [];

  // Nav-map grid, A–H across, 1–8 down.
  const grid: string[] = [];
  for (let i = 1; i < 8; i++) {
    const g = ((size * i) / 8).toFixed(1);
    grid.push(`M${g} 0V${size}M0 ${g}H${size}`);
  }
  parts.push(`<path class="grid" d="${grid.join("")}"/>`);
  parts.push(
    [..."ABCDEFGH"].map((l, i) => `<text class="grid-label" x="${(size * (i + 0.5)) / 8}" y="11">${l}</text>`).join("") +
      [1, 2, 3, 4, 5, 6, 7, 8].map((n, i) => `<text class="grid-label" x="6" y="${(size * (i + 0.5)) / 8 + 3}">${n}</text>`).join(""),
  );

  // Fields first, then lanes, bodies, gates and bases on top.
  for (const z of zones) {
    const fill = z.kind === "nebula" && z.color ? `rgb(${z.color.join(",")})` : "";
    parts.push(
      `<ellipse class="zone ${z.kind}" cx="${px(z.x)}" cy="${pz(z.z)}" rx="${(z.rx * k).toFixed(1)}" ry="${(z.rz * k).toFixed(1)}"
        transform="rotate(${z.angle} ${px(z.x)} ${pz(z.z)})" ${fill ? `style="--fog:${fill}"` : ""}><title>${esc(z.name ?? (z.kind === "nebula" ? "Nebula" : "Asteroid field"))}</title></ellipse>`,
    );
  }

  const byNick = new Map(objects.map((o) => [o.nickname, o]));
  const lanes = objects
    .filter((o) => o.kind === "ring" && o.nextRing && byNick.has(o.nextRing))
    .map((o) => `M${at(o)}L${at(byNick.get(o.nextRing!)!)}`)
    .join("");
  parts.push(`<path class="lane" d="${lanes}"/>`);

  for (const o of objects) {
    const r = Math.max(o.kind === "sun" ? 7 : 4, (o.radius ?? 0) * k);
    if (o.kind === "sun") parts.push(`<circle class="sun" cx="${px(o.pos[0])}" cy="${pz(o.pos[2])}" r="${r.toFixed(1)}"><title>${esc(o.name ?? "Sun")}</title></circle>`);
    if (o.kind === "planet") {
      parts.push(`<circle class="planet" cx="${px(o.pos[0])}" cy="${pz(o.pos[2])}" r="${r.toFixed(1)}"><title>${esc(o.name ?? "Planet")}</title></circle>`);
    }
  }

  const small = { letter: 4.6, line: 10 };
  const exits: Label[] = [];
  const places: Label[] = [];
  for (const o of objects) {
    if (o.kind !== "gate" && o.kind !== "hole") continue;
    const to = o.goto ? options.systemName(o.goto.system) : "";
    const x = px(o.pos[0]);
    const y = pz(o.pos[2]);
    parts.push(
      o.kind === "gate"
        ? `<path class="gate" d="M${x - 4} ${y}l4 -4l4 4l-4 4z"><title>Jump gate to ${esc(to)}</title></path>`
        : `<circle class="hole" cx="${x}" cy="${y}" r="3.5"><title>Jump hole to ${esc(to)}</title></circle>`,
    );
    if (to && to !== options.systemName(o.system)) exits.push({ x, y, text: to, cls: `${o.kind}-label`, side: "below", ...small });
  }

  const pinned = new Set(options.pins.map((p) => p.object.nickname));
  for (const o of objects) {
    if (o.kind !== "base" || !o.docksAt) continue;
    const base = options.bases.get(o.docksAt);
    if (!base) continue; // docking points of bases nobody trades at
    const x = px(o.pos[0]);
    const y = pz(o.pos[2]);
    parts.push(`<circle class="base-dot ${base.kind ?? "station"}" cx="${x}" cy="${y}" r="3"><title>${esc(base.name)}</title></circle>`);
    if (!pinned.has(o.nickname)) places.push({ x, y, text: base.name, cls: "base-label", side: "above", ...small });
  }

  // The trip: a dark casing under each leg, then the leg, lanes solid and cruising dashed.
  for (const leg of options.legs) {
    for (let i = 1; i < leg.steps.length; i++) {
      const a = leg.steps[i - 1]!.object;
      const b = leg.steps[i]!.object;
      const via = leg.steps[i]!.via ?? "cruise";
      const d = `M${at(a)}L${at(b)}`;
      parts.push(`<path class="trip-casing" d="${d}"/><path class="trip leg-${leg.load} ${via}" d="${d}"/>`);
    }
  }

  // Pins claim their spot first, then bases, then the ways out.
  const pinLabels: Label[] = options.pins.map((p) => ({
    x: px(p.object.pos[0]), y: pz(p.object.pos[2]) - 3, text: p.label, cls: "pin-label", side: "above", letter: 6.2, line: 13,
  }));
  const rings = options.pins.map((p) => {
    const [x, y] = [px(p.object.pos[0]), pz(p.object.pos[2])];
    return { left: x - 8, right: x + 8, top: y - 8, bottom: y + 8 };
  });
  const labels = [...pinLabels, ...places, ...exits];
  const spots = placeLabels(labels, rings, size);
  const text = (l: Label, i: number) => `<text class="${l.cls}" x="${spots[i]!.x}" y="${spots[i]!.y}">${esc(l.text)}</text>`;
  const texts = labels.map(text);
  parts.push(...texts.slice(pinLabels.length));
  options.pins.forEach((p, i) => {
    parts.push(`<g class="pin ${p.role}"><circle cx="${px(p.object.pos[0])}" cy="${pz(p.object.pos[2])}" r="6"/>${texts[i]}</g>`);
  });

  return `<svg class="system-map" viewBox="0 0 ${size} ${size}" role="img">${parts.join("")}</svg>`;
}

/** Splits a path into its runs inside each system, in order (a system can come up twice). */
export function bySystemRuns(steps: PathStep[]): { system: string; steps: PathStep[] }[] {
  const runs: { system: string; steps: PathStep[] }[] = [];
  for (const step of steps) {
    const last = runs.at(-1);
    if (last && last.system === step.object.system) last.steps.push(step);
    else runs.push({ system: step.object.system, steps: [step] });
  }
  return runs;
}
