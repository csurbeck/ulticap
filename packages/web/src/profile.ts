import type { Profile } from "@ulticap/core";
import { useEffect, useRef, useState } from "react";
import { repos, userId } from "./app.ts";

type Changes = Partial<Omit<Profile, "userId">>;
const PAUSE_MS = 800;

export type SharedProfile = ReturnType<typeof useProfile>;

/** The profile, saved as it's changed. Anything waiting is saved at once when the page closes. */
export function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "failed">("");
  const waiting = useRef<Changes>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const reload = () => repos.profiles.get(userId).then(setProfile, () => setStatus("failed"));

  /** Whether it was saved. What couldn't be is tried again with the next change. */
  async function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    const changes = waiting.current;
    if (Object.keys(changes).length === 0) return true;
    waiting.current = {};
    try {
      await repos.profiles.save(userId, changes);
      setStatus("saved");
      return true;
    } catch {
      waiting.current = { ...changes, ...waiting.current };
      setStatus("failed");
      return false;
    }
  }

  function change(changes: Changes) {
    waiting.current = { ...waiting.current, ...changes };
    setProfile((current) => current && { ...current, ...changes });
    setStatus("saving");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), PAUSE_MS);
  }

  useEffect(() => {
    void reload();
    const leaving = () => void flush();
    window.addEventListener("pagehide", leaving);
    return () => {
      window.removeEventListener("pagehide", leaving);
      leaving();
    };
  }, []);

  return { profile, change, flush, reload, status };
}
