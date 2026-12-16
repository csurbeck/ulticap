import { z } from "zod";
import {
  changeSchema,
  folderSchema,
  popularEditSchema,
  profileSchema,
  recipeSchema,
  recipeStatsSchema,
  tagSchema,
  versionSchema,
} from "../schema/entities.ts";

/** The part of the Web Storage API we need. `window.localStorage` fits as is. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function memoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
  };
}

/** One array per Postgres table. */
export const stateSchema = z.object({
  schemaVersion: z.literal(1),
  /** Added later, so what was saved before doesn't have it. In Postgres it's part of `users`. */
  profiles: z.array(profileSchema).default([]),
  recipes: z.array(recipeSchema),
  versions: z.array(versionSchema),
  folders: z.array(folderSchema),
  tags: z.array(tagSchema),
  recipeTags: z.array(z.object({ recipeId: z.string(), tagId: z.string() })),
  changes: z.array(changeSchema),
  stats: z.array(recipeStatsSchema),
  popularEdits: z.array(popularEditSchema),
  statsQueue: z.array(z.string()),
});
export type State = z.infer<typeof stateSchema>;

const emptyState = (): State => ({
  schemaVersion: 1,
  profiles: [],
  recipes: [],
  versions: [],
  folders: [],
  tags: [],
  recipeTags: [],
  changes: [],
  stats: [],
  popularEdits: [],
  statsQueue: [],
});

/**
 * Reads storage on every call, so two tabs see each other's saves and version conflicts are
 * caught. Fine for a prototype's worth of data; localStorage itself stops at about 5 MB.
 */
export class Store {
  readonly #storage: KeyValueStorage;
  readonly #key: string;

  constructor(storage: KeyValueStorage, key: string) {
    this.#storage = storage;
    this.#key = key;
  }

  read(): State {
    const saved = this.#storage.getItem(this.#key);
    return saved === null ? emptyState() : stateSchema.parse(JSON.parse(saved));
  }

  /** Writes only if `change` returns, so a failed operation leaves nothing half done. */
  update<T>(change: (state: State) => T): T {
    const state = this.read();
    const result = change(state);
    this.#storage.setItem(this.#key, JSON.stringify(stateSchema.parse(state)));
    return result;
  }
}
