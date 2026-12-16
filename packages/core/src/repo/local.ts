import { diffContent } from "../domain/diff.ts";
import { canFork, newFork } from "../domain/fork.ts";
import { normalizeText } from "../domain/normalize.ts";
import {
  aggregateChanges,
  defaultPopularEditConfig,
  selectPopularEdits,
  type PopularEditConfig,
} from "../domain/popular-edits.ts";
import { contentSchema, type RecipeContent } from "../schema/content.ts";
import {
  folderSchema,
  profileSchema,
  sourceSchema,
  tagSchema,
  type Folder,
  type Recipe,
  type RecipeSource,
  type RecipeVersion,
  type Tag,
} from "../schema/entities.ts";
import { profileIn, restoreBackup, takeBackup } from "./backup.ts";
import { NotAllowedError, NotFoundError, VersionConflictError } from "./errors.ts";
import { Store, type KeyValueStorage, type State } from "./store.ts";
import type { Repositories, RecipeWithVersion } from "./types.ts";

export interface LocalRepositoryOptions {
  /** `window.localStorage`, or memoryStorage() for tests. */
  storage: KeyValueStorage;
  /** Must return UUIDs, for example `() => crypto.randomUUID()`. */
  newId: () => string;
  now?: () => Date;
  storageKey?: string;
  popularEdits?: PopularEditConfig;
}

