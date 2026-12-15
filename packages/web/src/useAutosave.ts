import { VersionConflictError, type RecipeContent, type RecipeWithVersion } from "@ulticap/core";
import { useEffect, useRef, useState } from "react";
import { repos, userId } from "./app.ts";
import { readDraft, toDraft, type Draft } from "./draft.ts";

/** How long typing has to pause before a save. Each save is a version in the recipe's history. */
const PAUSE_MS = 800;

export type SaveStatus = "saved" | "saving" | "failed" | "conflict";

/**
 * Holds what's on the page and saves it as it changes, so there's no Save button. Whatever is
 * waiting is saved straight away when the recipe closes or the page goes away.
 */
export function useAutosave(start: RecipeWithVersion, onSaved: (saved: RecipeWithVersion) => void) {
  const [draft, setDraftState] = useState(() => toDraft(start.version.content));
  const [status, setStatus] = useState<SaveStatus>("saved");
  const latest = useRef(draft);
  const saved = useRef<{ versionId: string; content: RecipeContent }>({
    versionId: start.version.id,
    content: start.version.content,
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const notify = useRef(onSaved);
  notify.current = onSaved;

  function flush() {
    clearTimeout(timer.current);
    timer.current = undefined;
    const { content } = readDraft(latest.current, saved.current.content);
    if (JSON.stringify(content) === JSON.stringify(saved.current.content)) return setStatus((s) => (s === "saving" ? "saved" : s));
    // With browser storage, save() does its work before it returns, so this finishes even as the page closes.
    repos.recipes.save(userId, start.recipe.id, { content, expectedVersionId: saved.current.versionId }).then(
      (result) => {
        saved.current = { versionId: result.version.id, content: result.version.content };
        setStatus("saved");
        notify.current(result);
      },
      (e) => setStatus(e instanceof VersionConflictError ? "conflict" : "failed"),
    );
  }

  function setDraft(change: (draft: Draft) => Draft) {
    latest.current = change(latest.current);
    setDraftState(latest.current);
    setStatus((s) => (s === "conflict" ? s : "saving"));
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, PAUSE_MS);
  }

  useEffect(() => {
    const leaving = () => timer.current !== undefined && flush();
    window.addEventListener("pagehide", leaving);
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("beforeunload", leaving);
      leaving();
    };
  }, []);

  const { content, problems } = readDraft(draft, saved.current.content);
  return { draft, setDraft, content, status, problems, flush };
}
