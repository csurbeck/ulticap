import { describe, expect, it } from "vitest";
import {
  cinnamonTwists,
  describeTime,
  describeYield,
  duration,
  formatAmount,
  formatEquipmentLine,
  formatIngredientLine,
  fraction,
  measured,
  parseEquipmentLine,
  parseIngredientLine,
  parseQuantityRange,
  parseTime,
  parseYield,
  scaleAmount,
  scaleContent,
} from "../src/index.ts";
import { idGenerator } from "./helpers.ts";

describe("quantity ranges", () => {
  it.each([
    ["2-3", { num: 2, den: 1, max: { num: 3, den: 1 } }],
    ["2 – 3", { num: 2, den: 1, max: { num: 3, den: 1 } }],
    ["1 to 2", { num: 1, den: 1, max: { num: 2, den: 1 } }],
    ["1/2-1", { num: 1, den: 2, max: { num: 1, den: 1 } }],
    ["2-2", { num: 2, den: 1 }],
  ])("reads %j", (text, quantity) => {
    expect(parseQuantityRange(text)).toEqual(quantity);
  });
  it.each(["3-2", "2-", "1-2-3", "a-b"])("rejects %j", (text) => {
    expect(parseQuantityRange(text)).toBeNull();
  });
  it("scales both ends and writes them with an en dash", () => {
    expect(formatAmount(measured(2, "cloves", 3))).toBe("2–3 cloves");
    expect(formatAmount(scaleAmount(measured(1, "cup", 2), 0.5))).toBe("1/2–1 cup");
    expect(formatAmount(measured(100, "g", 150))).toBe("100–150 g");
  });
  it("is told apart from its starting amount, but treats 1 tbsp–2 tbsp and 3–6 tsp alike", async () => {
    const { amountKey } = await import("../src/index.ts");
    expect(amountKey(measured(2, "cloves", 3))).not.toBe(amountKey(measured(2, "cloves")));
    expect(amountKey(measured(1, "tbsp", 2))).toBe(amountKey(measured(3, "tsp", 6)));
  });
  it("scales a yield range", () => {
    const content = { ...cinnamonTwists(idGenerator()), yield: { num: 4, den: 1, max: { num: 6, den: 1 }, label: "servings" } };
    expect(describeYield(scaleContent(content, 2).yield!)).toBe("Serves 8–12");
  });
});

describe("ingredient lines", () => {
  it.each([
    ["1 1/2 cups flour, sifted", measured(fraction(3, 2), "cups"), "flour", "sifted"],
    ["250g plain yogurt", measured(250, "g"), "plain yogurt", null],
    ["2-3 cloves garlic, crushed", measured(2, "cloves", 3), "garlic", "crushed"],
    ["1 to 2 tbsp. olive oil", measured(1, "tbsp", 2), "olive oil", null],
    ["2 cups of milk", measured(2, "cups"), "milk", null],
    ["2 fl oz cream", measured(2, "fl oz"), "cream", null],
    ["½ tsp salt", measured(fraction(1, 2), "tsp"), "salt", null],
    ["3 large eggs", measured(3), "large eggs", null],
    ["salt, to taste", { kind: "to_taste" }, "salt", null],
    ["black pepper, to taste, freshly ground", { kind: "to_taste" }, "black pepper", "freshly ground"],
    ["a handful of basil", { kind: "none" }, "a handful of basil", null],
    ["1 can 7-up", measured(1, "can"), "7-up", null],
    ["2 cups", { kind: "none" }, "2 cups", null],
  ])("reads %j", (text, amount, item, note) => {
    expect(parseIngredientLine(text)).toEqual({ amount, item, note });
  });

  it("ignores blank lines", () => {
    expect(parseIngredientLine("  ")).toBeNull();
  });

  it("reads back every line of the sample recipe exactly as it writes it", () => {
    for (const row of cinnamonTwists(idGenerator()).ingredients) {
      const line = formatIngredientLine(row);
      expect(parseIngredientLine(line), line).toEqual({ amount: row.amount, item: row.item, note: row.note });
    }
  });

  it("tidies what it reads", () => {
    expect(formatIngredientLine(parseIngredientLine("2-3  cloves   garlic")!)).toBe("2–3 cloves garlic");
  });

  it("splits equipment at the first comma", () => {
    expect(parseEquipmentLine("baking tray, lined, greased")).toEqual({ item: "baking tray", note: "lined, greased" });
    expect(formatEquipmentLine({ item: "rolling pin", note: null })).toBe("rolling pin");
  });
});

describe("yield", () => {
  it.each([
    ["Serves 4", { num: 4, den: 1, label: "servings" }],
    ["serves 4-6", { num: 4, den: 1, max: { num: 6, den: 1 }, label: "servings" }],
    ["Feeds 6 people", { num: 6, den: 1, label: "servings" }],
    ["Makes 12 twists", { num: 12, den: 1, label: "twists" }],
    ["24 cookies", { num: 24, den: 1, label: "cookies" }],
    ["Makes 1 1/2 loaves", { num: 3, den: 2, label: "loaves" }],
    ["Makes 2-3 dozen", { num: 2, den: 1, max: { num: 3, den: 1 }, label: "dozen" }],
  ])("reads %j", (text, value) => {
    expect(parseYield(text)).toEqual(value);
  });
  it.each(["a lot", "Serves many", ""])("can't read %j", (text) => {
    expect(parseYield(text)).toBeNull();
  });
  it("writes yields the way a cookbook would, and reads them back", () => {
    for (const value of [{ num: 4, den: 1, label: "servings" }, { num: 3, den: 2, label: "loaves" }]) {
      expect(parseYield(describeYield(value))).toEqual(value);
    }
    expect(describeYield({ num: 4, den: 1, label: "servings" })).toBe("Serves 4");
  });
});

describe("time", () => {
  const time = (totalMinutes: number, prepMinutes: number | null = null, cookMinutes: number | null = null) => ({
    totalMinutes,
    prepMinutes,
    cookMinutes,
  });
  it("writes times the way a cookbook would, and reads them back", () => {
    for (const [value, text] of [
      [time(40, 25, 15), "25 minutes to prep, 15 minutes to cook, 40 minutes in all"],
      [time(61), "1 hour 1 minute"],
      [time(120, null, 120), "2 hours to cook"],
    ] as const) {
      expect(describeTime(value)).toBe(text);
      expect(parseTime(text)).toEqual(value);
    }
    expect(describeTime(time(0))).toBe("");
    expect(describeTime(null)).toBe("");
  });
  it.each([
    ["prep 20 min, cook 1 hr", time(80, 20, 60)],
    ["1h 15m", time(75)],
    ["1½ hours", time(90)],
    ["45 minutes", time(45)],
    ["20 min prep + 40 min baking", time(60, 20, 40)],
  ])("reads %j", (text, value) => {
    expect(parseTime(text)).toEqual(value);
  });
  it.each(["a while", "overnight", "10 min, 20 min"])("can't read %j", (text) => {
    expect(parseTime(text)).toBeNull();
  });
});

describe("duration", () => {
  it("gives hours and minutes, leaving out whichever is zero", () => {
    expect([215, 61, 120, 45, 0].map(duration)).toEqual(["3 hours 35 minutes", "1 hour 1 minute", "2 hours", "45 minutes", ""]);
  });
});
