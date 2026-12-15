import type { Amount, Equipment, Ingredient, RecipeContent } from "../schema/content.ts";
import { measured } from "./amount.ts";
import { normalizeText } from "./normalize.ts";
import { formatAmount, formatQuantityRange, parseQuantityRange } from "./quantity.ts";
import { isKnownUnit } from "./units.ts";

/*
 * Recipes are written and read as plain lines, the way someone would jot them in a notes app.
 * Each `format` function writes a line exactly as the recipe page shows it, and the matching
 * `parse` function reads it back, so editing in place shows the same text that was on the page.
 */

type IngredientLine = Pick<Ingredient, "amount" | "item" | "note">;

/** "1 1/2 cups flour, sifted", "salt, to taste" or "2–3 cloves garlic". */
export function formatIngredientLine({ amount, item, note }: IngredientLine): string {
  const quantity = amount.kind === "measured" ? `${formatAmount(amount)} ` : "";
  const toTaste = amount.kind === "to_taste" ? ", to taste" : "";
  return `${quantity}${item}${toTaste}${note ? `, ${note}` : ""}`;
}

/**
 * Reads a line someone typed. A quantity at the start, then a unit this app knows, become the
 * amount; anything after the first comma is the note; "to taste" anywhere after a comma marks
 * it to taste. Lines it can't make sense of become a plain item, so nothing typed is lost.
 * Null for a blank line.
 */
export function parseIngredientLine(text: string): IngredientLine | null {
  const line = text.replace(/\s+/g, " ").replace(/^[\s,]+/, "").trim();
  if (!line) return null;

  // Commas inside brackets, as in "1 cup flour (spooned, then leveled)", don't start the note.
  const [head = "", ...rest] = line.split(/\s*,\s*(?![^()]*\))/);
  const notes = rest.filter((part) => normalizeText(part) !== "to taste" && part !== "");
  const toTaste = notes.length < rest.filter((part) => part !== "").length || /^to taste\b/i.test(head);
  const note = notes.join(", ") || null;

  // Space out "250g" and "2-3" at the start, so quantities and units are separate words.
  // Only at the start, so "7-up" and "v8" stay as typed.
  const words = head
    .replace(/^to taste\s*/i, "")
    .replace(/^([\d½⅓⅔¼¾⅛⅜⅝⅞][\d\s/.½⅓⅔¼¾⅛⅜⅝⅞]*?)\s*([-–—])\s*(?=[\d½⅓⅔¼¾⅛⅜⅝⅞])/, "$1 $2 ")
    .replace(/^([\d\s/.½⅓⅔¼¾⅛⅜⅝⅞–—-]*[\d½⅓⅔¼¾⅛⅜⅝⅞])([a-zA-Z])/, "$1 $2")
    .split(" ")
    .filter(Boolean);

  let amount: Amount = toTaste ? { kind: "to_taste" } : { kind: "none" };
  let used = 0;
  // The longest run of leading words that reads as a quantity: "1 1/2", "2 – 3", "1 to 2".
  for (let n = Math.min(words.length, 5); n > 0 && !toTaste; n--) {
    const quantity = parseQuantityRange(words.slice(0, n).join(" "));
    if (!quantity) continue;
    let unit: string | null = null;
    let next = n;
    for (const size of [2, 1]) {
      const candidate = words.slice(n, n + size).join(" ");
      if (words.length >= n + size && isKnownUnit(candidate)) {
        unit = candidate.replace(/\.$/, "");
        next = n + size;
        break;
      }
    }
    if (words[next]?.toLowerCase() === "of") next++;
    if (next >= words.length) break; // "2" or "2 cups" alone: keep the line as it was typed
    amount = measured(quantity, unit, quantity.max);
    used = next;
    break;
  }

  const item = words.slice(used).join(" ") || head;
  return { amount, item, note };
}

/** "rolling pin" or "baking tray, lined with parchment". */
export function formatEquipmentLine({ item, note }: Pick<Equipment, "item" | "note">): string {
  return note ? `${item}, ${note}` : item;
}

export function parseEquipmentLine(text: string): Pick<Equipment, "item" | "note"> | null {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return null;
  const [item = "", ...rest] = line.split(/\s*,\s*/);
  return { item: item || line, note: rest.filter(Boolean).join(", ") || null };
}

