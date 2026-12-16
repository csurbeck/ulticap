import type { Profile, RecipeContent } from "@ulticap/core";
import { useLayoutEffect, useRef, useState } from "react";
import { profileHref, recipeHref, saveFailed, setLocked, settingsHref, useLocked } from "./app.ts";
import { BackupSection } from "./BackupSection.tsx";
import { EditableText } from "./EditableText.tsx";
import type { LibraryRecipe, SharedLibrary } from "./library.ts";
import { Avatar } from "./Nav.tsx";
import { deletePhoto, isUpload, preparePhoto, storePhoto, usePhotoSrc } from "./photos.ts";
import type { SharedProfile } from "./profile.ts";

/** Sharp in its small circle on any screen. */
const PORTRAIT_SIDE = 600;

interface ProfilePageProps extends SharedProfile, Pick<SharedLibrary, "library" | "failed"> {
  reloadLibrary: () => Promise<void>;
  tab: "profile" | "settings";
}

/**
 * The person's own page. Only they see it. If profiles become public, the top part and the
 * recipes are what others would see, and the settings would stay private.
 */
export function ProfilePage(props: ProfilePageProps) {
  const { profile, change, flush, reload, status, library, failed, reloadLibrary, tab } = props;
  const locked = useLocked();
  // The link here can be followed from far down a list.
  useLayoutEffect(() => void window.scrollTo(0, 0), []);

  return (
    <main className="profile">
      {profile && (
        <header className="editing">
          <Portrait
            profile={profile}
            onChange={(photo) => {
              change({ photo });
              return flush();
            }}
          />
          <div className="intro">
            <h1>
              <EditableText
                as="span"
                editable
                label="Your name"
                placeholder="Your name"
                value={profile.name}
                onChange={(name) => change({ name })}
                onDone={(name) => name !== name.trim() && change({ name: name.trim() })}
              />
            </h1>
            {library && (
              <ul className="totals">
                <Total n={library.recipes.length} thing="recipe" />
                <Total n={library.folders.length} thing="section" />
                <Total n={library.tags.length} thing="tag" />
              </ul>
            )}
            <EditableText
              className="about"
              editable
              multiline
              label="About you"
              placeholder="A line about how you like to cook"
              value={profile.about}
              onChange={(about) => change({ about })}
              onDone={(about) => about !== about.trim() && change({ about: about.trim() })}
            />
          </div>
        </header>
      )}
      {status === "failed" && (
        <p role="alert" className="error">
          {saveFailed}
        </p>
      )}
      {failed && (
        <p role="alert" className="error">
          The recipes saved in this browser couldn’t be read.
        </p>
      )}

      <nav className="tabs" aria-label="Profile">
        <a href={profileHref} aria-current={tab === "profile" ? "page" : undefined}>
          Recipes
        </a>
        <a href={settingsHref} aria-current={tab === "settings" ? "page" : undefined}>
          Backup and settings
        </a>
      </nav>

      {tab === "profile" && library && <RecipeGrid recipes={library.recipes} />}
      {tab === "settings" && (
        <>
          {library && (
            <section aria-labelledby="backup">
              <h2 id="backup">Backup</h2>
              <BackupSection
                recipes={library.recipes}
                beforeBackup={flush}
                onRestored={async () => {
                  await Promise.all([reload(), reloadLibrary()]);
                }}
              />
            </section>
          )}
          <section aria-labelledby="editing">
            <h2 id="editing">Editing</h2>
            <label className="choice">
              <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
              <span>
                <strong>Lock recipes</strong>
                <small>Stops them being changed by accident, say while you cook</small>
              </span>
            </label>
          </section>
        </>
      )}
    </main>
  );
}

const Total = ({ n, thing }: { n: number; thing: string }) => (
  <li>
    <strong>{n}</strong> {thing}
    {n !== 1 && "s"}
  </li>
);

/** Every recipe as a square, the last changed first. */
function RecipeGrid({ recipes }: { recipes: LibraryRecipe[] }) {
  if (!recipes.length) return <p className="quiet no-recipes">Your recipes will show here.</p>;
  return (
    <ul className="grid">
      {recipes.map(({ recipe, version: { content } }) => (
        <li key={recipe.id}>
          <a href={recipeHref(recipe.id)}>
            <Cover content={content} />
            <strong>{content.title}</strong>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The recipe's first photo. Without one, what it's made of. */
function Cover({ content }: { content: RecipeContent }) {
  const photo = content.photos?.[0];
  const src = usePhotoSrc(photo?.image ?? "");
  const [broken, setBroken] = useState<string | null>(null);
  if (photo && src && broken !== src) {
    return (
      <span className="cover">
        <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} />
      </span>
    );
  }
  const items = content.ingredients.slice(0, 4).map((i) => i.item);
  return (
    <span className="cover" aria-hidden="true">
      {!(photo && src === undefined) && <span>{items.join(", ")}</span>}
    </span>
  );
}

/** Click it to choose a photo. `onChange` says whether the change was saved. */
function Portrait({ profile, onChange }: { profile: Profile; onChange: (photo: string | null) => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const { photo } = profile;

  async function replace(next: string | null) {
    // The old file goes last, so there's always one the saved profile can show.
    if ((await onChange(next)) && photo && isUpload(photo)) await deletePhoto(photo).catch(() => {});
  }

  async function choose(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const blob = await preparePhoto(file, PORTRAIT_SIDE);
      try {
        await replace(await storePhoto(blob));
      } catch {
        setError("This photo couldn’t be saved.");
      }
    } catch {
      setError("This file couldn’t be read as a photo. Try a JPEG or PNG.");
    }
    setBusy(false);
  }

  return (
    <div className="portrait">
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = ""; // So the same file can be chosen again.
        }}
      />
      <button
        type="button"
        className="circle"
        aria-label={photo ? "Change your photo" : "Add a photo of you"}
        title={photo ? "Change photo" : "Add a photo"}
        onClick={() => fileInput.current!.click()}
      >
        <Avatar profile={profile} />
      </button>
      {photo && (
        <button type="button" onClick={() => void replace(null)} aria-label="Remove your photo">
          Remove
        </button>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
