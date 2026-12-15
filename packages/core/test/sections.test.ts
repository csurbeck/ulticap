import { expect, it } from "vitest";
import { blankContent, contentSchema } from "../src/index.ts";
import { setup } from "./helpers.ts";

it("starts with only the core sections", () => {
  const content = blankContent("Soup");
  expect(content).toMatchObject({ ingredients: [], steps: [], description: null, photos: null, equipment: null });
  expect(contentSchema.parse(content)).toEqual(content);
});

it("remembers chosen sections that are still empty", async () => {
  const app = setup();
  const content = blankContent("Soup", ["description", "photos", "equipment"]);
  const { recipe } = await app.recipes.create(app.author, content);
  const saved = await app.recipes.get(app.author, recipe.id);
  expect(saved.version.content).toMatchObject({ description: "", photos: [], equipment: [] });
});

it("lets an author add and remove a section later, keeping the old version", async () => {
  const app = setup();
  const { recipe, version } = await app.recipes.create(app.author, blankContent("Soup", ["photos"]));
  const item = { id: app.newId(), item: "stock pot", note: null };
  await app.recipes.save(app.author, recipe.id, {
    content: { ...version.content, photos: null, equipment: [item] },
    expectedVersionId: version.id,
  });
  const contents = (await app.recipes.listVersions(app.author, recipe.id)).map((v) => v.content);
  expect(contents).toMatchObject([
    { photos: [], equipment: null },
    { photos: null, equipment: [item] },
  ]);
});
