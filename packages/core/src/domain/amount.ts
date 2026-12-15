import type { Amount } from "../schema/content.ts";
import { fraction, multiply, toFraction, type Fraction } from "./fraction.ts";
import { resolveUnit, type Dimension } from "./units.ts";

export interface BaseQuantity {
  dimension: Dimension;
  /** Integer milligrams or microlitres; for counts, the plain number. */
  value: number;
}

export function baseQuantity(quantity: Fraction, unit: string | null): BaseQuantity {
  const { dimension, factor } = resolveUnit(unit);
  const value = (quantity.num * factor) / quantity.den;
  return { dimension, value: dimension === "count" ? value : Math.round(value) };
}

/**
 * Builds a measured amount with its derived base. `unit` is null for plain counts ("2 eggs").
 * `max` makes it a range: measured(2, "cloves", 3) is "2–3 cloves".
 */
export function measured(quantity: number | Fraction, unit: string | null = null, max?: number | Fraction): Amount {
  const q = toFraction(quantity);
  const amount: Amount = { kind: "measured", ...q, unit, base: baseQuantity(q, unit) };
  if (max !== undefined) amount.max = toFraction(max);
  return amount;
}

export function scaleAmount(amount: Amount, factor: number | Fraction): Amount {
  if (amount.kind !== "measured") return amount;
  const f = toFraction(factor);
  return measured(multiply(toFraction(amount), f), amount.unit, amount.max && multiply(amount.max, f));
}

/** Equal amounts have equal keys: "1 tsp" and "1 teaspoon", or "1 tbsp" and "3 tsp". */
export function amountKey(amount: Amount): string {
  if (amount.kind !== "measured") return amount.kind;
  const unit = resolveUnit(amount.unit);
  const key = (q: Fraction) => {
    if (unit.dimension !== "count") return String(baseQuantity(q, amount.unit).value);
    const { num, den } = fraction(q.num, q.den);
    return `${num}/${den}`;
  };
  const prefix = unit.dimension === "count" ? `count:${unit.name}` : unit.dimension;
  return `${prefix}:${key(amount)}${amount.max ? `-${key(amount.max)}` : ""}`;
}
