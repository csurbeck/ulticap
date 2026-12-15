import {
  contentSchema,
  describeTime,
  describeYield,
  formatEquipmentLine,
  formatIngredientLine,
  parseEquipmentLine,
  parseIngredientLine,
  parseTime,
  parseYield,
  type Photo,
  type RecipeContent,
} from "@ulticap/core";

/** One line as it was typed. The id stays with the line, so saved rows stay the same rows. */
export interface Line {
  id: string;
  text: string;
}

/**
 * A recipe as the page holds it while someone edits it in place: mostly the text they see.
 * readDraft turns it back into structured content each time it's saved.
 */
export interface Draft {
  title: string;
  category: string;
  /** Null when the blurb isn't on the page. */
  description: string | null;
  yieldText: string;
  timeText: string;
  ingredientsOrdered: boolean;
  /** A line ending in a colon, like "For the filling:", starts a group. */
  ingredients: Line[];
  steps: Line[];
  equipment: Line[] | null;
  photos: Photo[] | null;
}

export const newLine = (text = ""): Line => ({ id: crypto.randomUUID(), text });

/** A group heading, as opposed to an ingredient. */
export const isHeading = (text: string) => /\S\s*:\s*$/.test(text);
export const headingTitle = (text: string) => text.replace(/\s*:\s*$/, "").trim();

export function toDraft(content: RecipeContent): Draft {
  const rowsIn = (sectionId: string | null) =>
    content.ingredients.filter((row) => row.sectionId === sectionId).map((row) => ({ id: row.id, text: formatIngredientLine(row) }));
  return {
    title: content.title,
    category: content.category ?? "",
    description: content.description,
    yieldText: content.yield ? describeYield(content.yield) : "",
    timeText: describeTime(content.time),
    ingredientsOrdered: content.ingredientsOrdered,
    ingredients: [
      ...rowsIn(null),
      ...content.sections.flatMap((s) => [{ id: s.id, text: `${s.title}:` }, ...rowsIn(s.id)]),
    ],
    steps: content.steps.map(({ id, text }) => ({ id, text })),
    equipment: content.equipment && content.equipment.map((row) => ({ id: row.id, text: formatEquipmentLine(row) })),
    photos: content.photos,
  };
}

/** What couldn't be read, by field. The saved value is kept for these until they can be. */
export type Problems = Partial<Record<"title" | "yield" | "time", string>>;

/**
 * Structured content from what's on the page. Anything that can't be read keeps its value
 * from `previous`, the last saved content, and is reported in `problems`.
 */
export function readDraft(draft: Draft, previous: RecipeContent): { content: RecipeContent; problems: Problems } {
  const problems: Problems = {};

  const title = draft.title.replace(/\s+/g, " ").trim();
  if (!title) problems.title = "A recipe needs a title. The last one is kept until you write a new one.";

  let yieldValue = null;
  if (draft.yieldText.trim()) {
    yieldValue = parseYield(draft.yieldText) ?? previous.yield;
    if (!parseYield(draft.yieldText)) problems.yield = `Try “Serves 4” or “Makes 12 rolls”.`;
  }
  let time = null;
  if (draft.timeText.trim()) {
    time = parseTime(draft.timeText) ?? previous.time;
    if (!parseTime(draft.timeText)) problems.time = `Try “20 minutes to prep, 1 hour to cook”.`;
  }

  const sections: RecipeContent["sections"] = [];
  const ingredients: RecipeContent["ingredients"] = [];
  let sectionId: string | null = null;
  for (const line of draft.ingredients) {
    if (isHeading(line.text)) {
      sectionId = line.id;
      sections.push({ id: line.id, title: headingTitle(line.text) });
      continue;
    }
    const row = parseIngredientLine(line.text);
    if (row) ingredients.push({ id: line.id, sectionId, ...row });
  }

  const content = contentSchema.parse({
    title: title || previous.title,
    description: draft.description,
    category: draft.category.replace(/\s+/g, " ").trim() || null,
    yield: yieldValue,
    time,
    ingredientsOrdered: draft.ingredientsOrdered,
    sections,
    ingredients,
    steps: draft.steps.map((s) => ({ id: s.id, text: s.text.trim() })).filter((s) => s.text),
    photos: draft.photos,
    equipment:
      draft.equipment &&
      draft.equipment.flatMap((line) => {
        const row = parseEquipmentLine(line.text);
        return row ? [{ id: line.id, ...row }] : [];
      }),
  } satisfies RecipeContent);
  return { content, problems };
}

/** The tidy form of a line, as the page will show it once the cursor leaves it. */
export function tidyIngredient(text: string): string {
  if (isHeading(text)) return `${headingTitle(text)}:`;
  const row = parseIngredientLine(text);
  return row ? formatIngredientLine(row) : "";
}
export function tidyEquipment(text: string): string {
  const row = parseEquipmentLine(text);
  return row ? formatEquipmentLine(row) : "";
}
export function tidyYield(text: string): string {
  const value = parseYield(text);
  return value ? describeYield(value) : text.trim();
}
export function tidyTime(text: string): string {
  const value = parseTime(text);
  return value ? describeTime(value) : text.trim();
}

/** Bullets and numbers that come along when a list is pasted in. */
export function stripListMarker(text: string): string {
  return text.replace(/^\s*(?:[-*•–·]|\d+[.)])\s+/, "");
}