/** Repositories for the prototype, which has no backend. */
export function createLocalRepositories(options: LocalRepositoryOptions): Repositories {
  const { newId, popularEdits: config = defaultPopularEditConfig } = options;
  const store = new Store(options.storage, options.storageKey ?? "ulticap");
  const now = () => (options.now?.() ?? new Date()).toISOString();

  function addVersion(state: State, recipeId: string, userId: string, content: RecipeContent) {
    const version: RecipeVersion = {
      id: newId(),
      recipeId,
      number: state.versions.filter((v) => v.recipeId === recipeId).length + 1,
      content,
      createdBy: userId,
      createdAt: now(),
    };
    state.versions.push(version);
    return version;
  }

  function insertOriginal(userId: string, input: RecipeContent, source: RecipeSource | null) {
    const content = contentSchema.parse(input);
    return store.update((state): RecipeWithVersion => {
      const id = newId();
      const version = addVersion(state, id, userId, content);
      const recipe: Recipe = {
        id,
        ownerId: userId,
        origin: source ? "imported" : "authored",
        visibility: "private",
        shareToken: null,
        folderId: null,
        headVersionId: version.id,
        parentId: null,
        rootId: null,
        baseVersionId: null,
        isCustomized: false,
        source,
        publishedAt: null,
        forksAllowedAt: null,
        createdAt: version.createdAt,
        updatedAt: version.createdAt,
        deletedAt: null,
      };
      state.recipes.push(recipe);
      return { recipe, version };
    });
  }

  function updateOwned(userId: string, recipeId: string, change: (recipe: Recipe, state: State) => void) {
    return store.update((state) => {
      const recipe = ownedRecipe(state, userId, recipeId);
      change(recipe, state);
      recipe.updatedAt = now();
      return recipe;
    });
  }

  return {
    recipes: {
      async create(userId, content) {
        return insertOriginal(userId, content, null);
      },

      async import(userId, content, source) {
        return insertOriginal(userId, content, sourceSchema.parse(source));
      },

      async get(userId, recipeId) {
        const state = store.read();
        return viewFor(state, userId, readableRecipe(state, userId, recipeId));
      },

      async getByShareToken(shareToken) {
        const state = store.read();
        const recipe = state.recipes.find(
          (r) => r.shareToken === shareToken && r.visibility === "link" && r.deletedAt === null,
        );
        if (!recipe) throw new NotFoundError("Recipe not found");
        return viewFor(state, null, recipe);
      },

      async list(userId, filter = {}) {
        const state = store.read();
        const tagged =
          filter.tagId &&
          new Set(state.recipeTags.filter((t) => t.tagId === filter.tagId).map((t) => t.recipeId));
        return state.recipes
          .filter((r) => r.ownerId === userId && r.deletedAt === null)
          .filter((r) => filter.folderId === undefined || r.folderId === filter.folderId)
          .filter((r) => !tagged || tagged.has(r.id))
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
          .map((r) => viewFor(state, userId, r));
      },

      async save(userId, recipeId, input) {
        const content = contentSchema.parse(input.content);
        return store.update((state) => {
          const recipe = ownedRecipe(state, userId, recipeId);
          if (recipe.headVersionId !== input.expectedVersionId) {
            throw new VersionConflictError(recipe.headVersionId);
          }
          const head = versionById(state, recipe.headVersionId);
          // Both sides came out of contentSchema, so their keys are in the same order.
          if (JSON.stringify(head.content) === JSON.stringify(content)) return { recipe, version: head };

          const version = addVersion(state, recipe.id, userId, content);
          recipe.headVersionId = version.id;
          recipe.updatedAt = version.createdAt;

          if (recipe.parentId && recipe.baseVersionId) {
            const { parentId } = recipe;
            const base = versionById(state, recipe.baseVersionId);
            const changes = diffContent(base.content, content);
            state.changes = state.changes.filter((c) => c.forkId !== recipe.id);
            state.changes.push(...changes.map((c) => ({ ...c, forkId: recipe.id, parentId })));
            recipe.isCustomized = changes.length > 0;
            state.statsQueue.push(parentId);
          }
          return { recipe, version };
        });
      },

      async listVersions(userId, recipeId) {
        const state = store.read();
        const recipe = ownedRecipe(state, userId, recipeId);
        const own = state.versions
          .filter((v) => v.recipeId === recipe.id)
          .sort((a, b) => a.number - b.number);
        return recipe.baseVersionId ? [versionById(state, recipe.baseVersionId), ...own] : own;
      },

      async publish(userId, recipeId, consent) {
        return updateOwned(userId, recipeId, (recipe) => {
          if (recipe.origin !== "authored") {
            throw new NotAllowedError("Only recipes you authored can be published");
          }
          if (consent.allowForking !== true) {
            throw new NotAllowedError("Publishing requires allowing others to fork the recipe");
          }
          recipe.visibility = "public";
          recipe.publishedAt = recipe.forksAllowedAt = now();
        });
      },

      async setVisibility(userId, recipeId, visibility) {
        return updateOwned(userId, recipeId, (recipe) => {
          recipe.visibility = visibility;
          // A new token each time, so going private permanently kills old links.
          recipe.shareToken = visibility === "link" ? (recipe.shareToken ?? newId()) : null;
        });
      },

      async addToCollection(userId, recipeId) {
        return store.update((state) => {
          const parent = readableRecipe(state, userId, recipeId);
          const existing = state.recipes.find(
            (r) => r.parentId === parent.id && r.ownerId === userId && r.deletedAt === null,
          );
          if (existing) return viewFor(state, userId, existing);
          if (!canFork(parent, userId)) throw new NotAllowedError("This recipe can't be forked");
          const fork = newFork(parent, userId, newId(), now());
          state.recipes.push(fork);
          state.statsQueue.push(parent.id);
          return viewFor(state, userId, fork);
        });
      },

      async remove(userId, recipeId) {
        updateOwned(userId, recipeId, (recipe, state) => {
          recipe.deletedAt = now();
          if (recipe.parentId) state.statsQueue.push(recipe.parentId);
        });
      },

      async moveToFolder(userId, recipeId, folderId) {
        return store.update((state) => {
          const recipe = ownedRecipe(state, userId, recipeId);
          if (folderId !== null) ownedFolder(state, userId, folderId);
          recipe.folderId = folderId;
          return recipe;
        });
      },

      async setTags(userId, recipeId, tagIds) {
        store.update((state) => {
          ownedRecipe(state, userId, recipeId);
          for (const id of tagIds) ownedTag(state, userId, id);
          state.recipeTags = state.recipeTags.filter((t) => t.recipeId !== recipeId);
          state.recipeTags.push(...[...new Set(tagIds)].map((tagId) => ({ recipeId, tagId })));
        });
      },

      async listTags(userId, recipeId) {
        const state = store.read();
        ownedRecipe(state, userId, recipeId);
        const ids = new Set(state.recipeTags.filter((t) => t.recipeId === recipeId).map((t) => t.tagId));
        return state.tags.filter((t) => ids.has(t.id));
      },

      async getStats(userId, recipeId) {
        const state = store.read();
        return statsFor(state, readableRecipe(state, userId, recipeId).id);
      },

      async getPopularEdits(userId, recipeId) {
        const state = store.read();
        const recipe = readableRecipe(state, userId, recipeId);
        return selectPopularEdits(
          state.popularEdits.filter((e) => e.parentId === recipe.id),
          statsFor(state, recipe.id).saveCount,
          versionById(state, recipe.headVersionId).content,
          config,
        );
      },
    },

    folders: {
      async create(userId, name, parentId = null) {
        return store.update((state) => {
          if (parentId !== null) ownedFolder(state, userId, parentId);
          const position = state.folders.filter(
            (f) => f.ownerId === userId && f.parentId === parentId,
          ).length;
          const folder = folderSchema.parse({ id: newId(), ownerId: userId, parentId, name, position });
          state.folders.push(folder);
          return folder;
        });
      },

      async list(userId) {
        return store
          .read()
          .folders.filter((f) => f.ownerId === userId)
          .sort((a, b) => a.position - b.position);
      },

      async rename(userId, folderId, name) {
        return store.update((state) => {
          const folder = ownedFolder(state, userId, folderId);
          folder.name = folderSchema.shape.name.parse(name);
          return folder;
        });
      },

      async move(userId, folderId, parentId) {
        return store.update((state) => {
          const folder = ownedFolder(state, userId, folderId);
          for (let id = parentId; id !== null; id = ownedFolder(state, userId, id).parentId) {
            if (id === folderId) throw new NotAllowedError("A folder can't be moved inside itself");
          }
          folder.parentId = parentId;
          return folder;
        });
      },

      async remove(userId, folderId) {
        store.update((state) => {
          ownedFolder(state, userId, folderId);
          state.folders = state.folders.filter((f) => f.id !== folderId);
          for (const f of state.folders) if (f.parentId === folderId) f.parentId = null;
          for (const r of state.recipes) if (r.folderId === folderId) r.folderId = null;
        });
      },
    },

    tags: {
      async create(userId, name) {
        return store.update((state) => {
          const existing = state.tags.find(
            (t) => t.ownerId === userId && normalizeText(t.name) === normalizeText(name),
          );
          if (existing) return existing;
          const tag = tagSchema.parse({ id: newId(), ownerId: userId, name });
          state.tags.push(tag);
          return tag;
        });
      },

      async list(userId) {
        return store.read().tags.filter((t) => t.ownerId === userId);
      },

      async listAssignments(userId) {
        const state = store.read();
        const own = new Set(state.tags.filter((t) => t.ownerId === userId).map((t) => t.id));
        return state.recipeTags.filter((t) => own.has(t.tagId));
      },

      async rename(userId, tagId, name) {
        return store.update((state) => {
          const tag = ownedTag(state, userId, tagId);
          const taken = state.tags.some(
            (t) => t.id !== tagId && t.ownerId === userId && normalizeText(t.name) === normalizeText(name),
          );
          if (taken) throw new NotAllowedError("Another tag already has this name");
          tag.name = tagSchema.shape.name.parse(name);
          return tag;
        });
      },

      async remove(userId, tagId) {
        store.update((state) => {
          ownedTag(state, userId, tagId);
          state.tags = state.tags.filter((t) => t.id !== tagId);
          state.recipeTags = state.recipeTags.filter((t) => t.tagId !== tagId);
        });
      },
    },

    profiles: {
      async get(userId) {
        return profileIn(store.read(), userId);
      },

      async save(userId, changes) {
        return store.update((state) => {
          const profile = profileSchema.parse({ ...profileIn(state, userId), ...changes, userId });
          state.profiles = [...state.profiles.filter((p) => p.userId !== userId), profile];
          return profile;
        });
      },
    },

    backups: {
      async take(userId) {
        return takeBackup(store.read(), userId, now());
      },

      async restore(userId, backup) {
        return store.update((state) => restoreBackup(state, userId, backup));
      },
    },

    stats: {
      async refresh() {
        return store.update((state) => {
          const queued = new Set(state.statsQueue);
          state.statsQueue = [];
          for (const recipeId of queued) {
            const forks = state.recipes.filter((r) => r.parentId === recipeId && r.deletedAt === null);
            const forkIds = new Set(forks.map((f) => f.id));
            state.stats = state.stats.filter((s) => s.recipeId !== recipeId);
            state.stats.push({
              recipeId,
              saveCount: forks.length,
              customizationCount: forks.filter((f) => f.isCustomized).length,
              refreshedAt: now(),
            });
            state.popularEdits = state.popularEdits.filter((e) => e.parentId !== recipeId);
            state.popularEdits.push(
              ...aggregateChanges(state.changes.filter((c) => forkIds.has(c.forkId))),
            );
          }
          return queued.size;
        });
      },
    },
  };
}

