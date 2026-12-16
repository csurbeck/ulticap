import type { RestoreResult } from "@ulticap/core";
import { useRef, useState } from "react";
import { downloadBackup, lastBackup, openBackup, restoreFile, type BackupFile } from "./backup.ts";
import type { LibraryRecipe } from "./library.ts";
import { Modal } from "./Modal.tsx";

interface BackupSectionProps {
  recipes: LibraryRecipe[];
  /** Saves anything still waiting, so the backup has it. */
  beforeBackup: () => Promise<unknown>;
  onRestored: () => Promise<void>;
}

/** Saves everything to a file, or brings it back from one. */
export function BackupSection({ recipes, beforeBackup, onRestored }: BackupSectionProps) {
  const [chosen, setChosen] = useState<BackupFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  /** Runs one thing at a time, with `failure` shown if it can't be done. */
  async function run(work: () => Promise<void>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch {
      setError(failure);
    }
    setBusy(false);
  }

  const download = () =>
    run(async () => {
      await beforeBackup();
      const { backup, missingPhotos } = await downloadBackup();
      setMessage(
        `Your backup of ${count(backup.recipes.length, "recipe")} is in your downloads. Keep a copy somewhere other than this device.` +
          (missingPhotos ? ` ${count(missingPhotos, "photo")} couldn’t be found in this browser, so they aren’t in it.` : ""),
      );
    }, "The backup couldn’t be made.");

  const choose = (file: File | undefined) =>
    file &&
    run(async () => {
      const opened = await openBackup(file);
      if (opened) setChosen(opened);
      else setError("This isn’t an Ulticap backup, or the file is damaged.");
    }, "This file couldn’t be read.");

  const restore = (file: BackupFile) =>
    run(async () => {
      const result = await restoreFile(file);
      await onRestored();
      setChosen(null);
      setMessage(describeRestore(result));
    }, "The recipes couldn’t be restored. The browser’s storage may be full or turned off.");

  const last = lastBackup();
  const changed = last ? recipes.filter((r) => r.recipe.updatedAt > last).length : 0;
  return (
    <div>
      <input
        ref={fileInput}
        type="file"
        hidden
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = ""; // So the same file can be chosen again.
        }}
      />
      <p>{last ? `Last backed up ${day(last)}` : "Not backed up yet"}</p>
      <p className="aside">
        {!last
          ? "Your recipes are only in this browser"
          : changed
            ? `${count(changed, "recipe")} added or changed since`
            : "No recipes have changed since"}
      </p>
      <p className="text-buttons">
        <button type="button" onClick={() => void download()}>
          Download a backup
        </button>
        <button type="button" onClick={() => fileInput.current!.click()}>
          Restore from a backup
        </button>
      </p>
      {!chosen && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <p role="status">{message}</p>

      {chosen && (
        <Modal
          title="Restore this backup?"
          onClose={() => setChosen(null)}
          onSubmit={() => void restore(chosen)}
          actions={
            <>
              <button type="button" onClick={() => setChosen(null)} disabled={busy}>
                Cancel
              </button>
              <button className="primary" aria-disabled={busy}>
                {busy ? "Restoring…" : "Restore"}
              </button>
            </>
          }
        >
          <p>
            It’s from {day(chosen.backup.createdAt)} and has {contents(chosen)}.
          </p>
          <p className="quiet">
            Anything missing here is added, including recipes you’ve deleted since. Nothing here is removed, and
            changes you’ve made since are kept.
          </p>
          <p role="alert" className="error">
            {error}
          </p>
        </Modal>
      )}
    </div>
  );
}

const contents = ({ backup, photos }: BackupFile) =>
  list(
    [
      count(backup.recipes.length, "recipe"),
      backup.folders.length > 0 && count(backup.folders.length, "section"),
      backup.tags.length > 0 && count(backup.tags.length, "tag"),
      photos.length > 0 && count(photos.length, "photo"),
    ].filter((part) => part !== false),
  );
const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const list = (parts: string[]) => new Intl.ListFormat("en").format(parts);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

export function describeRestore(result: RestoreResult & { missingPhotos: number }): string {
  const { added, updated, conflicts, missingPhotos } = result;
  const done = [added > 0 && `${count(added, "recipe")} restored`, updated > 0 && `${count(updated, "recipe")} updated`]
    .filter((part) => part !== false)
    .join(", ");
  return [
    done ? `${done}.` : !conflicts.length && "You already had every recipe in this backup.",
    conflicts.length > 0 &&
      `${list(conflicts.map((title) => `“${title}”`))} had different changes in the backup, so ${conflicts.length === 1 ? "the one" : "the ones"} here stayed as ${conflicts.length === 1 ? "it was" : "they were"}.`,
    missingPhotos > 0 && `${count(missingPhotos, "photo")} in the file couldn’t be read.`,
  ]
    .filter(Boolean)
    .join(" ");
}
