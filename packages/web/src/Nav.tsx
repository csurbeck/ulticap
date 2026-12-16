import type { Profile } from "@ulticap/core";
import type { CSSProperties } from "react";
import { profileHref } from "./app.ts";
import { usePhotoSrc } from "./photos.ts";

const STOPS = ["add", "recipes", "profile"] as const;

interface NavProps {
  /** Where the highlight is. It slides there when this changes. */
  at: (typeof STOPS)[number];
  recipesHref: string;
  profile: Profile | null;
  onAdd: () => void;
}

/** The main navigation, at the top of every page: new recipe, recipes, profile. */
export function Nav({ at, recipesHref, profile, onAdd }: NavProps) {
  return (
    <nav className="main-nav" aria-label="Main" style={{ "--stop": STOPS.indexOf(at) } as CSSProperties}>
      <button type="button" onClick={onAdd} aria-label="New recipe" aria-haspopup="dialog" title="New recipe">
        <svg width="26" height="26" viewBox="0 0 26 26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
          <path d="M13 3v20M3 13h20" />
        </svg>
      </button>
      <a href={recipesHref} aria-label="Your recipes" title="Your recipes" aria-current={at === "recipes" ? "page" : undefined}>
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
          <rect x="2" y="1.5" width="22" height="23" rx="4" />
          <path d="M5 11.5V6a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 21 6v5.5zM5 7h16M5 9.25h16" />
        </svg>
      </a>
      <a href={profileHref} aria-label="Your profile" title="Your profile" aria-current={at === "profile" ? "page" : undefined}>
        <Avatar profile={profile} />
      </a>
    </nav>
  );
}

/** Their photo, or the first letter of their name, or a figure until there's either. */
export function Avatar({ profile }: { profile: Profile | null }) {
  const src = usePhotoSrc(profile?.photo ?? "");
  const initial = [...(profile?.name ?? "")][0]?.toUpperCase();
  return (
    <span className="avatar" aria-hidden="true">
      {profile?.photo && src ? (
        <img src={src} alt="" />
      ) : (
        (initial ?? (
          <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="14" cy="11" r="4" />
            <path d="M6.5 22.5a7.5 7.5 0 0 1 15 0" />
          </svg>
        ))
      )}
    </span>
  );
}
