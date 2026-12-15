import { z } from "zod";
import type { RecipeContent } from "../schema/content.ts";
import type { ChangeField, ChangeValue, PopularEdit, RecipeChange } from "../schema/entities.ts";
import { addedIngredientKey, addedStepKey, fieldKey } from "./diff.ts";

export const popularEditConfigSchema = z.object({
  /** An edit appears once this many forks made it. */
  perEditMinForks: z.number().int().positive().default(10),
  /** At this many saves, every edit appears, down to the privacy floor. */
  fullUnlockForks: z.number().int().positive().default(1000),
  /** Never shown below this. Forks are private, and a one-off note could be personal. */
  privacyFloor: z.number().int().positive().default(5),
});
export type PopularEditConfig = z.infer<typeof popularEditConfigSchema>;
export const defaultPopularEditConfig: PopularEditConfig = popularEditConfigSchema.parse({});

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function groupBy<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return [...groups.values()];
}

const countForks = (changes: RecipeChange[]) => new Set(changes.map((c) => c.forkId)).size;

/**
 * Groups identical changes and counts forks. Pass only changes from one recipe's live direct
 * children. Mirrors refresh_popular_edits() in 0002_popular_edits.sql; a test checks they agree.
 */
export function aggregateChanges(changes: RecipeChange[]): PopularEdit[] {
  // Added rows group by item alone, and then report the most common amount.
  const groups = groupBy(changes, (c) =>
    JSON.stringify([c.targetKey, c.field, c.fromKey, c.field === "added" ? "" : c.toKey]),
  );
  return groups.map((group) => {
    const variants = groupBy(group, (c) => c.toKey);
    variants.sort((a, b) => countForks(b) - countForks(a) || compare(a[0]!.toKey, b[0]!.toKey));
    const [example] = variants[0]!.sort(
      (a, b) => compare(a.forkId, b.forkId) || compare(a.blockId, b.blockId),
    );
    const { parentId, targetKey, blockId, field, fromKey, toKey, fromValue, toValue } = example!;
    return {
      parentId,
      targetKey,
      blockId: field === "added" ? null : blockId,
      field,
      fromKey,
      toKey,
      fromValue,
      toValue,
      forkCount: countForks(group),
    };
  });
}

/** False once the original has moved on, so the edit no longer describes a change to it. */
export function isCurrent(edit: PopularEdit, current: RecipeContent): boolean {
  if (edit.field === "added") {
    return (
      !current.ingredients.some((row) => addedIngredientKey(row) === edit.targetKey) &&
      !current.steps.some((step) => addedStepKey(step) === edit.targetKey)
    );
  }
  const block = [...current.ingredients, ...current.steps].find((b) => b.id === edit.blockId);
  if (!block) return false;
  return edit.field === "removed" || fieldKey(block, edit.field) === edit.fromKey;
}

export interface PopularEditOption {
  toValue: ChangeValue;
  forkCount: number;
}

export interface PopularEditTarget {
  /** Null for a row that forks added. */
  blockId: string | null;
  targetKey: string;
  /** Competing values for a field are options, most common first. */
  edits: { field: ChangeField; fromValue: ChangeValue; options: PopularEditOption[] }[];
}

export interface PopularEditsView {
  fullyUnlocked: boolean;
  /** The fork count an edit currently needs in order to appear. */
  minForks: number;
  targets: PopularEditTarget[];
}

/** Applies thresholds to precomputed edits. Cheap enough to run on each page view. */
export function selectPopularEdits(
  edits: PopularEdit[],
  saveCount: number,
  current: RecipeContent,
  config: PopularEditConfig = defaultPopularEditConfig,
): PopularEditsView {
  const fullyUnlocked = saveCount >= config.fullUnlockForks;
  const minForks = fullyUnlocked
    ? config.privacyFloor
    : Math.max(config.perEditMinForks, config.privacyFloor);

  const visible = edits
    .filter((e) => e.forkCount >= minForks && isCurrent(e, current))
    .sort(
      (a, b) =>
        b.forkCount - a.forkCount ||
        compare(a.targetKey, b.targetKey) ||
        compare(a.field, b.field) ||
        compare(a.toKey, b.toKey),
    );

  // Groups keep the sorted order, so the most popular target, field and option come first.
  const targets = groupBy(visible, (e) => e.targetKey).map((target) => ({
    blockId: target[0]!.blockId,
    targetKey: target[0]!.targetKey,
    edits: groupBy(target, (e) => e.field).map((options) => ({
      field: options[0]!.field,
      fromValue: options[0]!.fromValue,
      options: options.map(({ toValue, forkCount }) => ({ toValue, forkCount })),
    })),
  }));
  return { fullyUnlocked, minForks, targets };
}
