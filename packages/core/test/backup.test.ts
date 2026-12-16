import { describe, expect, it } from "vitest";
import { cinnamonTwists, readBackup, type Backup, type RecipeWithVersion } from "../src/index.ts";
import { setup } from "./helpers.ts";

/** A browser of its own, whose ids don't clash with any other's. */
let browsers = 0;
function browser() {
  const here = setup();
  for (let i = 0; i < 1000 * browsers; i++) here.newId();
  browsers++;
  const user = here.newId();
  return {
    ...here,
    user,
    add: (title: string) => here.recipes.create(user, { ...cinnamonTwists(here.newId), title }),
    retitle: ({ recipe, version }: RecipeWithVersion, title: string) =>
      here.recipes.save(user, recipe.id, { content: { ...version.content, title }, expectedVersionId: version.id }),
    titles: async () => (await here.recipes.list(user)).map((r) => r.version.content.title).sort(),
    backup: async () => readBackup(JSON.stringify(await here.backups.take(user)))!,
  };
}

describe("restoring a backup", () => {
  it("brings everything back in an empty browser, under its own user", async () => {
    const a = browser();
    const cake = await a.add("Cake");
    await a.retitle(cake, "Plum cake");
    const baking = await a.folders.create(a.user, "Baking");
    const cakes = await a.folders.create(a.user, "Cakes", baking.id);
    const tag = await a.tags.create(a.user, "autumn");
    await a.recipes.moveToFolder(a.user, cake.recipe.id, cakes.id);
    await a.recipes.setTags(a.user, cake.recipe.id, [tag.id]);

    const b = browser();
    const result = await b.backups.restore(b.user, await a.backup());

    expect(result).toEqual({ added: 1, updated: 0, unchanged: 0, conflicts: [] });
    const restored = await b.recipes.get(b.user, cake.recipe.id);
    expect(restored.recipe.ownerId).toBe(b.user);
    expect(restored.version.content.title).toBe("Plum cake");
    expect((await b.folders.list(b.user)).map((f) => [f.name, f.parentId])).toEqual([["Baking", null], ["Cakes", baking.id]]);
    expect(restored.recipe.folderId).toBe(cakes.id);
    expect((await b.recipes.listTags(b.user, cake.recipe.id)).map((t) => t.name)).toEqual(["autumn"]);
    const history = await b.recipes.listVersions(b.user, cake.recipe.id);
    expect(history.map((v) => [v.content.title, v.createdBy])).toEqual([["Cake", b.user], ["Plum cake", b.user]]);
  });

  it("changes nothing the second time", async () => {
    const a = browser();
    await a.add("Cake");
    await a.profiles.save(a.user, { name: "Ana" });
    const before = a.storage.getItem("ulticap");
    expect(await a.backups.restore(a.user, await a.backup())).toMatchObject({ added: 0, unchanged: 1 });
    expect(a.storage.getItem("ulticap")).toBe(before);
  });

  it("brings back deleted recipes, with changes made after the backup", async () => {
    const a = browser();
    const cake = await a.add("Cake");
    const backup = await a.backup();
    await a.retitle(cake, "Better cake");
    await a.recipes.remove(a.user, cake.recipe.id);
    expect(await a.backups.restore(a.user, backup)).toMatchObject({ added: 1, unchanged: 0 });
    expect(await a.titles()).toEqual(["Better cake"]);
  });

  it("leaves deleted recipes out of new backups", async () => {
    const a = browser();
    const cake = await a.add("Cake");
    await a.recipes.remove(a.user, cake.recipe.id);
    expect(await a.backup()).toMatchObject({ recipes: [], versions: [] });
  });

  it("keeps recipes added or changed since the backup", async () => {
    const a = browser();
    const cake = await a.add("Cake");
    const backup = await a.backup();
    await a.retitle(cake, "Better cake");
    await a.add("Soup");
    expect(await a.backups.restore(a.user, backup)).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
    expect(await a.titles()).toEqual(["Better cake", "Soup"]);
  });

  it("takes later changes from another browser, but not over changes made here", async () => {
    const a = browser();
    const b = browser();
    const cake = await a.add("Cake");
    const soup = await a.add("Soup");
    await b.backups.restore(b.user, await a.backup());
    await b.retitle(await b.recipes.get(b.user, cake.recipe.id), "Cake from B");
    await b.retitle(await b.recipes.get(b.user, soup.recipe.id), "Soup from B");
    await a.retitle(soup, "Soup from A");

    const result = await a.backups.restore(a.user, await b.backup());
    expect(result).toEqual({ added: 0, updated: 1, unchanged: 0, conflicts: ["Soup from A"] });
    expect(await a.titles()).toEqual(["Cake from B", "Soup from A"]);
    expect(await a.recipes.listVersions(a.user, cake.recipe.id)).toHaveLength(2);
    expect(await a.recipes.listVersions(a.user, soup.recipe.id)).toHaveLength(2);
  });

  it("refills a deleted section and tag, but leaves later filing alone", async () => {
    const a = browser();
    const cake = await a.add("Cake");
    const soup = await a.add("Soup");
    const gone = await a.folders.create(a.user, "Gone");
    const kept = await a.folders.create(a.user, "Kept");
    const tag = await a.tags.create(a.user, "autumn");
    await a.recipes.moveToFolder(a.user, cake.recipe.id, gone.id);
    await a.recipes.moveToFolder(a.user, soup.recipe.id, kept.id);
    await a.recipes.setTags(a.user, cake.recipe.id, [tag.id]);
    const backup = await a.backup();
    await a.folders.remove(a.user, gone.id);
    await a.tags.remove(a.user, tag.id);
    await a.recipes.moveToFolder(a.user, soup.recipe.id, null);

    await a.backups.restore(a.user, backup);
    expect((await a.recipes.get(a.user, cake.recipe.id)).recipe.folderId).toBe(gone.id);
    expect(await a.recipes.listTags(a.user, cake.recipe.id)).toHaveLength(1);
    expect((await a.recipes.get(a.user, soup.recipe.id)).recipe.folderId).toBeNull();
  });

  it("joins sections and tags that have the same name", async () => {
    const a = browser();
    const b = browser();
    const cake = await a.add("Cake");
    const theirs = await a.folders.create(a.user, "Baking");
    await a.recipes.moveToFolder(a.user, cake.recipe.id, theirs.id);
    await a.recipes.setTags(a.user, cake.recipe.id, [(await a.tags.create(a.user, "Autumn")).id]);
    const folder = await b.folders.create(b.user, "baking");
    const tag = await b.tags.create(b.user, "autumn");

    await b.backups.restore(b.user, await a.backup());
    expect(await b.folders.list(b.user)).toHaveLength(1);
    expect((await b.recipes.get(b.user, cake.recipe.id)).recipe.folderId).toBe(folder.id);
    expect(await b.recipes.listTags(b.user, cake.recipe.id)).toEqual([tag]);
  });

  it("keeps a saved copy of someone else's recipe whole", async () => {
    const a = browser();
    const original = await a.publishSeed();
    const fork = await a.recipes.addToCollection(a.user, original.recipe.id);
    const b = browser();
    await b.backups.restore(b.user, await a.backup());
    expect(await b.titles()).toEqual([original.version.content.title]);
    await a.retitle(fork, "Mine");
    expect(await b.backups.restore(b.user, await a.backup())).toMatchObject({ updated: 1 });
    expect(await b.titles()).toEqual(["Mine"]);
    expect(await b.recipes.listVersions(b.user, fork.recipe.id)).toHaveLength(2);
  });

  it("puts folders that contain each other at the top, rather than losing them", async () => {
    const a = browser();
    const one = await a.folders.create(a.user, "One");
    const two = await a.folders.create(a.user, "Two", one.id);
    const backup = await a.backup();
    backup.folders[0]!.parentId = two.id;
    const b = browser();
    await b.backups.restore(b.user, backup);
    const folders = await b.folders.list(b.user);
    expect(folders).toHaveLength(2);
    expect(folders.filter((f) => f.parentId === null)).toHaveLength(1);
  });
});

