import { describe, expect, it } from "vitest";
import { describeTime, describeYield, formatIngredientLine, pastedSource, readRecipeText, untitled } from "../src/index.ts";

const parse = (text: string) => readRecipeText(text, () => crypto.randomUUID());
/** The recipe as it would read on the page. */
function read(text: string) {
  const c = parse(text)!;
  return {
    title: c.title,
    yield: c.yield && describeYield(c.yield),
    time: describeTime(c.time),
    ingredients: [null, ...c.sections].flatMap((s) => [
      ...(s ? [`${s.title}:`] : []),
      ...c.ingredients.filter((i) => i.sectionId === (s?.id ?? null)).map(formatIngredientLine),
    ]),
    steps: c.steps.map((s) => s.text),
  };
}

describe("readRecipeText", () => {
  it("reads a recipe with headings", () => {
    expect(
      read(`Plum Cake
A cake my aunt made every autumn.

Serves 8
Prep: 20 minutes
Cook: 1 hour and 5 minutes

Ingredients
1 1/2 cups flour, sifted
2-3 ripe plums
Salt, to taste

For the topping:
50g sugar

Method
1. Heat the oven.
2. Fold everything together and bake.

Notes
Keeps for three days.`),
    ).toEqual({
      title: "Plum Cake",
      yield: "Serves 8",
      time: "20 minutes to prep, 1 hour 5 minutes to cook, 1 hour 25 minutes in all",
      ingredients: ["1 1/2 cups flour, sifted", "2–3 ripe plums", "Salt, to taste", "For the topping:", "50 g sugar"],
      steps: ["Heat the oven.", "Fold everything together and bake."],
    });
  });

  it("reads a recipe card copied from a web page", () => {
    expect(
      read(`Skip to content
Jump to Recipe
Lemon Bars
4.8 from 120 votes
Prep Time
15 mins
Cook Time
40 mins
Total Time
55 mins
Servings
16 bars

Ingredients
1x 2x 3x
▢ 1 cup butter
▢ 2 ¼ cups flour
Filling
▢ 4 eggs
▢ juice of 2 lemons

Instructions
Step 1
Bake the crust for 15 minutes.
Step 2
Whisk the filling.
Pour it over.

Nutrition
Calories: 200kcal`),
    ).toEqual({
      title: "Lemon Bars",
      yield: "Makes 16 bars",
      time: "15 minutes to prep, 40 minutes to cook, 55 minutes in all",
      ingredients: ["1 cup butter", "2 1/4 cups flour", "Filling:", "4 eggs", "juice of 2 lemons"],
      steps: ["Bake the crust for 15 minutes.", "Whisk the filling.\nPour it over."],
    });
  });

  it("reads notes with no headings", () => {
    expect(
      read(`3 Bean Salad

1 can kidney beans
1 can chickpeas
2 cups green beans
olive oil
salt

Drain the beans and rinse them well.
Toss with the oil and salt.
Serves 6.`),
    ).toEqual({
      title: "3 Bean Salad",
      yield: "Serves 6",
      time: "",
      ingredients: ["1 can kidney beans", "1 can chickpeas", "2 cups green beans", "olive oil", "salt"],
      steps: ["Drain the beans and rinse them well.", "Toss with the oil and salt."],
    });
  });

  it("doesn't take the first ingredient for a title", () => {
    expect(read("2 eggs\n1 cup milk\nWhisk the eggs into the milk.")).toMatchObject({
      title: untitled,
      ingredients: ["2 eggs", "1 cup milk"],
      steps: ["Whisk the eggs into the milk."],
    });
  });

  it("finds the method when only the ingredients have a heading, and the other way round", () => {
    const steps = ["Boil the pasta until it is tender.", "Add the cheese."];
    expect(read("Pasta\nIngredients:\n200g pasta\ncheese\n1. Boil the pasta until it is tender.\n2. Add the cheese.")).toMatchObject({
      ingredients: ["200 g pasta", "cheese"],
      steps,
    });
    expect(read("Pasta\n200g pasta\ncheese\nDirections:\nBoil the pasta until it is tender.\nAdd the cheese.")).toMatchObject({
      title: "Pasta",
      ingredients: ["200 g pasta", "cheese"],
      steps,
    });
  });

  it("uses the real ingredient list when a page has two", () => {
    expect(
      read(`Best Scones
Ingredients
Flour: plain flour works best here.
Butter: keep it very cold.
How to make them
Rub the butter in.
Best Scones
Ingredients
2 cups flour
1/2 cup butter
Instructions
Mix and bake.`),
    ).toMatchObject({ title: "Best Scones", ingredients: ["2 cups flour", "1/2 cup butter"], steps: ["Mix and bake."] });
  });

  it("puts broken lines back together", () => {
    expect(
      read(`Soup
Ingredients
1 cup
lentils
Method
Simmer the lentils in plenty of salted water with
the bay leaf until they are soft.
Blend.`),
    ).toMatchObject({
      ingredients: ["1 cup lentils"],
      steps: ["Simmer the lentils in plenty of salted water with the bay leaf until they are soft.", "Blend."],
    });
  });

  it("reads Markdown, and several details on one line", () => {
    expect(
      read(`# Flatbread
Prep: 10 min | Cook: 5 min | Makes 4

## Ingredients
### Dough
- **2 cups** [flour](https://example.com/flour)
- [ ] 1 tsp salt

## Method
### Dough
1. Mix.
2. Rest.`),
    ).toEqual({
      title: "Flatbread",
      yield: "Makes 4 pieces",
      time: "10 minutes to prep, 5 minutes to cook, 15 minutes in all",
      ingredients: ["Dough:", "2 cups flour", "1 tsp salt"],
      steps: ["Dough: Mix.", "Rest."],
    });
  });

  it("keeps times and amounts mentioned in the method", () => {
    expect(read("Eggs\nIngredients\n2 eggs\nMethod\nCook 10 minutes.\n2 minutes before the end, add salt.\nBake: 5 minutes").steps).toEqual([
      "Cook 10 minutes.",
      "2 minutes before the end, add salt.",
      "Bake: 5 minutes",
    ]);
  });

  it("reads the yield from the ingredients heading, and equipment", () => {
    const content = parse("Tart\nEquipment\nTart tin, 23 cm\nIngredients (serves 4-6)\n3 pears\nMethod\nBake.")!;
    expect(describeYield(content.yield!)).toBe("Serves 4–6");
    expect(content.equipment).toMatchObject([{ item: "Tart tin", note: "23 cm" }]);
  });

  it("finds the recipe in a whole page, menus and all", () => {
    const menu = Array.from({ length: 60 }, (_, i) => `Menu item ${"abcdefgh"[i % 8]}`).join("\n");
    expect(
      read(`Dinner Ideas
Ingredients
${menu}
Baked Apples
By Someone
Our baked apples are a favourite.
Prep Time: 10 minutes mins
Servings: 8 to 10 servings
Ingredients
Nutrition
Metric
US
4 apples
Instructions
Bake the apples until soft.
Photo Person
Serve them warm with cream.
${menu}`),
    ).toEqual({
      title: "Baked Apples",
      yield: "Serves 8–10",
      time: "10 minutes to prep",
      ingredients: ["4 apples"],
      steps: ["Bake the apples until soft.", "Serve them warm with cream."],
    });
  });

  it("gives up on text that isn't a recipe", () => {
    expect(parse("")).toBeNull();
    expect(parse("Dinner at ours\nBring wine")).toBeNull();
  });
});

describe("pastedSource", () => {
  it("credits the site", () => {
    expect(pastedSource("www.example.com/plum-cake")).toEqual({ url: "https://www.example.com/plum-cake", siteName: "example.com", author: null });
  });
  it("refuses anything that isn't a web address", () => {
    for (const typed of ["my aunt", "javascript://alert.com", "https://", "aunt"]) expect(pastedSource(typed)).toBeNull();
  });
});
