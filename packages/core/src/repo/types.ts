import type { Backup, RestoreResult } from "./backup.ts";
import type { PopularEditsView } from "../domain/popular-edits.ts";
import type { RecipeContent } from "../schema/content.ts";
import type {
  Folder,
  Profile,
  Recipe,
  RecipeSource,
  RecipeStats,
  RecipeVersion,
  Tag,
} from "../schema/entities.ts";

export interface RecipeWithVersion {
  /** For anyone but the owner, folderId and shareToken are null. */
  recipe: Recipe;
  version: RecipeVersion;
}

export interface RecipeFilter {
  /** Null lists standalone recipes; leave out to list every folder. */
  folderId?: string | null;
  tagId?: string;
}

/** The first argument of every method is the acting user. */
export interface RecipeRepository {
  create(userId: string, content: RecipeContent): Promise<RecipeWithVersion>;
  /** Stores an already parsed recipe. Private, and never forkable. */
  import(userId: string, content: RecipeContent, source: RecipeSource): Promise<RecipeWithVersion>;

  get(userId: string, recipeId: string): Promise<RecipeWithVersion>;
  getByShareToken(shareToken: string): Promise<RecipeWithVersion>;
  /** The user's own recipes, most recently updated first. */
  list(userId: string, filter?: RecipeFilter): Promise<RecipeWithVersion[]>;

  /**
   * Saves content at 1x (see unscaleContent). Throws VersionConflictError if
   * `expectedVersionId` is no longer the head. Saving identical content does nothing.
   */
  save(
    userId: string,
    recipeId: string,
    input: { content: RecipeContent; expectedVersionId: string },
  ): Promise<RecipeWithVersion>;
  /** Oldest first. A fork's history starts with the version it was made from. */
  listVersions(userId: string, recipeId: string): Promise<RecipeVersion[]>;

  /** Makes an authored recipe public. The author must explicitly allow forking. */
  publish(userId: string, recipeId: string, consent: { allowForking: true }): Promise<Recipe>;
  /** Private or link-shared. On a public recipe this unpublishes it; existing forks are kept. */
  setVisibility(userId: string, recipeId: string, visibility: "private" | "link"): Promise<Recipe>;

  /** Creates a lazy fork, or returns the one the user already has. */
  addToCollection(userId: string, recipeId: string): Promise<RecipeWithVersion>;
  remove(userId: string, recipeId: string): Promise<void>;

  /** Filing a recipe isn't an edit, so this and setTags leave its updated date alone. */
  moveToFolder(userId: string, recipeId: string, folderId: string | null): Promise<Recipe>;
  setTags(userId: string, recipeId: string, tagIds: string[]): Promise<void>;
  listTags(userId: string, recipeId: string): Promise<Tag[]>;

  /** Precomputed, so both can lag until the next refresh. */
  getStats(userId: string, recipeId: string): Promise<RecipeStats>;
  getPopularEdits(userId: string, recipeId: string): Promise<PopularEditsView>;
}

export interface FolderRepository {
  create(userId: string, name: string, parentId?: string | null): Promise<Folder>;
  list(userId: string): Promise<Folder[]>;
  rename(userId: string, folderId: string, name: string): Promise<Folder>;
  move(userId: string, folderId: string, parentId: string | null): Promise<Folder>;
  /** Its recipes become standalone and its subfolders move to the top level. */
  remove(userId: string, folderId: string): Promise<void>;
}

export interface TagRepository {
  /** Returns the existing tag if the user has one with this name, ignoring case. */
  create(userId: string, name: string): Promise<Tag>;
  list(userId: string): Promise<Tag[]>;
  /** Which of the user's recipes have which tags, so a list of recipes needs only one call. */
  listAssignments(userId: string): Promise<{ recipeId: string; tagId: string }[]>;
  /** Throws NotAllowedError if the user has another tag with this name, ignoring case. */
  rename(userId: string, tagId: string, name: string): Promise<Tag>;
  remove(userId: string, tagId: string): Promise<void>;
}

export interface ProfileRepository {
  /** Empty if they haven't filled anything in. */
  get(userId: string): Promise<Profile>;
  /** Changes only what's given. */
  save(userId: string, changes: Partial<Omit<Profile, "userId">>): Promise<Profile>;
}

export interface BackupRepository {
  take(userId: string): Promise<Backup>;
  /** Adds what's missing and never takes anything away. All of it is saved, or none. */
  restore(userId: string, backup: Backup): Promise<RestoreResult>;
}

/** Background work, not a user action. A server runs process_stats_queue() instead. */
export interface StatsRefresher {
  /** Recomputes every queued recipe and returns how many there were. */
  refresh(): Promise<number>;
}

export interface Repositories {
  recipes: RecipeRepository;
  folders: FolderRepository;
  tags: TagRepository;
  profiles: ProfileRepository;
  backups: BackupRepository;
  stats: StatsRefresher;
}
