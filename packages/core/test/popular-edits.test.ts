import { describe, expect, it } from "vitest";
import { measured, newFork, type Recipe } from "../src/index.ts";
import { addRow, editRow, removeRow, row, setup } from "./helpers.ts";

const config = { perEditMinForks: 4, fullUnlockForks: 10, privacyFloor: 2 };
const butter = (grams: number) => editRow("butter", { amount: measured(grams, "g") });

async function published(overrides = {}) {
  const app = setup({ ...config, ...overrides });
  const original = await app.publishSeed();
  const id = original.recipe.id;
  const view = async () => {
    await app.stats.refresh();
    return app.recipes.getPopularEdits(app.author, id);
  };
  return { app, original, id, view };
}

describe("thresholds", () => {
  it("shows an edit only once enough forks made it", async () => {
    const { app, id, view } = await published();
    await app.forkMany(id, 3, butter(80));
    expect(await view()).toEqual({ fullyUnlocked: false, minForks: 4, targets: [] });
    await app.forkMany(id, 1, butter(80));
    expect((await view()).targets).toMatchObject([
      { edits: [{ field: "amount", options: [{ toValue: measured(80, "g"), forkCount: 4 }] }] },
    ]);
  });

  it("unlocks everything above the privacy floor at the full threshold", async () => {
    const { app, id, view } = await published();
    await app.forkMany(id, 2, butter(80));
    await app.forkMany(id, 1, removeRow("honey"));
    await app.forkMany(id, 6); // 9 saves, unedited forks included
    expect(await view()).toMatchObject({ fullyUnlocked: false, targets: [] });
    await app.forkMany(id, 1);
    const unlocked = await view();
    expect(unlocked).toMatchObject({ fullyUnlocked: true, minForks: 2 });
    expect(unlocked.targets).toHaveLength(1); // the single honey edit stays hidden
  });

  it("never goes below the privacy floor", async () => {
    const { app, id, view } = await published({ perEditMinForks: 1, privacyFloor: 3 });
    await app.forkMany(id, 2, butter(80));
    expect((await view()).targets).toEqual([]);
  });
});

describe("aggregation", () => {
  it("lists competing edits to a row, most common first", async () => {
    const { app, original, id, view } = await published();
    await app.forkMany(id, 4, butter(30));
    await app.forkMany(id, 6, butter(80));
    await app.forkMany(id, 5, removeRow("butter"));
    expect((await view()).targets).toMatchObject([
      {
        blockId: row(original.version.content, "butter").id,
        edits: [
          {
            field: "amount",
            options: [
              { toValue: measured(80, "g"), forkCount: 6 },
              { toValue: measured(30, "g"), forkCount: 4 },
            ],
          },
          { field: "removed", options: [{ forkCount: 5 }] },
        ],
      },
    ]);
  });

  it("counts different spellings of the same edit together", async () => {
    const { app, id, view } = await published();
    await app.forkMany(id, 2, editRow("cinnamon", { amount: measured(1, "tbsp") }));
    await app.forkMany(id, 2, editRow("cinnamon", { amount: measured(3, "teaspoons") }));
    expect((await view()).targets[0]!.edits[0]!.options).toMatchObject([{ forkCount: 4 }]);
  });

  it("matches the same added ingredient and shows its most common amount", async () => {
    const { app, id, view } = await published();
    const vanilla = (tsp: number, item = "vanilla") => addRow(app.newId, { item, amount: measured(tsp, "tsp") });
    await app.forkMany(id, 1, vanilla(2));
    await app.forkMany(id, 3, vanilla(1, "Vanilla"));
    expect((await view()).targets).toMatchObject([
      {
        blockId: null,
        edits: [{ field: "added", options: [{ toValue: { amount: measured(1, "tsp") }, forkCount: 4 }] }],
      },
    ]);
  });

  it("hides edits once the original changes that value", async () => {
    const { app, original, id, view } = await published();
    await app.forkMany(id, 4, butter(80));
    await app.forkMany(id, 4, removeRow("honey"));
    expect((await view()).targets).toHaveLength(2);
    await app.recipes.save(app.author, id, {
      content: butter(80)(original.version.content),
      expectedVersionId: original.version.id,
    });
    expect((await view()).targets).toMatchObject([{ edits: [{ field: "removed" }] }]);
  });

  it("counts saves and customizations, and withdraws removed forks", async () => {
    const { app, id, view } = await published();
    const [first] = await app.forkMany(id, 4, butter(80));
    await app.forkMany(id, 2);
    expect((await view()).targets).toHaveLength(1);
    expect(await app.recipes.getStats(app.author, id)).toMatchObject({ saveCount: 6, customizationCount: 4 });
    await app.recipes.remove(first!.userId, first!.recipe.id);
    expect((await view()).targets).toEqual([]);
    expect(await app.recipes.getStats(app.author, id)).toMatchObject({ saveCount: 5, customizationCount: 3 });
  });

  it("counts direct children only", async () => {
    const { app, id, view } = await published();
    const [child] = await app.forkMany(id, 4, butter(80));
    // Forks can't be published yet (open question 1), so write the grandchild directly.
    const state = JSON.parse(app.storage.getItem("ulticap")!);
    const grandchild: Recipe = newFork(child!.recipe, app.newId(), app.newId(), child!.recipe.createdAt);
    expect(grandchild).toMatchObject({ parentId: child!.recipe.id, rootId: id });
    const change = state.changes[0];
    state.recipes.push({ ...grandchild, isCustomized: true });
    state.changes.push({ ...change, forkId: grandchild.id, parentId: child!.recipe.id });
    state.statsQueue.push(id, child!.recipe.id);
    app.storage.setItem("ulticap", JSON.stringify(state));

    expect((await view()).targets[0]!.edits[0]!.options[0]!.forkCount).toBe(4);
    expect(await app.recipes.getStats(app.author, id)).toMatchObject({ saveCount: 4 });
  });
});
