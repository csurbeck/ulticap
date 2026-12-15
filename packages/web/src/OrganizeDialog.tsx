import { normalizeText, type Folder, type Tag } from "@ulticap/core";
import { useEffect, useState } from "react";
import { repos, saveFailed, userId } from "./app.ts";
import { FolderSelect } from "./FolderSelect.tsx";
import { folderNameProblem } from "./LabelDialogs.tsx";
import { Modal } from "./Modal.tsx";

const NEW_FOLDER = "new";

interface OrganizeDialogProps {
  recipeId: string;
  title: string;
  onClose: () => void;
  onSaved: () => void;
}

/** Chooses a recipe's folder and tags. Nothing is stored until Save, including new tags. */
export function OrganizeDialog({ recipeId, title, onClose, onSaved }: OrganizeDialogProps) {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderId, setFolderId] = useState("");
  const [folderName, setFolderName] = useState("");
  const [tags, setTags] = useState<Tag[]>([]);
  /** Normalized names, so new tags and saved ones are handled alike. */
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      repos.recipes.get(userId, recipeId),
      repos.folders.list(userId),
      repos.tags.list(userId),
      repos.recipes.listTags(userId, recipeId),
    ]).then(
      ([{ recipe }, allFolders, allTags, own]) => {
        setFolders(allFolders);
        setFolderId(recipe.folderId ?? "");
        setTags(allTags.sort((a, b) => a.name.localeCompare(b.name)));
        setChosen(new Set(own.map((t) => normalizeText(t.name))));
        setReady(true);
      },
      () => setError("This recipe couldn’t be read."),
    );
  }, [recipeId]);

  const names = [...tags.map((t) => t.name), ...added];

  function addTyped() {
    const name = typed.trim();
    if (!name) return;
    const key = normalizeText(name);
    if (!names.some((n) => normalizeText(n) === key)) setAdded([...added, name]);
    setChosen(new Set(chosen).add(key));
    setTyped("");
  }

  function toggle(name: string) {
    const next = new Set(chosen);
    if (!next.delete(normalizeText(name))) next.add(normalizeText(name));
    setChosen(next);
  }

  async function save() {
    if (!ready) return;
    const making = folderId === NEW_FOLDER;
    const problem = making && folderNameProblem(folders, folderName, null);
    if (problem) return setError(problem);
    try {
      // A tag typed but not added yet was still meant.
      const wanted = names.filter((name) => chosen.has(normalizeText(name)));
      if (typed.trim()) wanted.push(typed.trim());
      const tagIds: string[] = [];
      for (const name of wanted) tagIds.push((await repos.tags.create(userId, name)).id);
      const folder = making ? (await repos.folders.create(userId, folderName)).id : folderId || null;
      await repos.recipes.moveToFolder(userId, recipeId, folder);
      await repos.recipes.setTags(userId, recipeId, tagIds);
      onSaved();
      onClose();
    } catch {
      setError(saveFailed);
    }
  }

  return (
    <Modal
      title={`Organize ${title}`}
      onClose={onClose}
      onSubmit={save}
      actions={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </>
      }
    >
      <FolderSelect
        label="Section"
        none="No section"
        folders={folders}
        value={folderId}
        onChange={(value) => {
          setFolderId(value);
          setError("");
        }}
      >
        <option value={NEW_FOLDER}>New section…</option>
      </FolderSelect>
      {folderId === NEW_FOLDER && (
        <label className="field">
          New section’s name
          <input
            autoFocus
            value={folderName}
            onChange={(e) => {
              setFolderName(e.target.value);
              setError("");
            }}
          />
        </label>
      )}
      <p role="alert" className="error">
        {error}
      </p>

      <fieldset>
        <legend>Tags</legend>
        {names.length > 0 && (
          <div className="tags">
            {names.map((name) => (
              <label key={name} className="inline">
                <input type="checkbox" checked={chosen.has(normalizeText(name))} onChange={() => toggle(name)} />
                {name}
              </label>
            ))}
          </div>
        )}
        <div className="add-tag">
          <input
            aria-label="New tag"
            placeholder="New tag, like Weeknight"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing || !typed.trim()) return;
              e.preventDefault();
              addTyped();
            }}
          />
          <button type="button" onClick={addTyped}>
            Add tag
          </button>
        </div>
      </fieldset>
    </Modal>
  );
}
