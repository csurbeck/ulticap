import { describeTime, describeYield, pastedSource, readRecipeText, untitled, type Folder, type RecipeContent } from "@ulticap/core";
import { useMemo, useState } from "react";
import { recipeHref, repos, saveFailed, userId } from "./app.ts";
import type { LibraryRecipe } from "./library.ts";
import { Modal } from "./Modal.tsx";

interface PasteDialogProps {
  recipes: LibraryRecipe[];
  /** A recipe added while looking at a folder goes into that folder. */
  folder: Folder | undefined;
  /** The link that couldn't be imported, if that's how they got here. */
  address: string;
  onClose: () => void;
  onCreated: (recipeId: string) => void;
  onBack: () => void;
}

export function PasteDialog({ recipes, folder, address: startAddress, onClose, onCreated, onBack }: PasteDialogProps) {
  const [text, setText] = useState("");
  const [address, setAddress] = useState(startAddress);
  const [error, setError] = useState("");
  const [addressError, setAddressError] = useState("");
  const [existing, setExisting] = useState<LibraryRecipe | null>(null);
  const found = useMemo(() => readRecipeText(text, () => crypto.randomUUID()), [text]);

  async function add() {
    setExisting(null);
    if (!text.trim()) return setError("Paste the recipe’s text here");
    if (!found) return setError("No recipe could be found in this. Try putting “Ingredients” on its own line above the ingredients, and “Method” above the steps.");
    const source = address.trim() ? pastedSource(address) : null;
    if (address.trim() && !source) return setAddressError("That doesn’t look like a web address. Fix it, or leave it empty.");
    const saved = source && recipes.find((r) => r.recipe.source?.url === source.url);
    if (saved) return setExisting(saved);
    try {
      const { recipe } = source ? await repos.recipes.import(userId, found, source) : await repos.recipes.create(userId, found);
      if (folder) await repos.recipes.moveToFolder(userId, recipe.id, folder.id);
      onCreated(recipe.id);
    } catch {
      setError(saveFailed);
    }
  }

  return (
    <Modal
      title="Paste a recipe"
      onClose={onClose}
      onSubmit={() => void add()}
      actions={
        <>
          <button type="button" className="back" onClick={onBack}>
            Back
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Add recipe</button>
        </>
      }
    >
      <label className="field">
        The recipe’s text
        <textarea
          autoFocus
          className="paste"
          placeholder="Title, ingredients and method, copied from anywhere"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError("");
          }}
          aria-invalid={!!error}
          aria-describedby="paste-error paste-found"
        />
      </label>
      <p id="paste-error" role="alert" className="error">
        {error}
      </p>
      <p id="paste-found" role="status" className="found">
        {found && summary(found)}
      </p>
      <label className="field">
        Web address it came from, if there is one
        <input
          type="url"
          inputMode="url"
          autoComplete="off"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setAddressError("");
            setExisting(null);
          }}
          aria-invalid={!!addressError}
          aria-describedby="paste-address-error"
        />
      </label>
      <p id="paste-address-error" role="alert" className="error">
        {addressError}
      </p>
      {existing && (
        <p role="alert">
          You already have this one, as{" "}
          <a href={recipeHref(existing.recipe.id)} onClick={onClose}>
            {existing.version.content.title}
          </a>
          .
        </p>
      )}
      <p className="quiet">
        Introductions, notes and comments are left out. You can change anything once it’s added.
        {folder && ` This recipe will go in ${folder.name}.`}
      </p>
    </Modal>
  );
}

const count = (n: number, thing: string) => (n ? `${n} ${thing}${n === 1 ? "" : "s"}` : `no ${thing}s`);

/** What was understood, so a misread shows before the recipe is added. */
function summary(recipe: RecipeContent): string {
  const { title, ingredients, steps } = recipe;
  const said = [
    count(ingredients.length, "ingredient"),
    count(steps.length, "step"),
    recipe.yield && describeYield(recipe.yield).toLowerCase(),
    describeTime(recipe.time),
  ];
  const name = title === untitled ? "Found a recipe with no title" : `Found “${title}”`;
  const hint = !ingredients.length
    ? " Try putting “Ingredients” on its own line above them."
    : !steps.length
      ? " Try putting “Method” on its own line above them."
      : "";
  return `${name}: ${said.filter(Boolean).join(", ")}.${hint}`;
}
