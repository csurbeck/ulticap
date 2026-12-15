import { normalizeText } from "./normalize.ts";

export type Dimension = "mass" | "volume" | "count";

export interface ResolvedUnit {
  dimension: Dimension;
  /** Canonical name. Unknown units ("clove", "can") are counts under their own name. */
  name: string;
  /** Base units in one of this unit: milligrams, microlitres, or 1 for counts. */
  factor: number;
}

// US customary volumes. A metric cup (250 ml) is not the same as a US cup.
const DEFINITIONS: [name: string, dimension: Dimension, factor: number, aliases: string[]][] = [
  ["mg", "mass", 1, ["milligram", "milligrams"]],
  ["g", "mass", 1_000, ["gram", "grams", "gr"]],
  ["kg", "mass", 1_000_000, ["kilogram", "kilograms", "kilo", "kilos"]],
  ["oz", "mass", 28_349.523125, ["ounce", "ounces"]],
  ["lb", "mass", 453_592.37, ["lbs", "pound", "pounds"]],
  ["ml", "volume", 1_000, ["milliliter", "milliliters", "millilitre", "millilitres"]],
  ["l", "volume", 1_000_000, ["liter", "liters", "litre", "litres"]],
  ["tsp", "volume", 4_928.92159375, ["tsps", "teaspoon", "teaspoons"]],
  ["tbsp", "volume", 14_786.76478125, ["tbsps", "tbs", "tablespoon", "tablespoons"]],
  ["fl oz", "volume", 29_573.5295625, ["fluid ounce", "fluid ounces"]],
  ["cup", "volume", 236_588.2365, ["cups", "c"]],
  ["pint", "volume", 473_176.473, ["pints", "pt"]],
  ["quart", "volume", 946_352.946, ["quarts", "qt"]],
  ["gallon", "volume", 3_785_411.784, ["gallons", "gal"]],
  ["clove", "count", 1, ["cloves"]],
  ["pinch", "count", 1, ["pinches"]],
  ["can", "count", 1, ["cans"]],
];

const BY_ALIAS = new Map<string, ResolvedUnit>();
for (const [name, dimension, factor, aliases] of DEFINITIONS) {
  for (const alias of [name, ...aliases]) BY_ALIAS.set(alias, { name, dimension, factor });
}

/** Whether a word is a unit this app knows, as opposed to part of an ingredient's name. */
export function isKnownUnit(text: string): boolean {
  const typed = text.trim().replace(/\.$/, "");
  return typed === "T" || typed === "t" || BY_ALIAS.has(normalizeText(typed));
}

export function resolveUnit(unit: string | null): ResolvedUnit {
  const typed = (unit ?? "").trim().replace(/\.$/, "");
  // The one place case matters: "T" is a tablespoon and "t" a teaspoon.
  if (typed === "T") return BY_ALIAS.get("tbsp")!;
  if (typed === "t") return BY_ALIAS.get("tsp")!;
  const name = normalizeText(typed);
  return BY_ALIAS.get(name) ?? { name, dimension: "count", factor: 1 };
}
