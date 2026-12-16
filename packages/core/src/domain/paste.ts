import { contentSchema, type RecipeContent } from "../schema/content.ts";
import { sourceSchema, type RecipeSource } from "../schema/entities.ts";
import { parseEquipmentLine, parseIngredientLine, parseTime } from "./lines.ts";
import { cleanIngredient, hostOf, yieldFrom } from "./recipe-text.ts";
import { blankContent } from "./sections.ts";
import { isKnownUnit } from "./units.ts";

/*
 * Reads a recipe out of pasted text: copied from a web page, an email or someone's notes.
 * Headings such as "Ingredients" and "Method" decide what each line is. Without them, lines
 * that start with an amount are the ingredients and the sentences after them are the method.
 * Introductions, notes and comments are left out.
 */

interface Line {
  text: string;
  /** A blank line came before it. */
  gap: boolean;
  bullet: boolean;
  /** Marked as a heading in Markdown, or all in bold. */
  heading: boolean;
}

type Kind = "start" | "ingredients" | "method" | "equipment" | "other";
interface Part {
  kind: Kind;
  lines: Line[];
}

/** This many lines is more than a recipe: a page was copied from top to bottom, menus and all. */
const WHOLE_PAGE = 100;

export const untitled = "Untitled recipe";

/** Null when there are no ingredients or steps to be found. */
export function readRecipeText(text: string, newId: () => string): RecipeContent | null {
  const lines = joinLabels(readLines(text));
  const parts = splitParts(lines);
  const wholePage = lines.length > WHOLE_PAGE;
  const details: Details = {};

  // A whole web page often says "Ingredients" twice, with the real list further down.
  let at = -1;
  let most = -1;
  parts.forEach((part, i) => {
    if (part.kind !== "ingredients" || !part.lines.length) return;
    const amounts = part.lines.filter(hasAmount).length;
    if (amounts >= most) [at, most] = [i, amounts];
  });

  let before: Line[];
  let ingredientLines: Line[];
  let methodLines: Line[] | undefined;
  if (at >= 0) {
    before = parts.slice(0, at).flatMap((p) => p.lines);
    ingredientLines = takeDetails(parts[at]!.lines, details);
  } else {
    // Nothing says where the ingredients are, so they start at the first line with an amount.
    const start = takeDetails(parts[0]!.lines, details);
    const first = start.findIndex((line, i) => hasAmount(line) && !(i === 0 && isTitle(start)));
    before = first < 0 ? start : start.slice(0, first);
    // A group's name can come just before its first ingredient.
    if (first > 1 && groupName(start[first - 1]!, start)) before = start.slice(0, first - 1);
    ingredientLines = start.slice(before.length);
  }
  const methods = parts.map((p, i) => ({ ...p, i })).filter((p) => p.kind === "method" && p.lines.length);
  methodLines = (methods.find((p) => p.i > at) ?? methods[0])?.lines;
  if (!methodLines) {
    // Nor the method: it starts at the first line that reads like an instruction.
    const lines = ingredientLines.length ? ingredientLines : before;
    const first = lines.findIndex(isInstruction);
    methodLines = first < 0 ? [] : lines.slice(first);
    if (first >= 0) {
      if (ingredientLines.length) ingredientLines = lines.slice(0, first);
      else before = lines.slice(0, first);
    }
  }

  const { sections, ingredients } = readIngredients(ingredientLines, newId);
  const steps = readSteps(takeDetails(wholePage ? withoutPageText(methodLines) : methodLines, details, true));
  if (!ingredients.length && !steps.length) return null;

  // The details closest to the ingredients are the recipe's own, so those are read first.
  before = takeDetails(before.reverse(), details).reverse();
  const title = wholePage ? pageTitle(before, text) : readTitle(before);
  const equipment = parts
    .filter((p) => p.kind === "equipment")
    .flatMap((p) => p.lines)
    .flatMap((line) => parseEquipmentLine(line.text) ?? []);
  const { prep = null, cook = null, rest = 0 } = details;
  const total = details.total ?? (prep ?? 0) + (cook ?? 0) + rest;

  return contentSchema.parse({
    ...blankContent(title || untitled),
    category: details.category ?? null,
    yield: details.yield ?? null,
    time: total ? { totalMinutes: total, prepMinutes: prep, cookMinutes: cook } : null,
    sections,
    ingredients,
    steps: steps.map((step) => ({ id: newId(), text: step })),
    equipment: equipment.length ? equipment.map((row) => ({ id: newId(), ...row })) : null,
  } satisfies RecipeContent);
}

