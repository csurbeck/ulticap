import { createLocalRepositories, type OptionalSection } from "@ulticap/core";
import { useSyncExternalStore } from "react";

export const repos = createLocalRepositories({
  storage: window.localStorage,
  newId: () => crypto.randomUUID(),
});

/** There are no accounts yet, so each browser is one user. */
export const userId = (() => {
  const saved = localStorage.getItem("ulticap.user");
  if (saved) return saved;
  const id = crypto.randomUUID();
  localStorage.setItem("ulticap.user", id);
  return id;
})();

export const sectionInfo: Record<OptionalSection, { name: string; hint: string }> = {
  description: { name: "Blurb", hint: "A short introduction or the story behind it" },
  photos: { name: "Photos", hint: "The finished dish, or steps along the way" },
  equipment: { name: "Equipment", hint: "Pans, tools and anything else to get out first" },
};

export const saveFailed = "This couldn’t be saved. The browser’s storage may be full or turned off.";

// Navigation: "#/recipe/<id>" opens a recipe, "#/profile" and "#/settings" the profile, anything else is the list.

let currentHash = location.hash;

function subscribe(onChange: () => void) {
  const handle = () => {
    currentHash = location.hash;
    onChange();
  };
  window.addEventListener("hashchange", handle);
  return () => window.removeEventListener("hashchange", handle);
}

/** The recipe that's open. Old "/edit" links still open it, since recipes are edited in place. */
export function useRoute(): { recipeId: string | null; page: "recipes" | "profile" | "settings" } {
  const hash = useSyncExternalStore(subscribe, () => currentHash);
  const match = /^#\/recipe\/([^/]+)(\/edit)?$/.exec(hash);
  return { recipeId: match?.[1] ?? null, page: hash === profileHref ? "profile" : hash === settingsHref ? "settings" : "recipes" };
}

/** There's room for the list and a recipe side by side. Matches the breakpoint in styles.css. */
const sideBySide = window.matchMedia("(min-width: 48rem)");

export function useSideBySide(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      sideBySide.addEventListener("change", onChange);
      return () => sideBySide.removeEventListener("change", onChange);
    },
    () => sideBySide.matches,
  );
}

export const profileHref = "#/profile";
export const settingsHref = "#/settings";
export const recipeHref = (id: string) => `#/recipe/${id}`;

// Locking stops recipes being changed by accident, say while cooking. It's one setting for the
// whole app, remembered in this browser.

const LOCK_KEY = "ulticap.locked";
const lockListeners = new Set<() => void>();

export function setLocked(locked: boolean) {
  localStorage.setItem(LOCK_KEY, locked ? "1" : "0");
  lockListeners.forEach((listener) => listener());
}

export function useLocked(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      lockListeners.add(onChange);
      return () => lockListeners.delete(onChange);
    },
    () => localStorage.getItem(LOCK_KEY) === "1",
  );
}

/** A recipe that was just made opens with the cursor in its ingredients. */
export const justCreated = { id: null as string | null };
