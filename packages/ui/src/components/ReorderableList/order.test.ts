import { dropTop, shiftOf, targetOf } from "./order";

// Rows of different heights: 0–40, 40–140, 140–180, 180–240.
const heights = [40, 100, 40, 60];
const rowAt = (index: number) =>
  heights[index] === undefined
    ? undefined
    : {
        y: heights.slice(0, index).reduce((sum, height) => sum + height, 0),
        height: heights[index],
      };

const target = (from: number, top: number, to = from) =>
  targetOf({ top, from, to, height: heights[from], count: 4, rowAt });

describe("targetOf", () => {
  it("stays while no middle is covered", () => {
    expect(target(1, 40)).toBe(1);
    expect(target(1, 55)).toBe(1);
    expect(target(1, 25)).toBe(1);
  });

  it("moves down past each row whose middle the bottom has covered", () => {
    expect(target(0, 51)).toBe(1);
    expect(target(0, 121)).toBe(2);
    expect(target(0, 1000)).toBe(3);
  });

  it("moves up past each row whose middle the top has covered", () => {
    expect(target(3, 159)).toBe(2);
    expect(target(3, 89)).toBe(1);
    expect(target(3, -500)).toBe(0);
  });

  it("gives the same answer whatever the last one was", () => {
    for (let from = 0; from < 4; from += 1) {
      for (let top = -60; top <= 300; top += 7) {
        const answers = [0, 1, 2, 3].map((to) => target(from, top, to));
        expect(new Set(answers).size).toBe(1);
      }
    }
  });
});

describe("shiftOf and dropTop", () => {
  it.each([
    [0, 2],
    [3, 1],
    [2, 2],
  ])("puts row %i at %i without a gap or an overlap", (from, to) => {
    const move = { from, to, height: heights[from] };
    const rows = heights
      .map((height, index) => ({
        top:
          index === from
            ? dropTop(move, rowAt)
            : rowAt(index)!.y + shiftOf(move, index),
        height,
      }))
      .sort((a, b) => a.top - b.top);

    let bottom = 0;
    for (const row of rows) {
      expect(row.top).toBe(bottom);
      bottom += row.height;
    }
    expect(rows[to].height).toBe(heights[from]);
  });
});