/** Where a pasted recipe came from, credited to the site. Null if it isn't a full web address. */
export function pastedSource(address: string): RecipeSource | null {
  const typed = address.trim();
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
  if (!/^https?:\/\/[^\s/:?#@]+\.[^\s/:?#@.]+(?:[/:?#]\S*)?$/i.test(url)) return null;
  return sourceSchema.safeParse({ url, siteName: hostOf(url), author: null }).data ?? null;
}

// Lines

/** Buttons and other bits of a web page that get copied along. */
const JUNK =
  /^(?:(?:jump to|print|save|pin|share|rate|email)(?: (?:the |this )?(?:recipe|video))?|skip to .*|menu|search|home|subscribe|log ?in|sign (?:in|up)|advertisements?|\d+(?:\.\d+)? (?:from|stars?).*|[\d.,]+k? (?:votes?|ratings?|reviews?|comments?)|[★☆⭐\s]+|(?:[½\d.]+\s?[x×]\s*)+|us customary|metric|(?:us customary|metric)\s*[-–|/]?\s*(?:us customary|metric)|units?:?|us|(?:cook|bake) mode.*|(?:prevent|keep) (?:the |your )?screen.*|off on|(?:(?:save|print|rate|pin|share) (?:the )?recipe ?)+.*|add to .*favou?rites|https?:\/\/\S+)$/i;

function readLines(text: string): Line[] {
  const lines: Line[] = [];
  let gap = true;
  for (const raw of text.split(/\r\n|[\n\r\u2028\u2029]/)) {
    const plain = raw
      .replace(/[\u200b-\u200d\u2060\ufeff\ufe0f]/g, "")
      .replace(/\t+/g, " | ")
      .replace(/\s+/g, " ")
      // Recipe plugins write the unit out again for screen readers.
      .replace(/\b(hours?|minutes?) (?:hrs?|mins?)\b/gi, "$1")
      .replace(/^[\s|]+|[\s|]+$/g, "");
    const heading = /^#{1,6} /.test(plain) || /^(\*\*|__)[^*_]+\1:?$/.test(plain);
    const unmarked = plain
      .replace(/^#{1,6} /, "")
      .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
      .replace(/\*\*|__/g, "");
    const line = unmarked.replace(/^(?:\[[ x]?\]|[-–—*+•◦▪●○·▢☐□✓✔])\s*(?:\[[ x]?\]\s*)?(?=\S)/i, "").trim();
    if (!line || !/[\p{L}\p{N}★☆⭐]/u.test(line)) {
      gap = true;
      continue;
    }
    if (JUNK.test(line)) continue;
    lines.push({ text: line, gap, heading, bullet: line !== unmarked.trim() });
    gap = false;
  }
  return lines;
}

const DURATION = String.raw`(?:(?:\d+\s*[-–]\s*)?(?:\d+(?:\.\d+)?|\d*½)\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b\.?(?:\s*(?:and\s+)?)?)+`;
const TIME_LABEL = String.raw`prep(?:aration)?|cook(?:ing)?|bak(?:e|ing)|total|active|hands-on|ready in|time|chill(?:ing)?|rest(?:ing)?|additional`;
const YIELD_LABEL = String.raw`serves|servings?|makes|yields?|feeds`;

/** Recipe cards put "Prep Time" on one line and "15 mins" on the next. */
function joinLabels(lines: Line[]): Line[] {
  const time = new RegExp(`^(?:${TIME_LABEL})(?: time)?:?$`, "i");
  const amount = new RegExp(`^(?:${YIELD_LABEL}):?$`, "i");
  const onlyTime = new RegExp(`^${DURATION}$`, "i");
  const joined: Line[] = [];
  for (const line of lines) {
    const last = joined.at(-1);
    if (last && ((time.test(last.text) && onlyTime.test(line.text)) || (amount.test(last.text) && /^\d/.test(line.text) && line.text.length < 30))) {
      joined[joined.length - 1] = { ...last, text: `${last.text} ${line.text}` };
    } else joined.push(line);
  }
  return joined;
}

// Headings

const HEADINGS: [Kind, RegExp][] = [
  ["ingredients", /^(?:the |recipe )?ingredients?(?: list)?$|^(?:what )?you(?:['’]ll| will) need$/i],
  ["method", /^(?:the |recipe )?(?:method|directions?|instructions?|steps|preparation|procedure|how to make (?:it|them)|what to do)$/i],
  ["equipment", /^(?:special |recommended )?(?:equipment|tools)(?: needed)?$/i],
  ["other", /^(?:(?:recipe |cook['’]?s |chef['’]?s )?(?:notes?|tips?)|tips (?:and|&) tricks|tips (?:from|for) .{1,30}|nutrition(?:al)?(?: facts| information| info)?(?:\W+per serving)?|storage|how to store|make ahead|variations|substitutions|video|comments?|reviews?|faqs?|frequently asked questions|(?:more|related|similar) recipes|did you make this(?: recipe)?|leave a (?:comment|reply|review)|recommended for you|you (?:may|might) also like|about the author)$/i],
];

function splitParts(lines: Line[]): Part[] {
  const parts: Part[] = [{ kind: "start", lines: [] }];
  for (const line of lines) {
    // "Ingredients (serves 4)" and "Ingredients for the sauce:" say something more.
    const [, extra] = /^ingredients\s*(\([^)]*\)|for .{1,40})\s*:?$/i.exec(line.text) ?? [];
    const name = extra ? "ingredients" : line.text.replace(/\s*[:?!]$/, "");
    const kind = HEADINGS.find(([, pattern]) => pattern.test(name))?.[0];
    if (!kind) {
      parts.at(-1)!.lines.push(line);
      continue;
    }
    // "Nutrition" straight after "Ingredients" is a tab beside it, not the end of it.
    if (kind === "other" && parts.length > 1 && !parts.at(-1)!.lines.length) continue;
    const part: Part = { kind, lines: [] };
    if (extra) {
      const said = extra.replace(/^\(|\)$/g, "").trim();
      part.lines.push({ ...line, text: /^for (?!\d)/i.test(said) ? `${said}:` : said });
    }
    parts.push(part);
  }
  return parts;
}

// Yield, times and category

interface Details {
  yield?: RecipeContent["yield"];
  prep?: number;
  cook?: number;
  total?: number;
  rest?: number;
  category?: string;
}

/** Notes the yield, times and category, and returns the lines that aren't those. */
function takeDetails(lines: Line[], details: Details, onlyYield = false): Line[] {
  return lines.filter((line) => {
    const parts = line.text.split(/\s*[|•·]\s*/).filter(Boolean);
    // Every part has to be a detail, or the line is something else that mentions one.
    const found = parts.map((part) => readDetail(part, onlyYield));
    if (!found.every((detail) => detail !== null)) return true;
    // The first one said wins.
    for (const detail of found) Object.assign(details, { ...detail, ...details });
    return false;
  });
}

const YIELD_LINE = new RegExp(`^(${YIELD_LABEL})\\b\\s*:?\\s*(.{1,40}?)\\.?$`, "i");

function readDetail(text: string, onlyYield: boolean): Details | null {
  const [, label = "", value = ""] = YIELD_LINE.exec(text) ?? [];
  if (label && /^(?:(?:about|approximately|approx\.?|around|up to)\s+)?[\d½]/i.test(value)) {
    const verb = /^(?:makes|serves|feeds)$/i.test(label) ? `${label} ` : "";
    // "Serves 4 as a main" is still 4.
    const count = /^\D*(\d+(?:\s*(?:[-–—]|to)\s*\d+)?)/.exec(value)?.[1];
    const found = yieldFrom([`${verb}${value}`]) ?? (count ? yieldFrom([`${verb}${count}`]) : null);
    if (found) return { yield: found };
  }
  if (/^\d[\d\s–-]*(?:servings?|portions?|people)$/i.test(text)) return { yield: yieldFrom([text]) };
  if (onlyYield) return null;

  const category = /^(?:course|category)\s*:\s*([^,;]+)/i.exec(text)?.[1]?.trim();
  if (category) return { category };
  if (/^(?:cuisine|keywords?|calories|author|diet|skill level|difficulty)\s*:/i.test(text) || /^calories:? \d+ ?(?:kcal)?$/i.test(text)) return {};

  const details: Details = {};
  const times = new RegExp(`\\b(${TIME_LABEL})(?: time)?\\s*:?\\s*(${DURATION})`, "gi");
  let left = text.replace(times, (_, label: string, duration: string) => {
    const minutes = parseTime(duration.replace(/\band\b/gi, " "))?.totalMinutes;
    if (!minutes) return "?";
    if (/^(?:prep|active|hands)/i.test(label)) details.prep ??= minutes;
    else if (/^(?:cook|bak)/i.test(label)) details.cook ??= minutes;
    else if (/^(?:chill|rest|additional)/i.test(label)) details.rest = (details.rest ?? 0) + minutes;
    else details.total ??= minutes;
    return "";
  });
  if (new RegExp(`^${DURATION}$`, "i").test(left)) {
    details.total = parseTime(left.replace(/\band\b/gi, " "))?.totalMinutes;
    left = "";
  }
  return /[\p{L}\p{N}?]/u.test(left) ? null : details;
}

// Title

const isProse = (text: string) => text.length > 90 || /[.!]$/.test(text);

function readTitle(lines: Line[]): string {
  const line = lines.find(({ text }) => !isProse(text) && !/^(?:by|from|posted|published|updated)\b/i.test(text));
  return line?.text.replace(/^(?:recipe|title|name)\s*:\s*/i, "").replace(/\s*:$/, "") ?? "";
}

/**
 * The title from a whole page, where the first lines are the site's menu. A recipe's name is
 * said more than once, and the last time is just above its ingredients.
 */
function pageTitle(lines: Line[], page: string): string {
  const everything = page.toLowerCase();
  const isRepeated = ({ text }: Line) => everything.split(text.toLowerCase()).length > 2 && !everything.includes(`by ${text.toLowerCase()}`);
  const candidates = lines.filter(
    ({ text }) => / /.test(text) && text.length > 7 && !isProse(text) && !/[:?]$|\d|\brecipes$|^(?:back|skip|share|by|from|read|view|see|get|this)\b/i.test(text),
  );
  return candidates.filter(isRepeated).at(-1)?.text ?? "";
}

/** Whether the first line is a name that happens to start with a number, such as "3 Bean Salad". */
function isTitle([first, second]: Line[]): boolean {
  const unit = parseIngredientLine(cleanIngredient(first!.text))?.amount;
  if (first!.bullet || (unit?.kind === "measured" && unit.unit)) return false;
  return first!.heading || !second || second.gap || !hasAmount(second);
}

// Ingredients

const NUMBERED = /^(?:step\s*\d+\s*[.:)–-]?|\d+\s*[.)](?!\d)|\d+(?=$))\s*/i;

const withoutNumber = (text: string) => text.replace(/^\d+[.)]\s+/, "");

function hasAmount({ text }: Line): boolean {
  const row = parseIngredientLine(cleanIngredient(withoutNumber(text)));
  if (!row || isProse(text) && text.length > 60) return false;
  return row.amount.kind !== "none" ? !/^(?:minutes?|hours?|mins?|hrs?|degrees?|°)/i.test(row.item) : isAmountAlone(text);
}

/** "1 cup", with what it's of on the next line. */
function isAmountAlone(text: string): boolean {
  const [, unit] = /^[\d½⅓⅔¼¾⅛⅜⅝⅞][\d\s/⁄.½⅓⅔¼¾⅛⅜⅝⅞–-]*(.*)$/.exec(text) ?? [];
  return unit !== undefined && (unit === "" || isKnownUnit(unit));
}

function isInstruction(line: Line): boolean {
  if (hasAmount(line)) return false;
  const { text } = line;
  return NUMBERED.test(text) || text.length > 100 || (text.length > 25 && /[.!]$/.test(text));
}

/** The name of a group of ingredients, such as "For the filling". Null if the line is an ingredient. */
function groupName(line: Line, all: Line[]): string | null {
  const { text } = line;
  const name = text.replace(/\s*:$/, "");
  if (name !== text) return name || null;
  if (text.length > 50 || /\d/.test(text) || text.includes(",")) return null;
  const capitals = (t: string) => /\p{Lu}{3}/u.test(t) && t === t.toUpperCase();
  const standsOut =
    line.heading ||
    /^for the\b/i.test(text) ||
    (capitals(text) && !all.every((l) => capitals(l.text))) ||
    // Everything else has a bullet.
    (!line.bullet && all.filter((l) => l.bullet).length > all.length / 2);
  return standsOut ? text : null;
}

function readIngredients(lines: Line[], newId: () => string): Pick<RecipeContent, "sections" | "ingredients"> {
  const sections: RecipeContent["sections"] = [];
  const ingredients: RecipeContent["ingredients"] = [];
  let sectionId: string | null = null;

  // Put back together what was split over two lines.
  const whole: Line[] = [];
  for (const line of lines) {
    const last = whole.at(-1);
    const wrapped = last && !line.gap && !line.bullet && last.text.length > 55 && /^\p{Ll}/u.test(line.text);
    if (last && (wrapped || isAmountAlone(last.text))) whole[whole.length - 1] = { ...last, text: `${last.text} ${line.text}` };
    else whole.push(line);
  }

  for (const line of whole) {
    const name = groupName(line, whole);
    if (name) {
      sectionId = newId();
      sections.push({ id: sectionId, title: name });
      continue;
    }
    const row = parseIngredientLine(cleanIngredient(withoutNumber(line.text)));
    if (row) ingredients.push({ id: newId(), sectionId, ...row });
  }
  // A heading with nothing under it was only a heading.
  return { sections: sections.filter((s) => ingredients.some((row) => row.sectionId === s.id)), ingredients };
}

// Method

/** Drops captions and buttons from a whole page's method, and stops where the menus below it start. */
function withoutPageText(lines: Line[]): Line[] {
  const isShort = ({ text }: Line) => text.length < 30 && !/[.!:]$/.test(text) && !NUMBERED.test(text);
  if (lines.filter(isShort).length === lines.length) return lines;
  const start = lines.findIndex((line) => !isShort(line));
  const end = lines.findIndex((_, i) => i > start && lines.length >= i + 5 && lines.slice(i, i + 5).every(isShort));
  return lines.slice(start, end < 0 ? undefined : end).filter((line) => !isShort(line));
}

function readSteps(lines: Line[]): string[] {
  const numbered = lines.filter((line) => NUMBERED.test(line.text)).length > 1;
  const steps: string[] = [];
  let name = "";
  let open = false; // the last step is still being added to
  for (const line of lines) {
    const marked = NUMBERED.test(line.text);
    const text = line.text.replace(NUMBERED, "").trim();
    if (!marked && (line.heading || /:$/.test(text)) && text.length <= 50) {
      name = text.replace(/\s*:$/, "");
      open = false;
      continue;
    }
    const last = steps.at(-1);
    const goesOn = last !== undefined && open && !marked && !line.bullet;
    if (goesOn && last === "") steps[steps.length - 1] = text;
    // An email breaks long lines partway through a sentence.
    else if (goesOn && !line.gap && !/[.!?:)]$/.test(last) && /^[\p{Ll}\d(]/u.test(text)) steps[steps.length - 1] = `${last} ${text}`;
    else if (goesOn && numbered) steps[steps.length - 1] = `${last}\n${text}`;
    else steps.push(text);
    // Methods here have no headings, so the group's name goes with its first step.
    if (name && steps.at(-1)) {
      steps[steps.length - 1] = `${name}: ${steps.at(-1)}`;
      name = "";
    }
    open = true;
  }
  return steps.filter(Boolean);
}