function ownedRecipe(state: State, userId: string, recipeId: string): Recipe {
  const recipe = state.recipes.find(
    (r) => r.id === recipeId && r.ownerId === userId && r.deletedAt === null,
  );
  if (!recipe) throw new NotFoundError("Recipe not found");
  return recipe;
}

function readableRecipe(state: State, userId: string, recipeId: string): Recipe {
  const recipe = state.recipes.find(
    (r) =>
      r.id === recipeId && r.deletedAt === null && (r.ownerId === userId || r.visibility === "public"),
  );
  if (!recipe) throw new NotFoundError("Recipe not found");
  return recipe;
}

function viewFor(state: State, userId: string | null, recipe: Recipe): RecipeWithVersion {
  const version = versionById(state, recipe.headVersionId);
  if (recipe.ownerId === userId) return { recipe, version };
  return { recipe: { ...recipe, folderId: null, shareToken: null }, version };
}

function versionById(state: State, id: string): RecipeVersion {
  const version = state.versions.find((v) => v.id === id);
  if (!version) throw new NotFoundError("Version not found");
  return version;
}

function ownedFolder(state: State, userId: string, id: string): Folder {
  const folder = state.folders.find((f) => f.id === id && f.ownerId === userId);
  if (!folder) throw new NotFoundError("Folder not found");
  return folder;
}

function ownedTag(state: State, userId: string, id: string): Tag {
  const tag = state.tags.find((t) => t.id === id && t.ownerId === userId);
  if (!tag) throw new NotFoundError("Tag not found");
  return tag;
}

function statsFor(state: State, recipeId: string) {
  return (
    state.stats.find((s) => s.recipeId === recipeId) ?? {
      recipeId,
      saveCount: 0,
      customizationCount: 0,
      refreshedAt: null,
    }
  );
}
