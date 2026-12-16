import { z } from "zod";
import { diffContent } from "../domain/diff.ts";
import { normalizeText } from "../domain/normalize.ts";
import { idSchema } from "../schema/content.ts";
import { folderSchema, profileSchema, recipeSchema, tagSchema, versionSchema, type Profile } from "../schema/entities.ts";
import { NotAllowedError } from "./errors.ts";
import type { State } from "./store.ts";

/** Everything one person has saved, except deleted recipes and the photo files themselves. */
export const backupSchema = z
  .object({
    ulticapBackup: z.literal(1),
    createdAt: z.string().datetime(),
    userId: idSchema,
    /** The first backups didn't have one. */
    profile: profileSchema.nullable().default(null),
    recipes: z.array(recipeSchema),
    /** Every version of those recipes, and the versions any forks were made from. */
    versions: z.array(versionSchema),
    folders: z.array(folderSchema),
    tags: z.array(tagSchema),
    recipeTags: z.array(z.object({ recipeId: idSchema, tagId: idSchema })),
  })
  // A recipe without its version would stop the whole list from loading once restored.
  .refine(
    ({ recipes, versions }) => {
      const recipeOf = new Map(versions.map((v) => [v.id, v.recipeId]));
      return recipes.every(
        (r) =>
          (recipeOf.get(r.headVersionId) === r.id || (r.origin === "fork" && r.headVersionId === r.baseVersionId)) &&
          (r.baseVersionId === null || recipeOf.has(r.baseVersionId)),
      );
    },
    { message: "a recipe's versions are missing" },
  );
export type Backup = z.infer<typeof backupSchema>;

export interface RestoreResult {
  /** Recipes that weren't here, or had been deleted. */
  added: number;
  /** Recipes the backup had later changes to. */
  updated: number;
  /** Recipes already here with everything the backup has. */
  unchanged: number;
  /** Titles of recipes changed both here and in the backup. The ones here were left alone. */
  conflicts: string[];
}

export const profileIn = (state: State, userId: string): Profile =>
  state.profiles.find((p) => p.userId === userId) ?? { userId, name: "", about: "", photo: null };

/** Null if it isn't a backup, or is damaged. */
export function readBackup(json: string): Backup | null {
  try {
    return backupSchema.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    return null;
  }
}

export function takeBackup(state: State, userId: string, createdAt: string): Backup {
  const recipes = state.recipes.filter((r) => r.ownerId === userId && r.deletedAt === null);
  const ids = new Set(recipes.map((r) => r.id));
  const bases = new Set(recipes.map((r) => r.baseVersionId));
  return {
    ulticapBackup: 1,
    createdAt,
    userId,
    profile: profileIn(state, userId),
    recipes,
    versions: state.versions.filter((v) => ids.has(v.recipeId) || bases.has(v.id)),
    folders: state.folders.filter((f) => f.ownerId === userId),
    tags: state.tags.filter((t) => t.ownerId === userId),
    recipeTags: state.recipeTags.filter((t) => ids.has(t.recipeId)),
  };
}

/**
 * Adds what's missing and never takes anything away. The backup may come from another browser,
 * where the same person has a different id, so everything in it becomes `userId`'s.
 */