describe("the profile", () => {
  it("starts empty, and saves one part at a time", async () => {
    const a = browser();
    expect(await a.profiles.get(a.user)).toEqual({ userId: a.user, name: "", about: "", photo: null });
    await a.profiles.save(a.user, { name: " Ana " });
    await a.profiles.save(a.user, { about: "Mostly soup" });
    expect(await a.profiles.get(a.user)).toMatchObject({ name: "Ana", about: "Mostly soup" });
  });

  it("reads what was saved before there were profiles", async () => {
    const a = browser();
    await a.add("Cake");
    const { profiles: _, ...older } = JSON.parse(a.storage.getItem("ulticap")!);
    a.storage.setItem("ulticap", JSON.stringify(older));
    expect((await a.profiles.get(a.user)).name).toBe("");
    expect(await a.titles()).toEqual(["Cake"]);
  });

  it("comes back with a backup, but only where it's empty", async () => {
    const a = browser();
    const b = browser();
    await a.profiles.save(a.user, { name: "Ana", about: "Mostly soup", photo: "upload:1" });
    await b.profiles.save(b.user, { name: "Anita" });
    await b.backups.restore(b.user, await a.backup());
    expect(await b.profiles.get(b.user)).toEqual({ userId: b.user, name: "Anita", about: "Mostly soup", photo: "upload:1" });
  });

  it("isn't needed for a backup to be read", async () => {
    const a = browser();
    const { profile: _, ...older } = await a.backup();
    expect(readBackup(JSON.stringify(older))).toMatchObject({ profile: null });
  });
});

describe("readBackup", () => {
  it("refuses other files, and backups with parts missing", async () => {
    const a = browser();
    await a.add("Cake");
    const good: Backup = await a.backups.take(a.user);
    expect(readBackup(JSON.stringify(good))).toEqual(good);
    expect(readBackup("Plum cake\n200 g flour")).toBeNull();
    expect(readBackup("{}")).toBeNull();
    expect(readBackup(JSON.stringify({ ...good, versions: [] }))).toBeNull();
    expect(readBackup(JSON.stringify(good).slice(0, -20))).toBeNull();
  });
});
