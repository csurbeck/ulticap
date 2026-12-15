import type { Amount } from "../schema/content.ts";
import { fraction, toFraction, type Fraction } from "./fraction.ts";
import { resolveUnit } from "./units.ts";

const VULGAR: Record<string, string> = {
  "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅖": "2/5", "⅗": "3/5",
  "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};

/** Reads "2", "0.5", "1/2", "1 1/2" or "1½". Null if it isn't a single positive quantity. */
export function parseQuantity(text: string): Fraction | null {
  const plain = text
    .replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (c) => ` ${VULGAR[c]}`)
    .replace(/⁄/g, "/")
    .trim();
  try {
    const mixed = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(plain);
    if (mixed) {
      const [, whole = "0", num, den] = mixed;
      return fraction(Number(whole) * Number(den) + Number(num), Number(den));
    }
    return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? toFraction(Number(plain)) : null;
  } catch {
    return null; // zero, or too large to be exact
  }
}

/** Reads a quantity or a range: "2", "2-3", "2–3", "2 to 3", "1/2-1". */
export function parseQuantityRange(text: string): (Fraction & { max?: Fraction }) | null {
  const parts = text.split(/\s*(?:-|–|—|\bto\b)\s*/);
  if (parts.length === 1) return parseQuantity(text);
  if (parts.length !== 2) return null;
  const low = parseQuantity(parts[0]!);
  const high = parseQuantity(parts[1]!);
  if (!low || !high) return null;
  const order = high.num * low.den - low.num * high.den;
  if (order === 0) return low; // "2-2" is just 2
  return order > 0 ? { ...low, max: high } : null;
}

/** "2", or "2–3" for a range. */
export function formatQuantityRange(quantity: Fraction & { max?: Fraction | undefined }): string {
  return quantity.max ? `${formatQuantity(quantity)}–${formatQuantity(quantity.max)}` : formatQuantity(quantity);
}

/** The inverse of parseQuantity: exact, and written the way a recipe would be. */
export function formatQuantity(quantity: Fraction): string {
  const { num, den } = fraction(quantity.num, quantity.den);
  if (den === 1) return String(num);
  const decimal = num / den;
  if (![2, 3, 4, 6, 8, 16].includes(den)) {
    const exact = toFraction(decimal);
    if (exact.num === num && exact.den === den) return String(decimal);
  }
  const whole = Math.floor(decimal);
  return `${whole ? `${whole} ` : ""}${num - whole * den}/${den}`;
}

const METRIC = new Set(["mg", "g", "kg", "ml", "l"]);

/** Unit words that change with the quantity. Abbreviations such as "tsp" don't. */
const PLURALS = [
  "teaspoon", "tablespoon", "cup", "pint", "quart", "gallon", "ounce", "fluid ounce", "pound",
  "gram", "kilogram", "milliliter", "millilitre", "liter", "litre", "clove", "can",
].map((word) => [word, `${word}s`] as const);
PLURALS.push(["pinch", "pinches"]);

/**
 * An amount as a cook would read it: "1/2 cup", "2 cups", "62.5 g", "to taste". Empty when the
 * recipe gives none. Use it after scaling, where "1 cup" can become "2 cups".
 */
export function formatAmount(amount: Amount): string {
  if (amount.kind === "to_taste") return "to taste";
  if (amount.kind === "none") return "";
  const metric = METRIC.has(resolveUnit(amount.unit).name);
  const write = (q: Fraction) => {
    const value = q.num / q.den;
    return metric ? String(Number(value.toFixed(2)) || value) : formatQuantity(q);
  };
  const quantity = amount.max ? `${write(amount)}–${write(amount.max)}` : write(amount);
  // "1–2 cups" takes the plural, as the top of the range does.
  const top = amount.max ?? amount;
  const value = top.num / top.den;
  if (amount.unit === null) return quantity;
  const pair = PLURALS.find((words) => words.includes(amount.unit!.toLowerCase()));
  return `${quantity} ${pair ? pair[value > 1 ? 1 : 0] : amount.unit}`;
}
