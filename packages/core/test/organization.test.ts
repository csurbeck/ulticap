import { describe, expect, it } from "vitest";
import { cinnamonTwists, folderTree, memoryStorage, NotAllowedError, NotFoundError, withSubfolders } from "../src/index.ts";
import { setup } from "./helpers.ts";

describe("folders and tags", () => {
  it("files a recipe in one folder, and frees it when the folder is removed", async () => {
    const app = setup();
    const { recipe } = await app.recipes.create(app.author, cinnamonTwists(app.newId));
    const baking = await app.folders.create(app.author, "Baking");
    const sweet = await app.folders.create(app.author, "Sweet", baking.id);
    await app.recipes.moveToFolder(app.author, recipe.id, baking.id);
    expect(await app.recipes.list(app.author, { folderId: baking.id })).toHaveLength(1);
    expect(await app.recipes.list(app.author, { folderId: null })).toHaveLength(0);

    await app.folders.remove(app.author, baking.id);
    expect(await app.recipes.list(app.author, { folderId: null })).toHaveLength(1);
    expect(await app.folders.list(app.author)).toMatchObject([{ id: sweet.id, parentId: null }]);
  });

  it("refuses folder cycles and other users' folders", async () => {
    const app = setup();
    const outer = await app.folders.create(app.author, "Outer");
    const inner = await app.folders.create(app.author, "Inner", outer.id);
    await expect(app.folders.move(app.author, outer.id, inner.id)).rejects.toThrow(NotAllowedError);
    await expect(app.folders.create(app.newId(), "Mine", outer.id)).rejects.toThrow(NotFoundError);
  });

  it("filters by tag and reuses a tag with the same name", async () => {
    const app = setup();
    const { recipe } = await app.recipes.create(app.author, cinnamonTwists(app.newId));
    await app.recipes.create(app.author, cinnamonTwists(app.newId));
    const tag = await app.tags.create(app.author, "Quick");
    expect(await app.tags.create(app.author, "quick ")).toEqual(tag);
    await app.recipes.setTags(app.author, recipe.id, [tag.id]);
    expect((await app.recipes.list(app.author, { tagId: tag.id })).map((r) => r.recipe.id)).toEqual([recipe.id]);
    expect(await app.recipes.listTags(app.author, recipe.id)).toEqual([tag]);
    expect(await app.tags.listAssignments(app.author)).toEqual([{ recipeId: recipe.id, tagId: tag.id }]);
    expect(await app.tags.listAssignments(app.newId())).toEqual([]);
  });

  it("renames a tag, but not to a name already in use", async () => {
    const app = setup();
    const quick = await app.tags.create(app.author, "Quick");
    await app.tags.create(app.author, "Spring");
    await expect(app.tags.rename(app.author, quick.id, "spring")).rejects.toThrow(NotAllowedError);
    expect((await app.tags.rename(app.author, quick.id, " quick ")).name).toBe("quick");
    await expect(app.tags.rename(app.newId(), quick.id, "Mine")).rejects.toThrow(NotFoundError);
  });

  it("doesn't count filing or tagging as an update", async () => {
    const app = setup();
    const { recipe } = await app.recipes.create(app.author, cinnamonTwists(app.newId));
    const folder = await app.folders.create(app.author, "Baking");
    const tag = await app.tags.create(app.author, "Quick");
    await app.recipes.moveToFolder(app.author, recipe.id, folder.id);
    await app.recipes.setTags(app.author, recipe.id, [tag.id]);
    const after = await app.recipes.get(app.author, recipe.id);
    expect(after.recipe).toMatchObject({ folderId: folder.id, updatedAt: recipe.updatedAt });
  });

  it("lists the folder tree in order and finds everything inside a folder", async () => {
    const app = setup();
    const dinners = await app.folders.create(app.author, "Dinners");
    const baking = await app.folders.create(app.author, "Baking");
    const bread = await app.folders.create(app.author, "Bread", baking.id);
    const rye = await app.folders.create(app.author, "Rye", bread.id);
    const folders = await app.folders.list(app.author);
    expect(folderTree(folders).map((e) => e.path.join("/"))).toEqual([
      "Dinners", "Baking", "Baking/Bread", "Baking/Bread/Rye",
    ]);
    expect(withSubfolders(folders, baking.id)).toEqual(new Set([baking.id, bread.id, rye.id]));
    expect(withSubfolders(folders, dinners.id)).toEqual(new Set([dinners.id]));
  });
});

describe("persistence", () => {
  it("survives a reload", async () => {
    const storage = memoryStorage(); // same interface as window.localStorage
    const before = setup(undefined, storage);
    const saved = await before.publishSeed();
    const after = setup(undefined, storage);
    expect(await after.recipes.get(before.author, saved.recipe.id)).toEqual(saved);
  });

  it("writes nothing when an operation fails", async () => {
    const app = setup();
    const { recipe } = await app.publishSeed();
    const before = app.storage.getItem("ulticap");
    await expect(app.recipes.setTags(app.author, recipe.id, [app.newId()])).rejects.toThrow(NotFoundError);
    expect(app.storage.getItem("ulticap")).toBe(before);
  });
});