type Yield = NonNullable<RecipeContent["yield"]>;
const SERVINGS = /^(servings?|people|persons?|portions?)$/i;

/** "Serves 4", "Serves 4–6" or "Makes 12 twists". */
export function describeYield(value: Yield): string {
  const quantity = formatQuantityRange(value);
  return SERVINGS.test(value.label) ? `Serves ${quantity}` : `Makes ${quantity} ${value.label}`;
}

/** Reads "Serves 4", "Feeds 4–6", "Makes 12 twists", "12 twists" or "4 servings". Null if it can't. */
export function parseYield(text: string): Yield | null {
  const line = text.replace(/\s+/g, " ").trim();
  const serves = /^(?:serves|feeds|for)\s+(.+?)(?:\s+(?:people|persons?))?$/i.exec(line);
  if (serves) {
    const quantity = parseQuantityRange(serves[1]!);
    return quantity && { ...quantity, label: "servings" };
  }
  const makes = /^(?:makes|yields?|about)?\s*([\d\s/.½⅓⅔¼¾⅛⅜⅝⅞–—-]+?|\d+\s+to\s+\d+)\s+(\D.*)$/i.exec(line);
  if (!makes) return null;
  const quantity = parseQuantityRange(makes[1]!.trim());
  return quantity && { ...quantity, label: makes[2]!.trim() };
}

type Time = NonNullable<RecipeContent["time"]>;

/** "25 minutes to prep, 15 minutes to cook, 40 minutes in all". */
export function describeTime(time: RecipeContent["time"]): string {
  if (!time) return "";
  const { totalMinutes, prepMinutes, cookMinutes } = time;
  const parts = [];
  if (prepMinutes) parts.push(`${duration(prepMinutes)} to prep`);
  if (cookMinutes) parts.push(`${duration(cookMinutes)} to cook`);
  const alreadySaid = parts.length === 1 && totalMinutes === (prepMinutes || cookMinutes);
  if (totalMinutes && !alreadySaid) {
    parts.push(parts.length ? `${duration(totalMinutes)} in all` : duration(totalMinutes));
  }
  return parts.join(", ");
}

/**
 * Reads times written the way describeTime writes them, and looser ones: "prep 20 min, cook
 * 1 hr", "1h 15m", "45 minutes". Without a total, prep and cook are added up. Null if it can't.
 */
export function parseTime(text: string): Time | null {
  const parts = text
    .toLowerCase()
    .split(/\s*(?:,|;|\band\b|\+)\s*/)
    .filter((part) => part.trim());
  if (!parts.length) return null;
  const found: Partial<Record<"prep" | "cook" | "total", number>> = {};
  for (const part of parts) {
    const minutes = readDuration(part);
    if (minutes === null) return null;
    const kind = /prep/.test(part)
      ? "prep"
      : /cook|bak|roast|simmer|chill|rest|rise|prov/.test(part)
        ? "cook"
        : "total";
    if (found[kind] !== undefined) return null;
    found[kind] = minutes;
  }
  const prepMinutes = found.prep ?? null;
  const cookMinutes = found.cook ?? null;
  return { totalMinutes: found.total ?? (prepMinutes ?? 0) + (cookMinutes ?? 0), prepMinutes, cookMinutes };
}

function readDuration(text: string): number | null {
  let minutes = 0;
  let matched = false;
  const unit = /(\d+(?:\.\d+)?|\d*½)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/g;
  for (const [, amount = "", name = ""] of text.matchAll(unit)) {
    const value = amount.endsWith("½") ? Number(amount.slice(0, -1) || 0) + 0.5 : Number(amount);
    minutes += name.startsWith("h") ? value * 60 : value;
    matched = true;
  }
  return matched && Number.isInteger(Math.round(minutes)) ? Math.round(minutes) : null;
}

/** "3 hours 35 minutes". Empty for zero. */
export function duration(minutes: number): string {
  const count = (n: number, unit: string) => (n ? `${n} ${unit}${n === 1 ? "" : "s"}` : "");
  return [count(Math.floor(minutes / 60), "hour"), count(minutes % 60, "minute")].filter(Boolean).join(" ");
}
