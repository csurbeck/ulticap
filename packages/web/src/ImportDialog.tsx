import type { Folder, ImportFailure, ImportResult } from "@ulticap/core";
import { useEffect, useRef, useState } from "react";
import { recipeHref, repos, saveFailed, userId } from "./app.ts";
import type { LibraryRecipe } from "./library.ts";
import { Modal } from "./Modal.tsx";

const PROBLEMS: Record<ImportFailure, string> = {
  address: "That doesn’t look like a web address. Try copying it from the recipe’s page.",
  unreachable: "That page couldn’t be reached. Check the address, or try again in a moment.",
  refused: "That site doesn’t let other apps read its pages. You can copy the recipe’s text and paste it in instead.",
  missing: "There’s no page at that address. Check that it was copied in full.",
  "not-a-page": "That link isn’t a web page this can read. Try the recipe’s own page.",
  "no-recipe": "No recipe could be read from that page. You can copy its text and paste it in instead.",
};

/** With these, the page may well open in a browser, so the recipe can be copied from there. */
const CAN_PASTE: ImportFailure[] = ["refused", "no-recipe", "unreachable"];

interface ImportDialogProps {
  recipes: LibraryRecipe[];
  /** A recipe imported while looking at a folder goes into that folder. */
  folder: Folder | undefined;
  onClose: () => void;
  onCreated: (recipeId: string) => void;
  onBack: () => void;
  /** Pasting the recipe's text instead, from the page at this address. */
  onPaste: (address: string) => void;
}

export function ImportDialog({ recipes, folder, onClose, onCreated, onBack, onPaste }: ImportDialogProps) {
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");
  const [pasteFrom, setPasteFrom] = useState<string | null>(null);
  const [existing, setExisting] = useState<LibraryRecipe | null>(null);
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function run() {
    if (reading) return;
    const typed = address.trim();
    setExisting(null);
    setPasteFrom(null);
    if (!typed) return setError("Paste the recipe’s web address");
    setError("");
    setReading(true);
    const { signal } = (request.current = new AbortController());
    const url = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`;
    try {
      const result = await requestImport(url, signal);
      if (signal.aborted) return;
      if (!result || (!result.ok && CAN_PASTE.includes(result.reason))) setPasteFrom(url);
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
            setPasteFrom(null);
          }}
          aria-invalid={!!error}
          aria-describedby="import-error"
        />
      </label>
      <p id="import-error" role="alert" className="error">
        {error}
      </p>
      {pasteFrom && (
        <p className="text-buttons">
          <button type="button" onClick={() => onPaste(pasteFrom)}>
            Paste the recipe instead
          </button>
        </p>
      )}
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
