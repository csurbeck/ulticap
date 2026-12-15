import { describe, expect, it } from "vitest";
import { fitWithin, isUpload } from "../src/photos.ts";

describe("fitWithin", () => {
  it("shrinks the longest side to the limit and keeps the proportions", () => {
    expect(fitWithin(4032, 3024, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3024, 4032, 2000)).toEqual({ width: 1500, height: 2000 });
  });
  it("never enlarges", () => {
    expect(fitWithin(640, 480, 2000)).toEqual({ width: 640, height: 480 });
  });
  it("keeps at least a pixel of a very thin image", () => {
    expect(fitWithin(10000, 1, 2000)).toEqual({ width: 2000, height: 1 });
  });
});

describe("isUpload", () => {
  it("tells photos kept in the browser from web addresses", () => {
    expect(isUpload("upload:8d0f")).toBe(true);
    expect(isUpload("https://example.com/upload:1.jpg")).toBe(false);
  });
});
