import { describe, expect, it } from "vitest";
import { blankContent, searchRecipes, type SearchableRecipe } from "../src/index.ts";
import { idGenerator } from "./helpers.ts";

const newId = idGenerator();
const recipe = (title: string, items: string[], labels: string[] = []): SearchableRecipe => ({
  id: title,
  labels,
  content: {
    ...blankContent(title, []),
    ingredients: items.map((item) => ({ id: newId(), sectionId: null, amount: { kind: "none" }, item, note: null })),
  },
});

const recipes = [
  recipe("Leek Soup", ["leeks", "potato", "crème fraîche"], ["Quick"]),
  recipe("Peanut Noodles", ["peanut butter", "egg noodles"], ["Dinners"]),
  recipe("Potato Cakes", ["potato", "egg"], ["Dinners", "Quick"]),
  recipe("Graham Crackers", ["flour"]),
];
const find = (query: string) => searchRecipes(recipes, query).map((r) => r.id);

describe("searchRecipes", () => {
  it("returns everything, in order, for an empty query", () => {
    expect(find("  ")).toEqual(recipes.map((r) => r.id));
  });
  it("puts title matches first and explains the others", () => {
    expect(searchRecipes(recipes, "potato")).toEqual([
      { id: "Potato Cakes", ingredients: [] },
      { id: "Leek Soup", ingredients: ["potato"] },
    ]);
  });
  it("needs every word, wherever each one is", () => {
    expect(find("quick egg")).toEqual(["Potato Cakes"]);
    expect(find("leek dinners")).toEqual([]);
  });
  it("matches the start of words only", () => {
    expect(find("noo")).toEqual(["Peanut Noodles"]);
    expect(find("ham")).toEqual([]);
  });
  it("ignores accents, case and punctuation", () => {
    expect(find("CREME, fraiche")).toEqual(["Leek Soup"]);
  });
  it("matches plurals without matching longer words", () => {
    expect(find("eggs")).toEqual(["Peanut Noodles", "Potato Cakes"]);
    expect(find("potatoes")).toEqual(["Potato Cakes", "Leek Soup"]);
    expect(find("peas")).toEqual([]);
  });
});
