import { expect, it } from "vitest";
import { formatAmount, formatQuantity, fraction, measured, parseQuantity, scaleAmount } from "../src/index.ts";

it.each([
  ["2", 2, 1],
  ["0.5", 1, 2],
  [".25", 1, 4],
  ["1/3", 1, 3],
  ["1 1/2", 3, 2],
  ["1½", 3, 2],
  ["¾", 3, 4],
])("reads %s", (text, num, den) => {
  expect(parseQuantity(text)).toEqual({ num, den });
});

it.each(["", "0", "some", "2-3", "1/0", "-1", "1,5"])("rejects %j", (text) => {
  expect(parseQuantity(text)).toBeNull();
});

it.each(["2", "1/3", "1 1/2", "1.1", "2 5/7", "250"])("writes %s back unchanged", (text) => {
  expect(formatQuantity(parseQuantity(text)!)).toBe(text);
});

it.each([
  [measured(1, "cup"), 2, "2 cups"],
  [measured(2, "cups"), 0.5, "1 cup"],
  [measured(fraction(1, 3), "cup"), 0.5, "1/6 cup"],
  [measured(fraction(1, 8), "tsp"), 0.5, "1/16 tsp"],
  [measured(3, "cloves"), 0.5, "1 1/2 cloves"],
  [measured(1, "tbsp"), 2, "2 tbsp"],
  [measured(125, "g"), 0.5, "62.5 g"],
  [measured(1, "sprig"), 2, "2 sprig"], // unknown units stay as typed
  [measured(3), 0.5, "1 1/2"],
  [{ kind: "to_taste" } as const, 2, "to taste"],
  [{ kind: "none" } as const, 2, ""],
])("writes %j at %sx as %j", (amount, factor, text) => {
  expect(formatAmount(scaleAmount(amount, factor))).toBe(text);
});
