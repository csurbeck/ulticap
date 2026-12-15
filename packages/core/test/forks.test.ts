import { describe, expect, it } from "vitest";
import {
  cinnamonTwists,
  measured,
  NotAllowedError,
  NotFoundError,
  VersionConflictError,
  type RecipeContent,
} from "../src/index.ts";
import { addRow, editRow, removeRow, row, setup } from "./helpers.ts";

const source = { url: "https://example.com/twists", siteName: "Example", author: null };

function changesIn(app: ReturnType<typeof setup>) {
  return JSON.parse(app.storage.getItem("ulticap")!).changes;
}

async function forkAndSaver() {
  const app = setup();
  const original = await app.publishSeed();
  const userId = app.newId();
  const fork = await app.recipes.addToCollection(userId, original.recipe.id);
  let head = fork;
  const save = async (edit: (c: RecipeContent) => RecipeContent) => {
    head = await app.recipes.save(userId, fork.recipe.id, {
      content: edit(head.version.content),
      expectedVersionId: head.version.id,
    });
    return head;
  };
  return { app, original, userId, fork, save };
}

describe("lazy forks", () => {
  it("points at the parent's version until edited", async () => {
    const { app, original, userId, fork } = await forkAndSaver();
    expect(fork.recipe).toMatchObject({
      origin: "fork",
      visibility: "private",
      parentId: original.recipe.id,
      rootId: original.recipe.id,
      headVersionId: original.version.id,
      baseVersionId: original.version.id,
      isCustomized: false,
    });
    expect(await app.recipes.listVersions(userId, fork.recipe.id)).toEqual([original.version]);
    await app.stats.refresh();
    expect(await app.recipes.getStats(userId, original.recipe.id)).toMatchObject({
      saveCount: 1,
      customizationCount: 0,
    });
  });

  it("creates no version when nothing changed", async () => {
    const { original, save } = await forkAndSaver();
    expect((await save((c) => c)).version.id).toBe(original.version.id);
  });

  it("gets its own version on first edit and leaves the original alone", async () => {
    const { app, original, save } = await forkAndSaver();
    const saved = await save(editRow("butter", { amount: measured(80, "g") }));
    expect(saved.version).toMatchObject({ recipeId: saved.recipe.id, number: 1 });
    expect(saved.recipe.isCustomized).toBe(true);
    const after = await app.recipes.get(app.author, original.recipe.id);
    expect(after.version).toEqual(original.version);
  });

  it("returns the existing fork when added twice", async () => {
    const { app, original, userId, fork } = await forkAndSaver();
    const again = await app.recipes.addToCollection(userId, original.recipe.id);
    expect(again.recipe.id).toBe(fork.recipe.id);
  });

  it("keeps the version it was made from when the original changes", async () => {
    const { app, original, userId, fork } = await forkAndSaver();
    await app.recipes.save(app.author, original.recipe.id, {
      content: removeRow("honey")(original.version.content),
      expectedVersionId: original.version.id,
    });
    expect((await app.recipes.get(userId, fork.recipe.id)).version).toEqual(original.version);
  });
});

