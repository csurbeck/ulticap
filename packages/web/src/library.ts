import {
  folderTree,
  searchRecipes,
  withSubfolders,
  type Folder,
  type RecipeWithVersion,
  type Tag,
} from "@ulticap/core";
import { useEffect, useState } from "react";
import { repos, userId } from "./app.ts";

export type LibraryRecipe = RecipeWithVersion & { tags: Tag[] };

/** Everything the user has saved, and how it's organized. */
export interface Library {
  recipes: LibraryRecipe[];
  folders: Folder[];
  tags: Tag[];
}

/** What the recipe list is showing. The app calls folders "sections". */
export interface View {
  query: string;
  /** Null shows every recipe, in a folder or not. */
  folderId: string | null;
  tagIds: string[];
}
export const everything: View = { query: "", folderId: null, tagIds: [] };

export async function loadLibrary(): Promise<Library> {
  const [recipes, folders, tags, assignments] = await Promise.all([
    repos.recipes.list(userId),
    repos.folders.list(userId),
    repos.tags.list(userId),
    repos.tags.listAssignments(userId),
  ]);
  tags.sort((a, b) => a.name.localeCompare(b.name));
  return {
    folders,
    tags,
    recipes: recipes.map((r) => {
      const ids = new Set(assignments.filter((a) => a.recipeId === r.recipe.id).map((a) => a.tagId));
      return { ...r, tags: tags.filter((t) => ids.has(t.id)) };
    }),
  };
}

export type SharedLibrary = ReturnType<typeof useLibrary>;

export function useLibrary() {
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = () =>
    loadLibrary().then(setLibrary, () => {
      setFailed(true);
    });
  useEffect(() => void reload(), []);
  /** Puts a freshly saved recipe in the list without reading everything again. */
  const replace = ({ recipe, version }: RecipeWithVersion) =>
    setLibrary((current) =>
      current && {
        ...current,
        recipes: current.recipes.map((r) => (r.recipe.id === recipe.id ? { ...r, recipe, version } : r)),
      },
    );
  return { library, failed, reload, replace };
}

/** Leaves out a folder or tags that have since been deleted. */
export function validView(view: View, { folders, tags }: Library): View {
  return {
    ...view,
    folderId: folders.some((f) => f.id === view.folderId) ? view.folderId : null,
    tagIds: view.tagIds.filter((id) => tags.some((t) => t.id === id)),
  };
}

/** A folder includes what's in its subfolders. Choosing several tags shows recipes that have all of them. */
export function recipesIn(library: Library, { query, folderId, tagIds }: View) {
  const branch = folderId ? withSubfolders(library.folders, folderId) : null;
  const paths = new Map(folderTree(library.folders).map((e) => [e.folder.id, e.path]));
  const shown = library.recipes.filter(
    ({ recipe, tags }) =>
      (!branch || (recipe.folderId !== null && branch.has(recipe.folderId))) &&
      tagIds.every((id) => tags.some((t) => t.id === id)),
  );
  const byId = new Map(shown.map((r) => [r.recipe.id, r]));
  return searchRecipes(
    shown.map(({ recipe, version, tags }) => ({
      id: recipe.id,
      content: version.content,
      labels: [...tags.map((t) => t.name), ...(paths.get(recipe.folderId ?? "") ?? [])],
    })),
    query,
  ).map(({ id, ingredients }) => ({ ...byId.get(id)!, foundIngredients: ingredients }));
}
