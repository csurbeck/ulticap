import { normalizeText, NotAllowedError, withSubfolders, type Folder, type Tag } from "@ulticap/core";
import { useState } from "react";
import { repos, saveFailed, userId } from "./app.ts";
import { FolderSelect } from "./FolderSelect.tsx";
import { Modal } from "./Modal.tsx";

/** Two folders in the same place can't share a name, or they couldn't be told apart. */
export function folderNameProblem(folders: Folder[], name: string, parentId: string | null, selfId?: string) {
  if (!name.trim()) return "Give the section a name";
  const taken = folders.some(
    (f) => f.id !== selfId && f.parentId === parentId && normalizeText(f.name) === normalizeText(name),
  );
  return taken ? `There’s already a section called “${name.trim()}” here` : "";
}

interface FolderDialogProps {
  folders: Folder[];
  /** Leave out to make a new folder. */
  folder?: Folder | undefined;
  /** Where a new folder starts out. */
  parentId?: string | null | undefined;
  onClose: () => void;
  onSaved: (folder: Folder | null) => void;
}

export function FolderDialog({ folders, folder, parentId, onClose, onSaved }: FolderDialogProps) {
  const [name, setName] = useState(folder?.name ?? "");
  const [parent, setParent] = useState((folder ? folder.parentId : parentId) ?? "");
  const [error, setError] = useState("");
  const inside = folder ? withSubfolders(folders, folder.id) : new Set<string>();

  async function save() {
    const problem = folderNameProblem(folders, name, parent || null, folder?.id);
    if (problem) return setError(problem);
    try {
      let saved: Folder;
      if (folder) {
        saved = await repos.folders.rename(userId, folder.id, name);
        if (saved.parentId !== (parent || null)) saved = await repos.folders.move(userId, folder.id, parent || null);
      } else {
        saved = await repos.folders.create(userId, name, parent || null);
      }
      onSaved(saved);
      onClose();
    } catch {
      setError(saveFailed);
    }
  }

  async function remove() {
    const subfolders = inside.size > 1 ? " Sections inside it move to the top level." : "";
    if (!confirm(`Delete the section “${folder!.name}”? Its recipes are kept, under All recipes.${subfolders}`)) return;
    try {
      await repos.folders.remove(userId, folder!.id);
      onSaved(null);
      onClose();
    } catch {
      setError(saveFailed);
    }
  }

  return (
    <Modal
      title={folder ? "Edit section" : "New section"}
      onClose={onClose}
      onSubmit={save}
      actions={<DialogActions onClose={onClose} onDelete={folder && remove} deleteLabel="Delete section" />}
    >
      <NameField value={name} onChange={setName} error={error} clearError={() => setError("")} />
      <FolderSelect
        label="Inside"
        none="Top level"
        // A folder can't go inside itself.
        folders={folders.filter((f) => !inside.has(f.id))}
        value={parent}
        onChange={(value) => {
          setParent(value);
          setError("");
        }}
      />
    </Modal>
  );
}

export function TagDialog({ tag, onClose, onSaved }: { tag: Tag; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(tag.name);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) return setError("Give the tag a name");
    try {
      await repos.tags.rename(userId, tag.id, name);
      onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof NotAllowedError ? `You already have a tag called “${name.trim()}”` : saveFailed);
    }
  }

  async function remove() {
    if (!confirm(`Delete the tag “${tag.name}”? It comes off every recipe, and the recipes are kept.`)) return;
    try {
      await repos.tags.remove(userId, tag.id);
      onSaved();
      onClose();
    } catch {
      setError(saveFailed);
    }
  }

  return (
    <Modal
      title="Edit tag"
      onClose={onClose}
      onSubmit={save}
      actions={<DialogActions onClose={onClose} onDelete={remove} deleteLabel="Delete tag" />}
    >
      <NameField value={name} onChange={setName} error={error} clearError={() => setError("")} />
    </Modal>
  );
}

function NameField(props: { value: string; onChange: (value: string) => void; error: string; clearError: () => void }) {
  return (
    <>
      <label className="field">
        Name
        <input
          autoFocus
          value={props.value}
          onChange={(e) => {
            props.onChange(e.target.value);
            props.clearError();
          }}
          aria-invalid={!!props.error}
          aria-describedby="name-error"
        />
      </label>
      <p id="name-error" role="alert" className="error">
        {props.error}
      </p>
    </>
  );
}

function DialogActions(props: { onClose: () => void; onDelete: (() => void) | undefined; deleteLabel: string }) {
  return (
    <>
      {props.onDelete && (
        <button type="button" className="delete" onClick={props.onDelete}>
          {props.deleteLabel}
        </button>
      )}
      <button type="button" onClick={props.onClose}>
        Cancel
      </button>
      <button className="primary">Save</button>
    </>
  );
}
