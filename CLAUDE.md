# Ulticap

A recipe platform: a personal recipe tracker first, with forks ("save and customize someone
else's recipe"), menus and events to come. The design and its decisions are in
`docs/design/data-model.md`; read it before changing the data model, and keep it up to date.

## Layout

npm workspaces (pnpm isn't installed). Strict TypeScript, Zod, Vitest.

- `packages/core`: schemas, domain logic (amounts, ranges, scaling, line parsing, diff, forks,
  popular edits, search, folder tree, reading recipes from web pages and pasted text) and repositories (in-memory
  and localStorage). No DOM or Node APIs: its tsconfig has no DOM lib or Node types, so using them
  fails the typecheck. The clock, id generator and storage are passed in.
- `packages/db`: Postgres migrations and the popular-edits aggregation, tested on PGlite. There
  is no backend yet.
- `packages/theme/fonts.css`: the only place fonts are chosen (`--font-serif`, `--font-sans`,
  `--font-accent`). `--font-accent` (Cormorant Garamond) is italic only.
- `packages/server`: fetches a web page and returns the recipe on it (`POST /api/import`). There's
  no separate server to run: `packages/web/vite.config.ts` serves it alongside the app. Changes to
  it, or to `core` code it uses, need the dev server restarted.
- `packages/web`: the React + Vite prototype. All styling is in `src/styles.css`.

## Commands

- `npm run dev` starts the app at http://localhost:5180 (`.claude/launch.json` has it as `web`).
- `npm test`, `npm run typecheck`, and `npm run build -w @ulticap/web` must all pass.

## Testing in the browser

The user may keep real recipes in http://localhost:5180's localStorage. The Claude app's built-in
browser appears to keep that in memory only, so restarting the app loses it; a recipe has been lost
this way. Never describe recipes there as safely saved. Never seed, change or clear
data there. Test on another local address with its own storage, such as
http://check.localhost:5180, and clear it afterwards. A browser tab in the background throttles
animation frames, so a check that waits on one may need the tab in front.

## Things that aren't obvious from the code

- The app calls folders "sections"; the code and database say folder. They are unrelated to a
  recipe page's optional sections (blurb, photos, equipment) and to ingredient groups.
- Recipe versions are immutable. Stored amounts are always 1×; scaling happens on display, and
  editing pauses at other scales.
- Recipes are edited in place on the recipe page (`RecipeView.tsx`, `draft.ts`,
  `EditableText.tsx`, `LineList.tsx`). Each line is text written exactly as the page shows it and
  parsed back by `core/src/domain/lines.ts`; a line ending in a colon starts an ingredient group.
  Changes autosave, and each save is a version. Lock is one setting per browser.
- Uploaded photos are in IndexedDB (`photos.ts`), and the recipe holds only `upload:<id>`. Clearing
  test data means clearing both localStorage and the `ulticap` IndexedDB database.
- `Routes.tsx` holds the main navigation (`Nav.tsx`: new recipe, recipes, profile), the new recipe
  windows, and the library and profile that the pages share.
- A backup file (`core/src/repo/backup.ts`, `web/src/backup.ts`) must stay readable: changing a
  stored schema means old backups still have to load. Restoring never removes anything.
- The locked page must look identical to the unlocked one. Check spacing in both after any
  style change.
- The list and the open recipe sit side by side from 48rem (`useSideBySide` in `app.ts` and the
  breakpoint in `styles.css` must match); sections and tags get their own column from 80rem.

## Ideas for later

Saving and customizing others' recipes (the logic exists; there are no screens), moving
uploaded photos from the browser to file storage, a version history view that merges
autosaved versions, and a policy for forks when an author erases their account.
