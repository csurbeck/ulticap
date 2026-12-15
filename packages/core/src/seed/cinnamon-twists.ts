import { measured } from "../domain/amount.ts";
import { fraction } from "../domain/fraction.ts";
import type { RecipeContent } from "../schema/content.ts";

/** An invented recipe, written for this project. */
export function cinnamonTwists(newId: () => string): RecipeContent {
  const rolling = { id: newId(), title: "Rolling" };
  const row = (
    amount: RecipeContent["ingredients"][number]["amount"],
    item: string,
    note: string | null = null,
    sectionId: string | null = null,
  ) => ({ id: newId(), sectionId, amount, item, note });

  return {
    title: "Weeknight Cinnamon Twists",
    description: "Soft twists from a quick yogurt dough, with no yeast and no waiting.",
    category: "Dessert",
    yield: { num: 12, den: 1, label: "twists" },
    time: { totalMinutes: 40, prepMinutes: 25, cookMinutes: 15 },
    ingredientsOrdered: false,
    sections: [rolling],
    ingredients: [
      row(measured(250, "g"), "self-raising flour", "plus extra for dusting"),
      row(measured(200, "g"), "plain yogurt"),
      row(measured(1, "tbsp"), "honey"),
      row({ kind: "to_taste" }, "salt"),
      row(measured(50, "g"), "butter", "melted", rolling.id),
      row(measured(fraction(1, 3), "cup"), "brown sugar", null, rolling.id),
      row(measured(2, "tsp"), "cinnamon", null, rolling.id),
    ],
    steps: [
      { id: newId(), text: "Heat the oven to 200°C and line a baking tray." },
      { id: newId(), text: "Mix the flour, yogurt, honey and salt into a soft dough." },
      { id: newId(), text: "Roll the dough into a rectangle about 1 cm thick and brush it with butter." },
      { id: newId(), text: "Scatter over the sugar and cinnamon, fold in half and cut into 12 strips." },
      { id: newId(), text: "Twist each strip and bake until golden, about 15 minutes." },
    ],
    photos: null,
    equipment: [
      { id: newId(), item: "rolling pin", note: null },
      { id: newId(), item: "baking tray", note: "lined with parchment" },
    ],
  };
}
