import type { Ingredient, RecipeContent, Step } from "../schema/content.ts";
import type { ChangeField, RecipeChange } from "../schema/entities.ts";
import { amountKey } from "./amount.ts";
import { normalizeText } from "./normalize.ts";

export type ContentChange = Omit<RecipeChange, "forkId" | "parentId">;

export const addedIngredientKey = (row: Ingredient) => `ingredient:${normalizeText(row.item)}`;
export const addedStepKey = (step: Step) => `step:${normalizeText(step.text)}`;

/** Comparison key for one field of a block, or null if that kind of block has no such field. */
export function fieldKey(block: Ingredient | Step, field: ChangeField): string | null {
  if ("text" in block) return field === "text" ? normalizeText(block.text) : null;
  if (field === "amount") return amountKey(block.amount);
  if (field === "item" || field === "note") return normalizeText(block[field]);
  return null;
}

/**
 * Net difference between two versions, matched by block id. Title, yield, time, photos,
 * equipment, order and sections are versioned but are not changes (open question 7 in the design doc).
 */
export function diffContent(base: RecipeContent, head: RecipeContent): ContentChange[] {
  return [
    ...diffBlocks<Ingredient>(base.ingredients, head.ingredients, ["amount", "item", "note"], (row) => ({
      targetKey: addedIngredientKey(row),
      toKey: amountKey(row.amount),
    })),
    ...diffBlocks<Step>(base.steps, head.steps, ["text"], (step) => ({
      targetKey: addedStepKey(step),
      toKey: "",
    })),
  ];
}

function diffBlocks<B extends Ingredient | Step>(
  base: B[],
  head: B[],
  fields: (keyof B & ChangeField)[],
  describeAdded: (block: B) => { targetKey: string; toKey: string },
): ContentChange[] {
  const changes: ContentChange[] = [];
  const baseById = new Map(base.map((b) => [b.id, b]));
  const headIds = new Set(head.map((b) => b.id));

  for (const before of base) {
    if (headIds.has(before.id)) continue;
    changes.push({
      blockId: before.id,
      field: "removed",
      fromValue: before,
      toValue: null,
      targetKey: before.id,
      fromKey: "",
      toKey: "",
    });
  }

  for (const after of head) {
    const before = baseById.get(after.id);
    if (!before) {
      const added = describeAdded(after);
      changes.push({ blockId: after.id, field: "added", fromValue: null, toValue: after, fromKey: "", ...added });
      continue;
    }
    for (const field of fields) {
      const fromKey = fieldKey(before, field)!;
      const toKey = fieldKey(after, field)!;
      if (fromKey === toKey) continue;
      changes.push({
        blockId: after.id,
        field,
        fromValue: before[field] as ContentChange["fromValue"],
        toValue: after[field] as ContentChange["toValue"],
        targetKey: after.id,
        fromKey,
        toKey,
      });
    }
  }
  return changes;
}
