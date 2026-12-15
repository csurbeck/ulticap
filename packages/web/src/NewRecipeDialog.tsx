import { blankContent, optionalSections, type Folder, type OptionalSection } from "@ulticap/core";
import { useState } from "react";
import { justCreated, repos, saveFailed, sectionInfo, setLocked, userId } from "./app.ts";
import { Modal } from "./Modal.tsx";

const included = [
  { name: "Details", hint: "Title, category, yield and time" },
  { name: "Ingredients", hint: "Everything that goes in" },
  { name: "Steps", hint: "How to make it" },
];

interface NewRecipeDialogProps {
  /** A recipe started while looking at a folder goes into that folder. */
  folder: Folder | undefined;
  onClose: () => void;
  onCreated: (recipeId: string) => void;
  onBack: () => void;
}

export function NewRecipeDialog({ folder, onClose, onCreated, onBack }: NewRecipeDialogProps) {
  const [title, setTitle] = useState("");
  const [chosen, setChosen] = useState<OptionalSection[]>([]);
  const [error, setError] = useState("");

  async function create() {
    if (!title.trim()) return setError("Give your recipe a title");
    try {
      const { recipe } = await repos.recipes.create(userId, blankContent(title, chosen));
      if (folder) await repos.recipes.moveToFolder(userId, recipe.id, folder.id);
      // It opens ready to type into.
      justCreated.id = recipe.id;
      setLocked(false);
      onCreated(recipe.id);
    } catch {
      setError(saveFailed);
    }
  }

  return (
    <Modal
      title="New recipe"
      onClose={onClose}
      onSubmit={create}
      actions={
        <>
          <button type="button" className="back" onClick={onBack}>
            Back
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Create recipe</button>
        </>
      }
    >
      <label className="field">
        Title
        <input
          autoFocus
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setError("");
          }}
          aria-invalid={!!error}
          aria-describedby="new-recipe-error"
        />
      </label>
      <p id="new-recipe-error" role="alert" className="error">
        {error}
      </p>

      <fieldset>
        <legend>What goes on the page?</legend>
        {included.map(({ name, hint }) => (
          <label key={name} className="choice">
            <input type="checkbox" checked disabled />
            <span>
              <strong>{name}</strong>
              <small>{hint}</small>
            </span>
          </label>
        ))}
        {optionalSections.map((section) => (
          <label key={section} className="choice">
            <input
              type="checkbox"
              checked={chosen.includes(section)}
              onChange={(e) =>
                setChosen(e.target.checked ? [...chosen, section] : chosen.filter((s) => s !== section))
              }
            />
            <span>
              <strong>{sectionInfo[section].name}</strong>
              <small>{sectionInfo[section].hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="quiet">
        The first three are always included. You can add or remove the others later.
        {folder && ` This recipe will go in ${folder.name}.`}
      </p>
    </Modal>
  );
}
