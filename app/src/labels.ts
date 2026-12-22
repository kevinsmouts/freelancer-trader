/** Places a map's labels so neighbours don't print over each other. */

export interface Label {
  /** The point the label names. */
  x: number;
  y: number;
  text: string;
  cls: string;
  /** Where it goes when there's room: above the point or below it. */
  side: "above" | "below";
  /** Average width of a letter, and the height of a line, in picture units. */
  letter: number;
  line: number;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * Gives each label, in order of importance, the spot around its point that covers the least of what
 * is already there, trying its usual side first. Returns the middle of each text's baseline, kept
 * inside a square picture of `size`.
 */
export function placeLabels(labels: Label[], taken: Box[], size: number): { x: number; y: number }[] {
  const boxes = [...taken];
  return labels.map((l) => {
    const half = (l.text.length * l.letter) / 2;
    const above = { x: l.x, y: l.y - 7 };
    const below = { x: l.x, y: l.y + 5 + l.line };
    const beside = l.y + l.line / 3;
    const spots = [
      ...(l.side === "above" ? [above, below] : [below, above]),
      { x: l.x + half + 8, y: beside },
      { x: l.x - half - 8, y: beside },
      // Further out, for crowded spots.
      { x: l.x, y: above.y - l.line },
      { x: l.x, y: below.y + l.line },
    ];
    let best: { x: number; y: number; box: Box; covered: number } | undefined;
    for (const spot of spots) {
      const x = Math.min(Math.max(spot.x, half + 3), Math.max(size - half - 3, half + 3));
      const y = Math.min(Math.max(spot.y, l.line), size - 3);
      const box = { left: x - half, right: x + half, top: y - l.line * 0.8, bottom: y + l.line * 0.2 };
      const covered = boxes.reduce((sum, b) => sum + overlap(box, b), 0);
      if (!best || covered < best.covered) best = { x, y, box, covered };
      if (covered === 0) break;
    }
    boxes.push(best!.box);
    return { x: +best!.x.toFixed(1), y: +best!.y.toFixed(1) };
  });
}
