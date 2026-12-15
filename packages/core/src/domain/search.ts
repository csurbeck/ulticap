import type { RecipeContent } from "../schema/content.ts";

export interface SearchableRecipe {
  id: string;
  content: RecipeContent;
  /** Tag and folder names. They belong to the user, so they aren't part of the content. */
  labels: string[];
}

export interface SearchResult {
  id: string;
  /** Ingredients that explain the match, when the title doesn't. */
  ingredients: string[];
}

/**
 * Every word of the query has to match something in the recipe. Title matches come first;
 * otherwise the given order is kept. An empty query matches everything.
 */
export function searchRecipes(recipes: SearchableRecipe[], query: string): SearchResult[] {
  const terms = words(query);
  const inTitle: SearchResult[] = [];
  const elsewhere: SearchResult[] = [];

  for (const { id, content, labels } of recipes) {
    const title = words(content.title);
    const items = content.ingredients.map(({ item }) => ({ item, words: words(item) }));
    const all = [
      ...title,
      ...items.flatMap((i) => i.words),
      ...[content.category ?? "", ...labels, ...(content.equipment ?? []).map((e) => e.item)].flatMap(words),
    ];
    if (!terms.every((term) => matches(all, term))) continue;

    const missing = terms.filter((term) => !matches(title, term));
    const found = items.filter((i) => missing.some((term) => matches(i.words, term)));
    (missing.length ? elsewhere : inTitle).push({ id, ingredients: [...new Set(found.map((i) => i.item))] });
  }
  return [...inTitle, ...elsewhere];
}

/** Lowercase words without accents, so "creme" finds "crème". */
function words(text: string): string[] {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/**
 * Matches the start of a word, so results appear while typing and "ham" doesn't find "graham".
 * English plurals also match their singular ("eggs" finds "egg"), but only as a whole word,
 * or "peas" would find "peanut".
 */
function matches(candidates: string[], term: string): boolean {
  const singulars = [/s$/, /es$/].filter((end) => end.test(term)).map((end) => term.replace(end, ""));
  return candidates.some((word) => word.startsWith(term) || singulars.includes(word));
}
