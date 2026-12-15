import { describe, expect, it } from "vitest";
import { describeTime, describeYield, formatIngredientLine, readRecipePage } from "../src/index.ts";

const URL = "https://www.example.com/recipes/plum-cake";
const page = (data: unknown, head = "") =>
  `<html><head>${head}<script type="application/ld+json">${typeof data === "string" ? data : JSON.stringify(data)}</script></head></html>`;
const read = (html: string) => readRecipePage(html, URL, () => crypto.randomUUID());
const base = { "@type": "Recipe", name: "Plum Cake", recipeIngredient: ["2 plums"], recipeInstructions: "Bake." };
const recipe = (change: object) => read(page({ ...base, ...change }))!;
const ingredients = (...recipeIngredient: string[]) => recipe({ recipeIngredient }).content.ingredients.map(formatIngredientLine);

describe("reading a recipe from a web page", () => {
  it("reads a typical page, where the recipe is one of several linked things", () => {
    const found = read(
      page(
        {
          "@context": "https://schema.org",
          "@graph": [
            { "@type": "WebSite", name: "Orchard Kitchen" },
            { "@type": "Person", "@id": "#june", name: "June Alder" },
            { "@type": "ImageObject", "@id": "#photo", url: "https://cdn.example.com/plum.jpg" },
            {
              ...base,
              "@type": ["Recipe"],
              author: { "@id": "#june" },
              image: { "@id": "#photo" },
              recipeCategory: ["Dessert", "Snack"],
              recipeYield: ["8", "8 slices"],
              prepTime: "PT20M",
              cookTime: "PT1H5M",
              totalTime: "P0DT1H25M",
              recipeIngredient: ["1 ½ cups flour, sifted", "2-3 ripe plums", "Salt, to taste"],
              recipeInstructions: [
                { "@type": "HowToStep", text: "Heat the oven." },
                { "@type": "HowToStep", text: "Fold &amp; bake at 180&#176;C." },
              ],
            },
          ],
        },
        `<meta property="og:site_name" content="Orchard &amp; Kitchen" />`,
      ),
    )!;
    expect(found.source).toEqual({ url: URL, siteName: "Orchard & Kitchen", author: "June Alder" });
    expect(found.content).toMatchObject({ title: "Plum Cake", category: "Dessert", description: null });
    expect(describeYield(found.content.yield!)).toBe("Makes 8 slices");
    expect(describeTime(found.content.time)).toBe("20 minutes to prep, 1 hour 5 minutes to cook, 1 hour 25 minutes in all");
    expect(found.content.ingredients.map(formatIngredientLine)).toEqual([
      "1 1/2 cups flour, sifted",
      "2–3 ripe plums",
      "Salt, to taste",
    ]);
    expect(found.content.steps.map((s) => s.text)).toEqual(["Heat the oven.", "Fold & bake at 180°C."]);
    expect(found.content.photos).toMatchObject([{ image: "https://cdn.example.com/plum.jpg", alt: "Plum Cake" }]);
  });

  it("tidies what recipe plugins do to ingredients", () => {
    expect(
      ingredients("0.33333334326744 cup sugar", "1.5 cups milk", "1 & 1/2 tsp salt", "2 eggs ((beaten))", "1 cup butter , melted"),
    ).toEqual(["1/3 cup sugar", "1 1/2 cups milk", "1 1/2 tsp salt", "2 eggs (beaten)", "1 cup butter, melted"]);
    expect(ingredients("1 (14-ounce) can tomatoes", ", chopped", "250g flour")).toEqual([
      "1 (14-ounce) can tomatoes",
      "chopped",
      "250 g flour",
    ]);
  });

  it("doesn't take a comma inside brackets as the start of the note", () => {
    const [row] = recipe({ recipeIngredient: ["1 cup flour (spooned, then leveled), sifted"] }).content.ingredients;
    expect(row).toMatchObject({ item: "flour (spooned, then leveled)", note: "sifted" });
  });

  it("starts a group at an ingredient ending in a colon", () => {
    const { content } = recipe({ recipeIngredient: ["1 egg", "For the glaze:", "1 cup sugar"] });
    expect(content.sections.map((s) => s.title)).toEqual(["For the glaze"]);
    expect(content.ingredients.map((i) => i.sectionId)).toEqual([null, content.sections[0]!.id]);
  });

  it("reads steps however they're given", () => {
    const steps = (recipeInstructions: unknown) => recipe({ recipeInstructions }).content.steps.map((s) => s.text);
    expect(steps("<ol><li>Mix.</li><li>Bake.</li></ol>")).toEqual(["Mix.", "Bake."]);
    expect(steps("1. Mix.\n2. Bake.")).toEqual(["Mix.", "Bake."]);
    expect(steps(["Step 1: Mix.", "350 degrees is right."])).toEqual(["Mix.", "350 degrees is right."]);
    expect(
      steps([
        { "@type": "HowToSection", name: "Cake", itemListElement: [{ "@type": "HowToStep", text: "Mix." }, { text: "Bake." }] },
        { "@type": "HowToSection", name: "Glaze:", itemListElement: { "@type": "HowToStep", name: "Whisk." } },
      ]),
    ).toEqual(["Cake: Mix.", "Bake.", "Glaze: Whisk."]);
  });

  it("reads yields and leaves out ones it can't", () => {
    const made = (recipeYield: unknown) => {
      const value = recipe({ recipeYield }).content.yield;
      return value && describeYield(value);
    };
    expect(made(4)).toBe("Serves 4");
    expect(made("4-6")).toBe("Serves 4–6");
    expect(made("Serves 4 to 6")).toBe("Serves 4–6");
    expect(made("Yield: about 24 cookies")).toBe("Makes 24 cookies");
    expect(made("Makes 12")).toBe("Makes 12 pieces");
    expect(made("A crowd")).toBeNull();
  });

  it("gives no time when the site says zero, and adds up a missing total", () => {
    expect(recipe({ prepTime: "PT0M", totalTime: "PT0S" }).content.time).toBeNull();
    expect(recipe({ prepTime: "PT10M", cookTime: "PT30M" }).content.time?.totalMinutes).toBe(40);
  });

  it("finds pictures given by a partial address", () => {
    expect(recipe({ image: ["/a.jpg"] }).content.photos?.[0]?.image).toBe("https://www.example.com/a.jpg");
    expect(recipe({ image: { url: "//cdn.example.com/a.jpg" } }).content.photos?.[0]?.image).toBe("https://cdn.example.com/a.jpg");
    expect(recipe({ image: "data:image/png;base64,AAAA" }).content.photos).toBeNull();
  });

  it("uses the site's address when it doesn't give a name", () => {
    expect(recipe({}).source).toEqual({ url: URL, siteName: "example.com", author: null });
  });

  it("copes with line breaks inside the data, and other data that's broken", () => {
    const html = `<script type="application/ld+json">{ nope </script>${page(JSON.stringify(base).replace("Bake.", "Bake\nwell."))}`;
    expect(read(html)?.content.steps.map((s) => s.text)).toEqual(["Bake well."]);
  });

  it("finds nothing on a page without a recipe", () => {
    expect(read("<html><body>Plum cake, 2 plums</body></html>")).toBeNull();
    expect(read(page({ "@type": "Article", name: "Plums" }))).toBeNull();
    expect(read(page({ "@type": "Recipe", name: "Plum Cake" }))).toBeNull();
  });
});
