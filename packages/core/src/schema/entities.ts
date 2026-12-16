import { z } from "zod";
import { contentSchema, idSchema, photoSchema, type Amount, type Ingredient, type Step } from "./content.ts";

const timestamp = z.string().datetime();

export const visibilitySchema = z.enum(["private", "link", "public"]);

export const sourceSchema = z.object({
  url: z.string().url(),
  siteName: z.string().trim().min(1),
  /** Null when the site names no author. */
  author: z.string().trim().min(1).nullable(),
});

export const recipeSchema = z
  .object({
    id: idSchema,
    ownerId: idSchema,
    origin: z.enum(["authored", "imported", "fork"]),
    visibility: visibilitySchema,
    shareToken: z.string().min(1).nullable(),
    /** Null means standalone. */
    folderId: idSchema.nullable(),
    /** For an unedited fork this is the parent's version. */
    headVersionId: idSchema,
    parentId: idSchema.nullable(),
    rootId: idSchema.nullable(),
    /** The parent version this fork was made from. Never changes. */
    baseVersionId: idSchema.nullable(),
    isCustomized: z.boolean(),
    source: sourceSchema.nullable(),
    publishedAt: timestamp.nullable(),
    /** When the author agreed to let others fork this recipe. */
    forksAllowedAt: timestamp.nullable(),
    createdAt: timestamp,
    updatedAt: timestamp,
    deletedAt: timestamp.nullable(),
  })
  // The same rules are CHECK constraints in 0001_core.sql.
  .refine((r) => r.visibility !== "public" || (r.origin === "authored" && r.forksAllowedAt !== null), {
    message: "only authored recipes that allow forking can be public",
  })
  .refine((r) => r.visibility !== "link" || r.shareToken !== null, {
    message: "link-shared recipes need a share token",
  })
  .refine((r) => (r.origin === "imported") === (r.source !== null), {
    message: "imported recipes, and only those, have a source",
  })
  .refine(
    (r) => [r.parentId, r.rootId, r.baseVersionId].every((id) => (id !== null) === (r.origin === "fork")),
    { message: "forks, and only forks, have a parent, root and base version" },
  )
  .refine((r) => !r.isCustomized || r.origin === "fork", { message: "only forks can be customized" });

export const versionSchema = z.object({
  id: idSchema,
  recipeId: idSchema,
  number: z.number().int().positive(),
  content: contentSchema,
  createdBy: idSchema,
  createdAt: timestamp,
});

export const folderSchema = z.object({
  id: idSchema,
  ownerId: idSchema,
  parentId: idSchema.nullable(),
  name: z.string().trim().min(1),
  position: z.number().int(),
});

export const tagSchema = z.object({ id: idSchema, ownerId: idSchema, name: z.string().trim().min(1) });

/** What a person says about themselves. All of it is optional, so it starts out empty. */
export const profileSchema = z.object({
  userId: idSchema,
  name: z.string().trim(),
  about: z.string().trim(),
  /** A reference to a stored file, as in a recipe's photos. */
  photo: photoSchema.shape.image.nullable(),
});

export const changeFieldSchema = z.enum(["amount", "item", "note", "text", "removed", "added"]);

/** A single field's value, or the whole block for "added" and "removed". */
export type ChangeValue = Amount | string | Ingredient | Step | null;
const changeValueSchema = z.custom<ChangeValue>((v) => v !== undefined);

export const changeSchema = z.object({
  forkId: idSchema,
  parentId: idSchema,
  blockId: idSchema,
  field: changeFieldSchema,
  fromValue: changeValueSchema,
  toValue: changeValueSchema,
  /** What the change applies to: the block id, or the normalized item or text for "added". */
  targetKey: z.string(),
  fromKey: z.string(),
  toKey: z.string(),
});

export const popularEditSchema = z.object({
  parentId: idSchema,
  targetKey: z.string(),
  /** Null for "added", because each fork gives its new block a different id. */
  blockId: idSchema.nullable(),
  field: changeFieldSchema,
  fromKey: z.string(),
  toKey: z.string(),
  fromValue: changeValueSchema,
  toValue: changeValueSchema,
  forkCount: z.number().int().positive(),
});

export const recipeStatsSchema = z.object({
  recipeId: idSchema,
  saveCount: z.number().int().nonnegative(),
  customizationCount: z.number().int().nonnegative(),
  refreshedAt: timestamp.nullable(),
});

export type Visibility = z.infer<typeof visibilitySchema>;
export type RecipeSource = z.infer<typeof sourceSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
export type RecipeVersion = z.infer<typeof versionSchema>;
export type Folder = z.infer<typeof folderSchema>;
export type Tag = z.infer<typeof tagSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type ChangeField = z.infer<typeof changeFieldSchema>;
export type RecipeChange = z.infer<typeof changeSchema>;
export type PopularEdit = z.infer<typeof popularEditSchema>;
export type RecipeStats = z.infer<typeof recipeStatsSchema>;
