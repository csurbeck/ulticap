import type { Recipe } from "../schema/entities.ts";

/** Only authored recipes their author has published and opened to forking can be forked. */
export function canFork(recipe: Recipe, userId: string): boolean {
  return (
    recipe.origin === "authored" &&
    recipe.visibility === "public" &&
    recipe.forksAllowedAt !== null &&
    recipe.deletedAt === null &&
    recipe.ownerId !== userId
  );
}

/**
 * A new fork copies nothing: its head and base both point at the parent's current version.
 * It gets a version of its own on first save.
 */
export function newFork(parent: Recipe, ownerId: string, id: string, now: string): Recipe {
  return {
    id,
    ownerId,
    origin: "fork",
    visibility: "private",
    shareToken: null,
    folderId: null,
    headVersionId: parent.headVersionId,
    parentId: parent.id,
    rootId: parent.rootId ?? parent.id,
    baseVersionId: parent.headVersionId,
    isCustomized: false,
    source: null,
    publishedAt: null,
    forksAllowedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
