import { blankContent, cinnamonTwists, measured } from "@ulticap/core";
import { describe, expect, it } from "vitest";
import { newLine, readDraft, stripListMarker, tidyIngredient, toDraft } from "../src/draft.ts";

const newId = () => crypto.randomUUID();

describe("drafts", () => {
  it("reads back the recipe it was made from, unchanged", () => {
    const content = cinnamonTwists(newId);
    expect(readDraft(toDraft(content), content)).toEqual({ content, problems: {} });
  });

  it("shows ingredient groups as lines ending in a colon", () => {
    const draft = toDraft(cinnamonTwists(newId));
    expect(draft.ingredients.map((l) => l.text)).toContain("Rolling:");
  });

  it("starts a group at a line ending in a colon, and drops blank lines", () => {
    const previous = blankContent("Soup");
    const draft = { ...toDraft(previous), ingredients: ["2-3 leeks", "", "For the topping:", "crème fraîche, to taste"].map(newLine) };
    const { content } = readDraft(draft, previous);
    expect(content.sections.map((s) => s.title)).toEqual(["For the topping"]);
    expect(content.ingredients).toMatchObject([
      { sectionId: null, item: "leeks", amount: measured(2, null, 3) },
      { sectionId: content.sections[0]!.id, item: "crème fraîche", amount: { kind: "to_taste" } },
    ]);
  });

  it("keeps the saved yield, time and title when the new text can't be read", () => {
    const previous = cinnamonTwists(newId);
    const draft = { ...toDraft(previous), title: " ", yieldText: "plenty", timeText: "a while" };
    const { content, problems } = readDraft(draft, previous);
    expect(content).toMatchObject({ title: previous.title, yield: previous.yield, time: previous.time });
    expect(Object.keys(problems).sort()).toEqual(["time", "title", "yield"]);
  });

  it("clears yield and time when they're emptied", () => {
    const previous = cinnamonTwists(newId);
    const { content } = readDraft({ ...toDraft(previous), yieldText: "", timeText: "" }, previous);
    expect(content).toMatchObject({ yield: null, time: null });
  });

  it("tidies lines once they're written", () => {
    expect(tidyIngredient("250g flour,sifted")).toBe("250 g flour, sifted");
    expect(tidyIngredient("Filling :")).toBe("Filling:");
    expect(tidyIngredient("   ")).toBe("");
  });

  it("drops bullets and numbers from pasted lists", () => {
    expect(["- 2 eggs", "• salt", "3. Bake", "2) Mix", "2 eggs"].map(stripListMarker)).toEqual(["2 eggs", "salt", "Bake", "Mix", "2 eggs"]);
  });
});
