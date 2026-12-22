import { expect, it } from "vitest";
import { gameId } from "./game-id";

it("matches the numbers seen in a running game, whatever the case", () => {
  expect(gameId("li02")).toBe(2745692751);
  expect(gameId("Li02_04_Base")).toBe(2809953551);
  expect(gameId("li02_02_base")).toBe(2808347904);
});
