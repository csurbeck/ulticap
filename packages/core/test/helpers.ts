import {
  cinnamonTwists,
  createLocalRepositories,
  memoryStorage,
  type KeyValueStorage,
  type PopularEditConfig,
  type RecipeContent,
} from "../src/index.ts";

/** Predictable, valid UUIDs. */
export function idGenerator() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, "0")}`;
}

export function setup(popularEdits?: PopularEditConfig, storage: KeyValueStorage = memoryStorage()) {
  const newId = idGenerator();
  let time = Date.UTC(2026, 0, 1);
  const repos = createLocalRepositories({
    storage,
    newId,
    now: () => new Date((time += 1000)),
    popularEdits,
  });
  const author = newId();

  async function publishSeed() {
    const { recipe } = await repos.recipes.create(author, cinnamonTwists(newId));
    await repos.recipes.publish(author, recipe.id, { allowForking: true });
    return repos.recipes.get(author, recipe.id);
  }

  /** Has `count` new users fork a recipe and, optionally, each make the same edit. */
  async function forkMany(recipeId: string, count: number, edit?: (c: RecipeContent) => RecipeContent) {
    const forks = [];
    for (let i = 0; i < count; i++) {
      const userId = newId();
      let fork = await repos.recipes.addToCollection(userId, recipeId);
      if (edit) {
        fork = await repos.recipes.save(userId, fork.recipe.id, {
          content: edit(fork.version.content),
          expectedVersionId: fork.version.id,
        });
      }
      forks.push({ userId, ...fork });
    }
    return forks;
  }

  return { ...repos, storage, newId, author, publishSeed, forkMany };
}

type Ingredient = RecipeContent["ingredients"][number];

export const row = (content: RecipeContent, item: string) =>
  content.ingredients.find((r) => r.item === item)!;

export const editRow = (item: string, patch: Partial<Ingredient>) => (content: RecipeContent) => ({
  ...content,
  ingredients: content.ingredients.map((r) => (r.item === item ? { ...r, ...patch } : r)),
});

export const removeRow = (item: string) => (content: RecipeContent) => ({
  ...content,
  ingredients: content.ingredients.filter((r) => r.item !== item),
});

export const addRow = (newId: () => string, added: Pick<Ingredient, "item" | "amount">) =>
  (content: RecipeContent) => ({
    ...content,
    ingredients: [...content.ingredients, { id: newId(), sectionId: null, note: null, ...added }],
  });
