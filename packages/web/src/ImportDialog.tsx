import type { Folder, ImportFailure, ImportResult } from "@ulticap/core";
import { useEffect, useRef, useState } from "react";
import { recipeHref, repos, saveFailed, userId } from "./app.ts";
import type { LibraryRecipe } from "./library.ts";
import { Modal } from "./Modal.tsx";

const PROBLEMS: Record<ImportFailure, string> = {
  address: "That doesn’t look like a web address. Try copying it from the recipe’s page.",
  unreachable: "That page couldn’t be reached. Check the address, or try again in a moment.",
  refused: "That site doesn’t let other apps read its pages. You can still copy the recipe into a new one.",
  missing: "There’s no page at that address. Check that it was copied in full.",
  "not-a-page": "That link isn’t a web page this can read. Try the recipe’s own page.",
  "no-recipe": "No recipe could be read from that page. You can still copy it into a new one.",
};

interface ImportDialogProps {
  recipes: LibraryRecipe[];
  /** A recipe imported while looking at a folder goes into that folder. */
  folder: Folder | undefined;
  onClose: () => void;
  onCreated: (recipeId: string) => void;
  onBack: () => void;
}

export function ImportDialog({ recipes, folder, onClose, onCreated, onBack }: ImportDialogProps) {
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [existing, setExisting] = useState<LibraryRecipe | null>(null);
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run() {
    if (reading) return;
    const typed = address.trim();
    setExisting(null);
    if (!typed) return setError("Paste the recipe’s web address");
    setError("");
    setReading(true);
    const { signal } = (request.current = new AbortController());
    try {
      const result = await requestImport(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`, signal);
      if (signal.aborted) return;
      if (!result) return setError("Importing isn’t working right now. Try again in a moment.");
      if (!result.ok) return setError(PROBLEMS[result.reason]);

      const saved = recipes.find((r) => r.recipe.source?.url === result.source.url);
      if (saved) return setExisting(saved);
      try {
        const { recipe } = await repos.recipes.import(userId, result.content, result.source);
        if (folder) await repos.recipes.moveToFolder(userId, recipe.id, folder.id);
        onCreated(recipe.id);
      } catch {
        setError(saveFailed);
      }
    } finally {
      setReading(false);
    }
  }

  return (
    <Modal
      title="Import from a link"
      onClose={onClose}
      onSubmit={run}
      actions={
        <>
          <button type="button" className="back" onClick={onBack}>
            Back
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" aria-disabled={reading}>
            {reading ? "Reading…" : "Import recipe"}
          </button>
        </>
      }
    >
      <label className="field">
        Web address
        <input
          autoFocus
          type="url"
          inputMode="url"
          autoComplete="off"
          readOnly={reading}
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setError("");
            setExisting(null);
          }}
          aria-invalid={!!error}
          aria-describedby="import-error"
        />
      </label>
      <p id="import-error" role="alert" className="error">
        {error}
      </p>
      <p role="status" className="unseen">
        {reading && "Reading the recipe"}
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
        The ingredients, method, times and photo are copied into your recipes, with a link back to where they came from.
        {folder && ` This recipe will go in ${folder.name}.`}
      </p>
    </Modal>
  );
}

/** Null when the server couldn't be reached or didn't answer properly. */
async function requestImport(url: string, signal: AbortSignal): Promise<ImportResult | null> {
  try {
    const response = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal,
    });
    return response.ok ? ((await response.json()) as ImportResult) : null;
  } catch {
    return null;
  }
}