export function restoreBackup(state: State, userId: string, backup: Backup): RestoreResult {
  restoreProfile(state, userId, backup);
  const folders = restoreFolders(state, userId, backup);
  const tags = restoreTags(state, userId, backup);
  const result: RestoreResult = { added: 0, updated: 0, unchanged: 0, conflicts: [] };

  const versionIds = new Set(state.versions.map((v) => v.id));
  const addVersions = (wanted: (v: Backup["versions"][number]) => boolean) => {
    for (const v of backup.versions) {
      if (versionIds.has(v.id) || !wanted(v)) continue;
      versionIds.add(v.id);
      state.versions.push({ ...v, createdBy: v.createdBy === backup.userId ? userId : v.createdBy });
    }
  };

  for (const saved of backup.recipes) {
    const folder = folders.get(saved.folderId ?? "");
    const here = state.recipes.find((r) => r.id === saved.id);
    if (here && here.ownerId !== userId) throw new NotAllowedError("This recipe belongs to someone else");

    const ofRecipe = (v: { id: string; recipeId: string }) => v.recipeId === saved.id || v.id === saved.baseVersionId;
    const history = new Set(backup.versions.filter(ofRecipe).map((v) => v.id));
    const wasDeleted = !!here && here.deletedAt !== null;
    let recipe = here;

    if (!recipe) {
      addVersions(ofRecipe);
      recipe = { ...saved, ownerId: userId, folderId: folder?.id ?? null, deletedAt: null };
      state.recipes.push(recipe);
    } else {
      const ahead = recipe.headVersionId !== saved.headVersionId && history.has(recipe.headVersionId);
      const behind = versionIds.has(saved.headVersionId);
      // Checked before "ahead": an unedited fork's version is in both histories.
      if (ahead && !behind) {
        addVersions(ofRecipe);
        recipe.headVersionId = saved.headVersionId;
        recipe.updatedAt = saved.updatedAt;
        recipe.isCustomized = saved.isCustomized;
        if (!wasDeleted) result.updated++;
      } else if (!behind) {
        const head = state.versions.find((v) => v.id === recipe!.headVersionId);
        result.conflicts.push(head?.content.title ?? "");
      } else if (!wasDeleted) {
        result.unchanged++;
      }
      recipe.deletedAt = null;
      // A section that had been deleted comes back with its recipes in it.
      if (folder && recipe.folderId === null && (folder.isNew || wasDeleted)) recipe.folderId = folder.id;
    }
    if (!here || wasDeleted) result.added++;
    if (recipe.parentId) restoreChanges(state, recipe);

    for (const { tagId } of backup.recipeTags.filter((t) => t.recipeId === saved.id)) {
      const tag = tags.get(tagId);
      if (!tag || (here && !tag.isNew)) continue;
      if (!state.recipeTags.some((t) => t.recipeId === saved.id && t.tagId === tag.id)) {
        state.recipeTags.push({ recipeId: saved.id, tagId: tag.id });
      }
    }
  }
  return result;
}

/** Fills in only what's empty here. */
function restoreProfile(state: State, userId: string, { profile: saved }: Backup) {
  if (!saved) return;
  const here = profileIn(state, userId);
  const profile = {
    userId,
    name: here.name || saved.name,
    about: here.about || saved.about,
    photo: here.photo ?? saved.photo,
  };
  state.profiles = [...state.profiles.filter((p) => p.userId !== userId), profile];
}

/** Where each of the backup's folders or tags ended up here, by its id in the backup. */
type Placed = Map<string, { id: string; isNew: boolean }>;

/** One made separately in another browser, with the same name in the same place, counts as the same. */
function restoreFolders(state: State, userId: string, backup: Backup): Placed {
  const placed: Placed = new Map();
  const byId = new Map(backup.folders.map((f) => [f.id, f]));
  const waiting = new Set<string>();

  function place(id: string): string | null {
    const done = placed.get(id);
    if (done) return done.id;
    const saved = byId.get(id);
    if (!saved || waiting.has(id)) return null; // No such folder, or it's inside itself.
    waiting.add(id);
    const own = state.folders.filter((f) => f.ownerId === userId);
    const same = own.find((f) => f.id === id);
    const parentId = same || saved.parentId === null ? null : place(saved.parentId);
    const match =
      same ?? own.find((f) => f.parentId === parentId && normalizeText(f.name) === normalizeText(saved.name));
    if (!match) state.folders.push({ ...saved, ownerId: userId, parentId });
    placed.set(id, { id: match?.id ?? id, isNew: !match });
    return match?.id ?? id;
  }

  for (const folder of backup.folders) place(folder.id);
  return placed;
}

function restoreTags(state: State, userId: string, backup: Backup): Placed {
  const placed: Placed = new Map();
  for (const saved of backup.tags) {
    const own = state.tags.filter((t) => t.ownerId === userId);
    const match =
      own.find((t) => t.id === saved.id) ?? own.find((t) => normalizeText(t.name) === normalizeText(saved.name));
    if (!match) state.tags.push({ ...saved, ownerId: userId });
    placed.set(saved.id, { id: match?.id ?? saved.id, isNew: !match });
  }
  return placed;
}

/** A fork's change records follow from its versions, so backups leave them out. */
function restoreChanges(state: State, fork: State["recipes"][number]) {
  const content = (id: string | null) => state.versions.find((v) => v.id === id)!.content;
  const parentId = fork.parentId!;
  const changes = diffContent(content(fork.baseVersionId), content(fork.headVersionId));
  state.changes = state.changes.filter((c) => c.forkId !== fork.id);
  state.changes.push(...changes.map((c) => ({ ...c, forkId: fork.id, parentId })));
  state.statsQueue.push(parentId);
}