describe("who can fork and publish", () => {
  it("refuses private, imported and own recipes", async () => {
    const app = setup();
    const other = app.newId();
    const draft = await app.recipes.create(app.author, cinnamonTwists(app.newId));
    const imported = await app.recipes.import(app.author, cinnamonTwists(app.newId), source);
    const published = await app.publishSeed();
    expect(imported.recipe).toMatchObject({ origin: "imported", visibility: "private", source });
    await expect(app.recipes.addToCollection(other, draft.recipe.id)).rejects.toThrow(NotFoundError);
    await expect(app.recipes.addToCollection(other, imported.recipe.id)).rejects.toThrow(NotFoundError);
    await expect(app.recipes.addToCollection(app.author, published.recipe.id)).rejects.toThrow(NotAllowedError);
  });

  it("records consent when publishing, and only for authored recipes", async () => {
    const { app, original, userId, fork } = await forkAndSaver();
    expect(original.recipe.forksAllowedAt).not.toBeNull();
    const imported = await app.recipes.import(app.author, cinnamonTwists(app.newId), source);
    for (const [user, id] of [[app.author, imported.recipe.id], [userId, fork.recipe.id]] as const) {
      await expect(app.recipes.publish(user, id, { allowForking: true })).rejects.toThrow(NotAllowedError);
    }
  });

  it("shares by link, and revokes the link when made private", async () => {
    const app = setup();
    const { recipe } = await app.recipes.create(app.author, cinnamonTwists(app.newId));
    const { shareToken } = await app.recipes.setVisibility(app.author, recipe.id, "link");
    const shared = await app.recipes.getByShareToken(shareToken!);
    expect(shared.recipe).toMatchObject({ id: recipe.id, shareToken: null });
    await app.recipes.setVisibility(app.author, recipe.id, "private");
    await expect(app.recipes.getByShareToken(shareToken!)).rejects.toThrow(NotFoundError);
  });
});

describe("change records", () => {
  it("records nothing for equivalent values", async () => {
    const { app, save } = await forkAndSaver();
    const saved = await save((c) =>
      editRow("cinnamon", { amount: measured(2, "teaspoons"), item: " Cinnamon" })(c),
    );
    expect(saved.version.number).toBe(1);
    expect(saved.recipe.isCustomized).toBe(false);
    expect(changesIn(app)).toEqual([]);
  });

  it("records each changed field by the inherited block id", async () => {
    const { app, original, fork, save } = await forkAndSaver();
    await save(editRow("butter", { amount: measured(80, "g"), item: "ghee" }));
    const common = {
      forkId: fork.recipe.id,
      parentId: original.recipe.id,
      blockId: row(original.version.content, "butter").id,
    };
    expect(changesIn(app)).toMatchObject([
      { ...common, field: "amount", fromValue: measured(50, "g"), toValue: measured(80, "g") },
      { ...common, field: "item", fromValue: "butter", toValue: "ghee" },
    ]);
  });

  it("records a step edit", async () => {
    const { app, save } = await forkAndSaver();
    await save((c) => ({ ...c, steps: c.steps.map((s, i) => (i === 4 ? { ...s, text: "Bake." } : s)) }));
    expect(changesIn(app)).toMatchObject([{ field: "text", toValue: "Bake." }]);
  });

  it("tells deleting and re-adding a row apart from changing it", async () => {
    const { app, save } = await forkAndSaver();
    await save((c) => addRow(app.newId, { item: "butter", amount: measured(80, "g") })(removeRow("butter")(c)));
    expect(changesIn(app).map((c: { field: string }) => c.field)).toEqual(["removed", "added"]);
  });

  it("keeps the net difference, so undoing an edit clears it", async () => {
    const { app, save } = await forkAndSaver();
    await save(editRow("butter", { amount: measured(80, "g") }));
    await save(editRow("butter", { amount: measured(60, "g") }));
    expect(changesIn(app)).toMatchObject([{ fromValue: measured(50, "g"), toValue: measured(60, "g") }]);
    const undone = await save(editRow("butter", { amount: measured(50, "g") }));
    expect(undone.recipe.isCustomized).toBe(false);
    expect(changesIn(app)).toEqual([]);
  });

  it("rejects a save based on an old version", async () => {
    const { app, original, userId, fork, save } = await forkAndSaver();
    const saved = await save(removeRow("honey"));
    const stale = app.recipes.save(userId, fork.recipe.id, {
      content: removeRow("salt")(original.version.content),
      expectedVersionId: original.version.id,
    });
    await expect(stale).rejects.toThrow(VersionConflictError);
    expect((await app.recipes.get(userId, fork.recipe.id)).version).toEqual(saved.version);
  });
});
