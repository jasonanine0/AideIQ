import { BARS, barHeight, pushLevel } from "../src/ui/voice";

test("a silent or missing reading is a flat bar, never an empty one", () => {
  for (const quiet of [undefined, -160, -Infinity, NaN]) expect(barHeight(quiet)).toBe(0.05);
});

test("louder speech makes a taller bar, up to full height", () => {
  expect(barHeight(-20)).toBeGreaterThan(barHeight(-40));
  expect(barHeight(0)).toBe(1);
});

test("the wave keeps only the newest readings", () => {
  let levels: number[] = [];
  for (let i = 0; i < BARS + 5; i++) levels = pushLevel(levels, i);
  expect(levels).toHaveLength(BARS);
  expect(levels.at(-1)).toBe(BARS + 4);
});
