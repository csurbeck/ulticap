import { contentSchema, type RecipeContent } from "../schema/content.ts";
import type { RecipeSource } from "../schema/entities.ts";
import { parseIngredientLine, parseTime, parseYield } from "./lines.ts";
import { blankContent } from "./sections.ts";

/*
 * Reads a recipe out of a web page. Recipe sites describe their recipes to search engines with
 * schema.org data (JSON-LD), and that's what this reads. The page's own layout is never used, so
 * a page without that data can't be imported.
 */

export interface ImportedRecipe {
  content: RecipeContent;
  source: RecipeSource;
}

/** Why a link couldn't be imported. The first five are about fetching the page. */
export type ImportFailure = "address" | "unreachable" | "refused" | "missing" | "not-a-page" | "no-recipe";
/** What the server answers when asked to import a link. */
export type ImportResult = ({ ok: true } & ImportedRecipe) | { ok: false; reason: ImportFailure };

type Node = Record<string, unknown>;

/** Null when the page has no recipe data, or the recipe has no title, ingredients or steps. */
export function readRecipePage(html: string, pageUrl: string, newId: () => string): ImportedRecipe | null {
  const nodes = allNodes(jsonLd(html));
  // Elsewhere on the page, a node can be given by its "@id" alone.
  const byId = new Map<unknown, Node>();
  for (const node of nodes) {
    if (node["@id"] && Object.keys(node).length > 1 && !byId.has(node["@id"])) byId.set(node["@id"], node);
  }
  const resolve = (value: unknown): unknown => (isNode(value) && byId.get(value["@id"])) || value;

  // Pages sometimes mention other recipes too. The fullest one is the page's own.
  const size = (node: Node) => list(node.recipeIngredient ?? node.ingredients).length + readSteps(node.recipeInstructions).length;
  const recipe = nodes.filter((n) => hasType(n, "Recipe")).sort((a, b) => size(b) - size(a))[0];
  const title = recipe && text(recipe.name ?? recipe.headline);
  if (!recipe || !title || size(recipe) === 0) return null;

  const { sections, ingredients } = readIngredients(recipe.recipeIngredient ?? recipe.ingredients, newId);
  const image = readImage(recipe.image, pageUrl, resolve);
  const content = contentSchema.parse({
    ...blankContent(title),
    category: text(list(recipe.recipeCategory)[0]).split(/\s*[,;]\s*/)[0] || null,
    yield: readYield(recipe.recipeYield ?? recipe.yield),
    time: readTimes(recipe),
    sections,
    ingredients,
    steps: readSteps(recipe.recipeInstructions).map((step) => ({ id: newId(), text: step })),
    photos: image ? [{ id: newId(), image, label: null, alt: title }] : null,
  } satisfies RecipeContent);

  const host = /^https?:\/\/(?:www\.)?([^/:?#]+)/i.exec(pageUrl)?.[1] ?? pageUrl;
  const authors = list(recipe.author).map((a) => nameOf(resolve(a)));
  return {
    content,
    source: {
      url: pageUrl,
      siteName: metaContent(html, "og:site_name") || nameOf(resolve(list(recipe.publisher)[0])) || host,
      author: authors.filter(Boolean).join(", ") || null,
    },
  };
}

// Finding the data

function jsonLd(html: string): unknown[] {
  const scripts = html.matchAll(/<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json\b[^>]*>([\s\S]*?)<\/script\s*>/gi);
  return [...scripts].flatMap(([, body = ""]) => {
    const json = body.replace(/^\s*(?:<!--|(?:\/\/\s*)?<!\[CDATA\[)|(?:-->|(?:\/\/\s*)?\]\]>)\s*$/g, "");
    // Line breaks and tabs inside strings are a common mistake, and are only spaces to a reader.
    for (const attempt of [json, json.replace(/[\u0000-\u001f]+/g, " ")]) {
      try {
        return [JSON.parse(attempt) as unknown];
      } catch {
        // try the next
      }
    }
    return [];
  });
}

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null && !Array.isArray(value);

/** Every object in the data, however it's nested: lists, "@graph", "mainEntity" and so on. */
function allNodes(root: unknown): Node[] {
  const found: Node[] = [];
  const waiting: unknown[] = [root];
  while (waiting.length) {
    const value = waiting.pop();
    if (isNode(value)) found.push(value);
    if (typeof value === "object" && value !== null) waiting.push(...Object.values(value).reverse());
  }
  return found;
}

const hasType = (node: Node, type: string) =>
  list(node["@type"]).some((t) => typeof t === "string" && t.replace(/^.*[/:#]/, "") === type);

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);

function metaContent(html: string, property: string): string {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (!new RegExp(`\\b(?:property|name)\\s*=\\s*["']?${property}["'\\s/>]`, "i").test(tag)) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    return text(content?.[1] ?? content?.[2]);
  }
  return "";
}

// Text

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", deg: "°", frasl: "/", times: "×", bull: "•",
  frac12: "½", frac14: "¼", frac34: "¾", frac13: "⅓", frac23: "⅔", frac18: "⅛",
  eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", aacute: "á", acirc: "â", ccedil: "ç", ntilde: "ñ",
  ouml: "ö", uuml: "ü", auml: "ä", oacute: "ó", iacute: "í", uacute: "ú", icirc: "î", ocirc: "ô",
};

function decodeEntities(value: string): string {
  return value.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+\d*));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** The lines of a value, as plain text. Markup can be written as entities, and entities twice over. */
function lines(value: unknown): string[] {
  if (typeof value !== "string" && typeof value !== "number") return [];
  return decodeEntities(decodeEntities(String(value)))
    .replace(/<(?:br|\/p|\/li|\/div|\/h\d)\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .split(/[\r\n]+/)
    .map((line) => line.replace(/[\s\u200b\ufeff]+/g, " ").trim())
    .filter(Boolean);
}

const text = (value: unknown): string => lines(value).join(" ");

/** A person or an organization can be an object or only a name. */
const nameOf = (value: unknown): string => text(isNode(value) ? list(value.name)[0] : value);

// The parts of a recipe

function readIngredients(value: unknown, newId: () => string): Pick<RecipeContent, "sections" | "ingredients"> {
  const sections: RecipeContent["sections"] = [];
  const ingredients: RecipeContent["ingredients"] = [];
  let sectionId: string | null = null;
  for (const line of list(value).flatMap(lines).map(cleanIngredient)) {
    const heading = /^(.*\S)\s*:$/.exec(line);
    if (heading) {
      sectionId = newId();
      sections.push({ id: sectionId, title: heading[1]! });
      continue;
    }
    const row = parseIngredientLine(line);
    if (row) ingredients.push({ id: newId(), sectionId, ...row });
  }
  return { sections, ingredients };
}

const SIMPLE = [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [1, 8], [3, 8], [5, 8], [7, 8], [1, 6], [5, 6]] as const;

/** Undoes what recipe plugins do to their own data, so lines read the way someone would write them. */
function cleanIngredient(line: string): string {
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

/** Steps can be plain text, a list of steps, or steps grouped under headings. */
function readSteps(value: unknown): string[] {
  const read = (entry: unknown): string[] => {
    if (Array.isArray(entry)) return entry.flatMap(read);
    if (!isNode(entry)) return lines(entry);
    if (entry.itemListElement !== undefined) {
      const steps = read(entry.itemListElement);
      const name = hasType(entry, "HowToSection") ? text(entry.name).replace(/\s*:$/, "") : "";
      // Methods here have no headings, so the group's name goes with its first step.
      return name && steps[0] ? [`${name}: ${steps[0]}`, ...steps.slice(1)] : steps;
    }
    if (isNode(entry.item)) return read(entry.item);
    const said = lines(entry.text ?? entry.description);
    return said.length ? [said.join("\n")] : lines(entry.name);
  };
  return read(value)
    .map((step) => step.replace(/^(?:step\s*\d+\s*[.:)]?|\d+[.)])\s+/i, "").trim())
    .filter((step) => step && !/^step\s*\d*[.:]?$/i.test(step));
}

/** Sites often give both "12" and "12 muffins". The one that says what it makes is better. */
function readYield(value: unknown): RecipeContent["yield"] {
  const said = list(value).map((v) =>
    (isNode(v) ? [text(v.value), text(v.unitText)].join(" ") : text(v))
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

function readTimes(recipe: Node): RecipeContent["time"] {
  const prepMinutes = minutes(recipe.prepTime);
  const cookMinutes = minutes(recipe.cookTime);
  const totalMinutes = minutes(recipe.totalTime) ?? ((prepMinutes ?? 0) + (cookMinutes ?? 0) || null);
  return totalMinutes ? { totalMinutes, prepMinutes, cookMinutes } : null;
}

/** "PT1H30M", or now and then "90 minutes". Null for none or zero. */
function minutes(value: unknown): number | null {
  const said = text(list(value)[0]);
  const iso = /^P(?:[\d.]+Y)?(?:[\d.]+M)?(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:[\d.]+S)?)?$/i.exec(said);
  const [, days = 0, hours = 0, mins = 0] = iso ?? [];
  const total = iso ? Number(days) * 1440 + Number(hours) * 60 + Number(mins) : parseTime(said)?.totalMinutes;
  return total ? Math.round(total) || null : null;
}

function readImage(value: unknown, pageUrl: string, resolve: (value: unknown) => unknown): string | null {
  for (const entry of list(value)) {
    const image = resolve(entry);
    const url = text(isNode(image) ? list(image.url ?? image.contentUrl)[0] : image);
    if (/^https?:\/\//i.test(url)) return url;
    if (url.startsWith("//")) return `${/^https?:/i.exec(pageUrl)?.[0] ?? "https:"}${url}`;
    const origin = /^https?:\/\/[^/?#]+/i.exec(pageUrl)?.[0];
    if (url.startsWith("/") && origin) return origin + url;
  }
  return null;
}
