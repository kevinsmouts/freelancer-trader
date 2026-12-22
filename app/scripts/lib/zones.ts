import { get, type IniSection } from "./ini.ts";

/**
 * The ellipse a zone covers seen from above (x east, z south), or undefined for shapes not drawn.
 *
 * A zone is a sphere, ellipsoid, box or cylinder, turned by `rotate` (degrees about x, y, z).
 * Seen from straight above, an ellipsoid's shadow is an ellipse: with A = R·diag(r²)·Rᵀ, the
 * shadow's matrix is A's x/z block, whose eigenvalues give the squared half-axes. Boxes and
 * cylinders are drawn as the ellipsoid that fits in them, close enough for a map backdrop.
 */
export function zoneShadow(zone: IniSection): { x: number; z: number; rx: number; rz: number; angle: number } | undefined {
  const numbers = (key: string) => zone.entries.find((e) => e.key === key)?.values.map(Number) ?? [];
  const pos = numbers("pos");
  const size = numbers("size");
  if (pos.length < 3 || size.length === 0 || [...pos, ...size].some((n) => !Number.isFinite(n))) return undefined;

  const shape = get(zone, "shape")?.toLowerCase();
  const radii =
    shape === "sphere"
      ? [size[0]!, size[0]!, size[0]!]
      : shape === "ellipsoid"
        ? [size[0]!, size[1] ?? size[0]!, size[2] ?? size[0]!]
        : shape === "box"
          ? [size[0]! / 2, (size[1] ?? size[0]!) / 2, (size[2] ?? size[0]!) / 2]
          : shape === "cylinder"
            ? [size[0]!, (size[1] ?? size[0]!) / 2, size[0]!]
            : undefined;
  if (!radii) return undefined;

  const [ax, ay, az] = [0, 1, 2].map((i) => ((numbers("rotate")[i] ?? 0) * Math.PI) / 180);
  const R = multiply(multiply(rotX(ax!), rotY(ay!)), rotZ(az!));
  // A = R · diag(r²) · Rᵀ, keeping only the x/z block.
  const block = (i: number, j: number) => [0, 1, 2].reduce((sum, k) => sum + R[i]![k]! * R[j]![k]! * radii[k]! ** 2, 0);
  const a = block(0, 0);
  const b = block(0, 2);
  const c = block(2, 2);
  const mid = (a + c) / 2;
  const spread = Math.hypot((a - c) / 2, b);
  return {
    x: Math.round(pos[0]!),
    z: Math.round(pos[2]!),
    rx: Math.round(Math.sqrt(mid + spread)),
    rz: Math.round(Math.sqrt(Math.max(0, mid - spread))),
    angle: Math.round(((0.5 * Math.atan2(2 * b, a - c) * 180) / Math.PI) * 10) / 10,
  };
}

type M3 = number[][];
const rotX = (t: number): M3 => [[1, 0, 0], [0, Math.cos(t), -Math.sin(t)], [0, Math.sin(t), Math.cos(t)]];
const rotY = (t: number): M3 => [[Math.cos(t), 0, Math.sin(t)], [0, 1, 0], [-Math.sin(t), 0, Math.cos(t)]];
const rotZ = (t: number): M3 => [[Math.cos(t), -Math.sin(t), 0], [Math.sin(t), Math.cos(t), 0], [0, 0, 1]];
const multiply = (p: M3, q: M3): M3 => p.map((row) => [0, 1, 2].map((j) => row.reduce((s, v, k) => s + v * q[k]![j]!, 0)));
