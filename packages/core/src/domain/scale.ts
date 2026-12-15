import type { RecipeContent } from "../schema/content.ts";
import { scaleAmount } from "./amount.ts";
import { invert, multiply, toFraction, type Fraction } from "./fraction.ts";

export function scaleContent(content: RecipeContent, factor: number | Fraction): RecipeContent {
  const f = toFraction(factor);
  return {
    ...content,
    yield: content.yield && {
      ...multiply(toFraction(content.yield), f),
      ...(content.yield.max && { max: multiply(content.yield.max, f) }),
      label: content.yield.label,
    },
    ingredients: content.ingredients.map((row) => ({ ...row, amount: scaleAmount(row.amount, f) })),
  };
}

/** Converts content edited while viewing at `factor` back to 1x. Saved content is always 1x. */
export function unscaleContent(content: RecipeContent, factor: number | Fraction): RecipeContent {
  return scaleContent(content, invert(toFraction(factor)));
}
