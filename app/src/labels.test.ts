import { describe, expect, it } from "vitest";
import { placeLabels, type Label } from "./labels";

const label = (x: number, y: number, text = "Some Base"): Label => ({ x, y, text, cls: "", side: "above", letter: 5, line: 10 });

describe("placeLabels", () => {
  it("keeps a lone label on its usual side", () => {
    expect(placeLabels([label(100, 100)], [], 200)).toEqual([{ x: 100, y: 93 }]);
  });

  it("moves the second of two neighbours out of the first one's way", () => {
    const [a, b] = placeLabels([label(100, 100), label(102, 102)], [], 200);
    expect(a).toEqual({ x: 100, y: 93 });
    expect(b!.y).toBeGreaterThan(a!.y + 10);
  });

  it("keeps labels inside the picture", () => {
    const [spot] = placeLabels([label(1, 1, "A Rather Long Name")], [], 200);
    expect(spot!.x).toBeGreaterThanOrEqual(45);
    expect(spot!.y).toBeGreaterThanOrEqual(10);
  });
});
