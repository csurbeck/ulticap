import type { RecipeContent } from "../schema/content.ts";

/**
 * Sections an author can choose to put on a recipe page. Title and other metadata,
 * ingredients and steps are always there. `description` is the blurb.
 *
 * Null means the section isn't on the page; empty means it was added but not filled in.
 */
export const optionalSections = ["description", "photos", "equipment"] as const;
export type OptionalSection = (typeof optionalSections)[number];

/** Starting content for a new recipe page with the sections its author picked. */
export function blankContent(title: string, sections: readonly OptionalSection[] = []): RecipeContent {
  return {
    title,
    description: sections.includes("description") ? "" : null,
    category: null,
    yield: null,
    time: null,
    ingredientsOrdered: false,
    sections: [],
    ingredients: [],
    steps: [],
    photos: sections.includes("photos") ? [] : null,
    equipment: sections.includes("equipment") ? [] : null,
  };
}
