import type { RecipeContent } from "../schema/content.ts";
import { parseYield } from "./lines.ts";

/* Tidying shared by the two ways of bringing a recipe in: from a web page and from pasted text. */

const SIMPLE = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 8], [3, 8], [5, 8], [7, 8], [1, 6], [5, 6]] as const;

/** Undoes what recipe plugins do to their own data, so lines read the way someone would write them. */
export function cleanIngredient(line: string): string {
  return line
    .replace(/^[-*•▢☐]\s*/, "")
    .replace(/\(\(+/g, "(")
    .replace(/\)\)+/g, ")")
    .replace(/\s+,/g, ",")
    .replace(/^(\d+)\s*(?:&|\+|and)\s*(?=\d+\s*[/⁄]\s*\d|[½⅓⅔¼¾⅛⅜⅝⅞])/i, "$1 ")
    // "0.33333334326744" is how 1/3 comes out of a calculator.
    .replace(/^(\d*)\.(\d{2,})(?=\s|$)/, (whole, int: string, decimals: string) => {
      const part = Number(`0.${decimals}`);
      const near = SIMPLE.find(([num, den]) => Math.abs(num / den - part) < 0.006);
      return near ? `${Number(int) ? `${Number(int)} ` : ""}${near[0]}/${near[1]}` : whole;
    });
}

/** Sites often give both "12" and "12 muffins". The one that says what it makes is better. */
export function yieldFrom(values: string[]): RecipeContent["yield"] {
  const said = values.map((v) =>
    v
      .replace(/^yields?\s*:?\s*/i, "")
      .replace(/\b(?:about|approximately|approx\.?|around)\s+/gi, "")
      .trim(),
  );
  for (const line of said) {
    const found = parseYield(line);
    if (found) return found;
  }
  for (const line of said) {
    // "Makes 12" doesn't say 12 of what. A number alone is nearly always servings.
    const found = /^makes\b/i.test(line) ? parseYield(`${line} pieces`) : parseYield(`Serves ${line}`);
    if (found) return found;
  }
  return null;
}

/** "www.example.com/pie" is from "example.com". */
export const hostOf = (url: string): string => /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(url)?.[1] ?? url;
