import { describe, expect, it } from "vitest";
import { dragTo, moveItem, positionDuring } from "../src/reorder.ts";

// A short, a tall and a short row, 10 apart.
const boxes = [
  { top: 0, bottom: 40 },
  { top: 50, bottom: 150 },
  { top: 160, bottom: 200 },
];

describe("moveItem", () => {
  it("moves in both directions without changing the original", () => {
    const items = ["a", "b", "c", "d"];
    expect(moveItem(items, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(items, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(items).toEqual(["a", "b", "c", "d"]);
  });
});

describe("dragTo", () => {
  it("swaps once the leading edge passes a neighbor's middle", () => {
    expect(dragTo(boxes, 0, 60).to).toBe(0);
    expect(dragTo(boxes, 0, 61).to).toBe(1);
    expect(dragTo(boxes, 2, -60).to).toBe(2);
    expect(dragTo(boxes, 2, -61).to).toBe(1);
  });
  it("keeps the row inside its list, and can still reach both ends", () => {
    expect(dragTo(boxes, 0, 9999)).toEqual({ to: 2, offset: 160 });
    expect(dragTo(boxes, 1, 9999)).toEqual({ to: 2, offset: 50 });
    expect(dragTo(boxes, 2, -9999)).toEqual({ to: 0, offset: -160 });
  });
  it("leaves a lone row where it is", () => {
    expect(dragTo([boxes[0]!], 0, 500)).toEqual({ to: 0, offset: 0 });
  });
});

describe("positionDuring", () => {
  it("matches where the rows end up after the drop", () => {
    const items = [0, 1, 2, 3, 4];
    for (const from of items)
      for (const to of items) {
        const after = moveItem(items, from, to);
        expect(items.map((i) => positionDuring(i, from, to))).toEqual(items.map((i) => after.indexOf(i)));
      }
  });
});
