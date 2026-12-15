import { describe, expect, it } from "vitest";
import {
  amountKey,
  cinnamonTwists,
  contentSchema,
  diffContent,
  fraction,
  measured,
  scaleAmount,
  scaleContent,
  toFraction,
  unscaleContent,
} from "../src/index.ts";
import { editRow, idGenerator, row } from "./helpers.ts";

const seed = () => cinnamonTwists(idGenerator());

describe("scaling", () => {
  it.each([
    [0.5, 125],
    [1, 250],
    [2, 500],
  ])("scales 250 g by %s", (factor, grams) => {
    expect(scaleAmount(measured(250, "g"), factor)).toEqual(measured(grams, "g"));
  });

  it("keeps thirds exact through repeated scaling", () => {
    let amount = measured(fraction(1, 3), "cup");
    for (const factor of [2, 2, 0.5, 0.5]) amount = scaleAmount(amount, factor);
    expect(amount).toEqual(measured(fraction(1, 3), "cup"));
  });

  it("scales yield and leaves to-taste amounts alone", () => {
    const doubled = scaleContent(seed(), 2);
    expect(doubled.yield).toEqual({ num: 24, den: 1, label: "twists" });
    expect(row(doubled, "salt").amount).toEqual({ kind: "to_taste" });
    expect(doubled.equipment).toEqual(seed().equipment);
    expect(contentSchema.safeParse(doubled).success).toBe(true);
  });

  it("stores an edit made while viewing at 2x as a 1x edit", () => {
    const original = seed();
    const viewed = scaleContent(original, 2);
    const edited = editRow("butter", { amount: measured(80, "g") })(viewed);
    const changes = diffContent(original, unscaleContent(edited, 2));
    expect(changes).toHaveLength(1);
    expect(changes[0]!.toValue).toEqual(measured(40, "g"));
  });
});

describe("amount comparison", () => {
  it.each([
    [measured(1, "tsp"), measured(1, "Teaspoon")],
    [measured(1, "tbsp"), measured(3, "tsp")],
    [measured(1, "T"), measured(1, "tbsp.")],
    [measured(1, "kg"), measured(1000, "g")],
    [measured(0.5), measured(fraction(1, 2))],
    [measured(2, "clove"), measured(2, "cloves")],
  ])("treats equivalent amounts as equal", (a, b) => {
    expect(amountKey(a)).toBe(amountKey(b));
  });

  it.each([
    [measured(1, "t"), measured(1, "T")],
    [measured(100, "g"), measured(100, "ml")],
    [measured(2, "clove"), measured(2, "can")],
    [measured(1, "tsp"), { kind: "to_taste" } as const],
  ])("keeps different amounts apart", (a, b) => {
    expect(amountKey(a)).not.toBe(amountKey(b));
  });

  it("reads decimals at face value", () => {
    expect(toFraction(0.5)).toEqual({ num: 1, den: 2 });
    expect(toFraction(1.1)).toEqual({ num: 11, den: 10 });
    expect(() => toFraction(0)).toThrow(RangeError);
  });
});

describe("content validation", () => {
  const firstRow = () => seed().ingredients[0]!;
  it.each([
    ["a duplicate block id", (c: ReturnType<typeof seed>) => c.ingredients.push(c.ingredients[0]!)],
    ["equipment reusing another block's id", (c) => c.equipment!.push({ id: c.steps[0]!.id, item: "pan", note: null })],
    ["an unknown section", (c) => c.ingredients.push({ ...firstRow(), id: idGenerator()(), sectionId: c.steps[0]!.id })],
    ["embedded image data", (c) => (c.photos = [{ id: "00000000-0000-4000-8000-0000000000ff", image: "data:image/png;base64,AA", label: null, alt: "" }])],
    ["a base that doesn't match", (c) => (c.ingredients[0]!.amount = { ...measured(1, "g"), base: { dimension: "mass", value: 5 } } as never)],
  ] as [string, (c: ReturnType<typeof seed>) => unknown][])("rejects %s", (_, corrupt) => {
    const content = structuredClone(seed());
    expect(contentSchema.safeParse(content).success).toBe(true);
    corrupt(content);
    expect(contentSchema.safeParse(content).success).toBe(false);
  });
});
