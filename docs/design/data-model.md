# Recipe platform: core data model

## Context

We need a data model that a web prototype can use now without a backend, that Postgres can serve later, and that doesn't block menus or events. Forks and "most popular edits" are the hard part, so they drive the design.

**Central idea:** recipe versions are immutable snapshots. A fork starts as a pointer to its parent's version and gets its own version only on first edit. That one choice provides lazy forks, version history and menu pinning.

## 1. Entities

```mermaid
erDiagram
  users ||--o{ recipes : owns
  users ||--o{ folders : owns
  users ||--o{ tags : owns
  folders |o--o{ folders : "parent of"
  folders |o--o{ recipes : contains
  recipes ||--o{ recipe_tags : has
  tags ||--o{ recipe_tags : has
  recipes ||--o{ recipe_versions : "history"
  recipes |o--o{ recipes : "parent of fork"
  recipes ||--o{ recipe_changes : "fork's net diff"
  recipes ||--o| recipe_stats : "counters"
  recipes ||--o{ popular_edits : "precomputed"
```

| Table | Fields |
|---|---|
| `users` | id, display_name, about, photo, created_at (stub; auth is out of scope) |
| `recipes` | id, owner_id, origin (`authored` / `imported` / `fork`), visibility (`private` / `link` / `public`), share_token, folder_id (null = standalone), head_version_id, parent_id, root_id, base_version_id, is_customized, source_url, source_site_name, source_author, published_at, forks_allowed_at, created_at, updated_at, deleted_at |
| `recipe_versions` (immutable) | id, recipe_id, number, content (JSONB), created_by, created_at |
| `folders` | id, owner_id, parent_id, name, position |
| `tags`, `recipe_tags` | id, owner_id, name; recipe_id + tag_id |
| `recipe_changes` | fork_id, parent_id, block_id, field, from_value, to_value, plus target_key, from_key, to_key (normalized, for grouping) |
| `recipe_stats` | recipe_id, save_count, customization_count, refreshed_at |
| `popular_edits` | parent_id, target_key, block_id, field, from_key, to_key, from_value, to_value, fork_count |
| `stats_queue` | id, recipe_id (append-only list of recipes to re-aggregate) |

**Version `content`**, validated by Zod:

- `title`, `category` (optional)
- `description`: the blurb
- `yield`: quantity plus label ("24 cookies", "4 servings"); the quantity scales with the recipe
- `time`: `totalMinutes`, with optional `prepMinutes` and `cookMinutes`
- `ingredientsOrdered`: true when the list must be followed in order, false when order doesn't matter
- `sections[]`: id, title (e.g. "Rolling")
- `ingredients[]`: id, sectionId (or null), amount, item, note
- `steps[]`: id, text
- `photos[]`: id, image (a reference to a stored file, never the image data), label, alt (the text screen readers announce)
- `equipment[]`: id, item, note. Tools rather than inputs, so it doesn't scale.
- Array order is display order.

**Choosing sections.** Metadata, ingredients and steps are on every recipe page. The author picks whether to add a blurb, photos and equipment. For those three, null means "not on the page" and empty means "added but not filled in yet". `blankContent(title, sections)` creates the starting content for a builder. Removing a section clears it from the new version, but earlier versions keep it. Sections appear in a fixed order for now.

**How this maps to the original notes**

| Notes | In this design |
|---|---|
| recipe id, title, date created | `recipes.id`, `content.title`, `recipes.created_at` |
| made-from id | `recipes.parent_id`, plus `root_id` and the exact version it was made from |
| author | `recipes.owner_id` for people on the platform; `source_author` for imported recipes |
| category | `content.category` (new; see question 4) |
| yield, time required | `content.yield`, `content.time` (yield replaces the earlier "servings") |
| ingredients/materials: quantity, unit, type | `ingredients[]`: quantity and unit live together in `amount`; "type" is `item` |
| order-optional or strictly ordered | `content.ingredientsOrdered` (new) |
| steps: objects of text | `steps[]`, each with a stable ID |
| photos: image, label, aria | `photos[]`: image, label, alt (new) |
| equipment, blurb (added later) | `equipment[]`, `description` |

**`amount`** is one of:

- `{ kind: "measured", num, den, unit, base }`
- `{ kind: "to_taste" }`
- `{ kind: "none" }`

Amount details:

- `num/den` is an exact fraction, so 1/3 cup stays exact at any scale. `unit` is what the user typed, resolved through an alias table.
- `base` is derived: integer milligrams, integer microlitres, or a count. So 1 tbsp equals 3 tsp.
- Volume never converts to weight, because that needs ingredient densities.
- Scaling multiplies the fraction. Edits made while viewing at 2x are divided back to 1x before saving, so stored values and diffs are always at 1x.

**Rules the database enforces**

- Public requires `origin = 'authored'` and `forks_allowed_at` set.
- Imported requires `source_url` and `source_site_name`. `source_author` may be empty, since many sites omit it.
- Forks require parent, root and base version; other recipes have none of them.
- A recipe's folder and tags must belong to the same owner.
- One live fork per user per parent.

## 2. Forks and change records

**Add to my collection** checks that the recipe is authored, public and allows forking. It then inserts one `recipes` row: `origin = fork`, private, with head and base both pointing to the parent's current version. No content is copied. Adding the same recipe twice returns the existing fork.

**Saving an edit to a fork**, in one transaction:

1. Check that the editor's expected version is still the head (see section 3).
2. Insert a new version owned by the fork and move its head. Block IDs carry over; new blocks get new IDs.
3. Diff the new head against the **base version** by block ID, after normalizing.
4. Replace all of this fork's `recipe_changes` rows with that diff.
5. Set `is_customized` to whether any rows exist, and append the parent to `stats_queue`.

Change records are therefore a **net diff, not a log**. Each fork gets one vote per field, undoing an edit removes the vote, and "1 tsp" to "1 teaspoon" records nothing. Full history stays in `recipe_versions`.

| Field | Recorded when |
|---|---|
| `amount` | Quantity or unit changes (one field, because 1 tsp to 1 tbsp is one edit) |
| `item`, `note`, `text` | Normalized text differs |
| `removed` | A base block is missing |
| `added` | A block isn't in the base |

**Added rows need different grouping.** Two forks that both add vanilla generate different block IDs, so grouping by `block_id` would never match them. `target_key` is the block ID for changes, and the normalized item (or step text) for additions. Added ingredients group by item and show the most common amount.

**Aggregation**

- `process_stats_queue()` is a database function, so deleting queue entries and recomputing share one transaction. The local implementation exposes the same step as `stats.refresh()`.
- Comparison keys are computed only in TypeScript. SQL groups by the stored keys, so there is one definition of "the same edit".
- A worker takes queued recipes and recomputes `recipe_stats` and `popular_edits` with one group-by over live direct children. Page views read only the precomputed rows.
- The queue is append-only so that an edit committed during a refresh still triggers another one. Writers never update a shared counter row, which would be a bottleneck on a viral recipe.
- Counters and popular edits are slightly delayed as a result.

**Thresholds** are applied at read time, so changing them needs no recompute:

- `perEditMinForks` (default 10): an edit appears once this many forks made it.
- `fullUnlockForks` (default 1,000 saves): all edits appear, down to the privacy floor.
- `privacyFloor` (default 5): never shown below this, even when fully unlocked. Forks are private, and a one-off note could contain something personal.

## 3. Conflicting edits to the same row

| Case | Handling |
|---|---|
| **Forks disagree** (sugar to 150 g in 300 forks, 100 g in 120) | Both are kept as alternatives with their own counts. The result is grouped per row and field, highest first, so the UI can show the top one inline and the rest as "other changes". Values are never averaged. |
| **Some forks change a row, others delete it** | `removed` is listed as another alternative on that row. |
| **Amount and item both change** | Counted separately. The view doesn't claim the same people made both. |
| **The original changes after being forked** | Forks stay on their base version. An edit shows only if its `from` value still matches the original's current value; outdated edits stay stored but hidden. |
| **Same user, two devices** | Save includes the expected version ID. A mismatch returns a conflict error with the current head, and nothing is overwritten. Automatic merging by block ID is possible later. |

## 4. Structure

npm workspaces, because pnpm isn't installed. Strict TypeScript, Zod, Vitest.

```
docs/design/data-model.md
packages/
  core/                 @ulticap/core: no DOM or Node APIs
    src/schema/         Zod schemas; types inferred from them
    src/domain/         amount, units, scale, normalize, diff, fork, popular-edits
    src/repo/           interfaces, errors, local implementation over key-value storage
    src/seed/           invented recipe
    test/
  db/                   @ulticap/db
    migrations/         0001_core.sql, 0002_popular_edits.sql (tables and refresh functions)
    queries/            get_popular_edits.sql
    test/               runs the SQL on PGlite
  theme/                @ulticap/theme: fonts.css, the one place both fonts are chosen
  web/                  @ulticap/web: React prototype, saves to localStorage
    src/form.ts         converts between what is typed and RecipeContent
```

- `core` compiles with no DOM lib and no Node types, so a platform dependency fails the build. The clock, ID generator and storage are passed in; `window.localStorage` fits the storage interface as is.
- Repositories are async and take the acting user's ID: `RecipeRepository` (create, import, get, list, save, publish, addToCollection, move, setTags, versions, popular edits), `FolderRepository`, `TagRepository`.
- There is no Postgres repository yet, since nothing would call it. The migrations and aggregation SQL are still tested.

## Key decisions and tradeoffs

| Decision | Why | Cost |
|---|---|---|
| Version content as JSONB, not a row per ingredient | Always read and written whole; same shape in localStorage; `recipe_changes` is still relational for the group-by | "Find recipes with leeks" will need a derived index table later |
| Plain SQL, no ORM | The design relies on check constraints, partial indexes and a group-by; no backend exists to benefit from an ORM | Row types are maintained by hand when the backend arrives |
| PGlite for SQL tests | Real Postgres in-process; no Postgres or Docker install needed | Doesn't test concurrent workers |
| Soft delete for recipes | Forks and future menus keep working if the original is deleted | Account erasure needs its own process |

**Later features fit without changes here:** a menu item references `recipe_id`, `recipe_version_id` and a scale. Events reference a menu.

## Open questions

Questions marked **Decided** are settled. The rest have a default that the code implements; change any of them here first. **The first five affect the schema or product most.**

1. **Can someone publish their customized fork?** **Decided: no.** A lightly edited copy is still the original author's recipe. See "Later ideas" for substantially changed forks.
2. **Can imported recipes be shared by link?** *Default: yes by link, never public, and never forkable.*
3. **Does "~1,000 forks" mean saves or customized forks?** *Default: saves.*
4. **Is category different from folders and tags?** *Default: yes. It is one optional text label describing the recipe itself ("Dessert"), and forks inherit it. Folders and tags stay personal to each user.*
5. **Does "materials" mean non-food items, such as equipment?** **Decided: no.** Ingredients and materials are the same thing: the inputs. Equipment is a separate concept, the tools that turn inputs into the output, and has its own optional section.
6. Are 10 forks per edit and a privacy floor of 5 right? **Decided: yes, for now.**
7. Do title, category, yield, time, photos, equipment, reordering or section changes count as customization? *Default: no. They are versioned but not recorded as changes, including reordering a strictly ordered list.*
8. Does removing a saved recipe lower the save count and withdraw its edits? *Default: yes.*
9. Can a user keep two forks of the same original? *Default: no.*
10. When an author edits a public recipe, is the edit live immediately? *Default: yes, no drafts.*
11. Are ranges ("2–3 cloves") needed? Importing will hit these quickly. *Default: not yet; it's an optional field to add.*
12. What happens to forks when an author erases their account? *Not decided here; needs a policy.*

## Later ideas

Not built, and nothing here blocks them.

- **Republishing a substantially changed fork.** Once a fork differs enough from its original (perhaps 50%), it is effectively a new recipe and could be published. The fork's base version and change records already hold what a score needs. Still to define: how changes are weighted (swapping the main ingredient matters more than rewording a step), and whether the original is still credited. It would also mean relaxing `public_needs_author_consent` and `canFork()`.
- **Crafts and other projects.** Inputs, tools, steps and an output describe these too. Most of the model is already neutral; the food-specific parts are the `ingredients` name, "to taste", and the unit table, which has no lengths or areas. Unknown units such as "yards" still work, but as plain counts that don't convert.

## Notes

**Search** (`domain/search.ts`) runs over the user's own recipes in memory: every word must start a word in the title, category, ingredients, equipment, tag names or folder names. Title matches come first. Steps and notes aren't searched. A backend would replace this with a Postgres text index.

**Ranges.** A measured amount or a yield can have a `max`, as in "2–3 cloves" or "Serves 4–6". Its `base` is the lower quantity, so ranges are compared and searched by where they start; `amountKey` includes both ends, so changing "2" to "2–3" counts as an edit. Both ends scale.

**Editing in place** (`web/src/draft.ts`, `domain/lines.ts`). The recipe page is the editor: each ingredient, step and equipment item is a line of text written exactly as the page shows it, and is read back into structured content as it changes. A quantity at the start of a line and a unit the app knows become the amount; text after the first comma is the note; a line ending in a colon starts an ingredient group. A line that can't be read keeps its text as the item, so nothing typed is lost. Yield and time that can't be read keep their last saved value and show a hint. Changes save after a short pause in typing, and each save is a new version; versions may need merging once there's a history view. Lock is one setting per browser that turns editing off; editing also pauses at ½× and 2×, because stored amounts are always 1×.

**Behaviours worth knowing:** the app calls folders "sections"; the code and database still say folder. They are unrelated to a recipe's own page sections and ingredient groups. Filing or tagging a recipe doesn't change its updated date. Opening a folder also shows what's in its subfolders. Deleting a folder makes its recipes standalone and moves its subfolders to the top level. Making a link-shared recipe private cancels the old link. Unpublishing keeps existing forks.

**Importing from a link** (`core/domain/import.ts`, `packages/server`). Browsers can't read other sites' pages, so the app sends the address to `POST /api/import`, which fetches the page and reads the schema.org recipe data (JSON-LD) sites publish for search engines. It never reads the page's visible layout, so a page without that data can't be imported. The server stores nothing; the app saves the result as an `imported` recipe with its source. The description isn't copied, because it's the author's own writing rather than the recipe. The photo stays on the original site, and only its address is saved. Steps have no groups here, so a group's name goes at the start of its first step. Importing the same address twice points to the recipe already saved. Because it fetches any address it's given, the server refuses private network addresses (checked on the address actually connected to, including after redirects) and limits size and time. It needs rate limiting and sign-in before it's put on the internet.

**Pasting a recipe** (`core/domain/paste.ts`). Headings such as "Ingredients" and "Method" decide what each pasted line is. Without them, lines starting with an amount are the ingredients and the sentences after them are the method. Introductions, notes and comments are left out, and the window shows what was found before anything is saved. More than 100 lines is treated as a whole web page: the title is then taken from just above the ingredients, and menus after the method are dropped. If the person gives the web address it came from, the recipe is saved as `imported` with that source, so it can't be published. Without one it's `authored`, which relies on people being honest about where a recipe is from; publishing should ask again. Tidying shared with link importing is in `recipe-text.ts`.

**Photos** (`web/src/photos.ts`). `photos[].image` is either a web address or `upload:<id>`, a file kept in the browser's IndexedDB under that id. Recipes stay small because localStorage only holds about 5 MB. A chosen file is redrawn as a JPEG no more than 2000 pixels on its longest side, which also removes hidden details such as where it was taken. Files aren't deleted with their photo, because earlier versions still point to them; a clean-up would have to check every version. A backend would move the files to file storage, keep the same kind of reference, and need to upload them before a recipe can be shared.

**Profile** (`web/src/ProfilePage.tsx`). A name, a photo and a few words, all optional, above a grid of the person's recipes. A second tab has backup and the lock setting. Only the person sees any of it. If profiles become public, the top part and the published recipes are what others would see, and backup and settings have to stay private. Locally it's `profiles` in the stored state; in Postgres it's part of `users`. A profile photo is kept like a recipe's, at up to 600 pixels, but is deleted when it's replaced because nothing else points to it.

**Backup and restore** (`core/repo/backup.ts`, `web/src/backup.ts`). A backup is one text file: the first line is JSON with the person's profile, recipes, every version, sections and tags, and each later line is one photo, so photos can be read one at a time. Deleted recipes are left out. Restoring adds what's missing and never removes anything:

- A recipe that isn't here, or was deleted, comes back. If it was changed after the backup, those changes stay.
- If the backup's history continues from the version here, its later versions are added. If both sides changed, the one here stays and the window names it.
- A section or tag that was deleted comes back with its recipes in it. One with the same name in the same place is treated as the same. Otherwise filing done here isn't touched.
- The profile's name, introduction and photo are filled in only where they're empty.
- The file can come from another browser, where the same person has a different id, so everything restored becomes the current user's.

Photos are restored before recipes, and recipes are saved all at once, so running out of room leaves the recipes as they were. Changes to the stored schemas must still read old backups; a change that can't needs a new `ulticapBackup` number and a conversion.

**Known limitations:** Undo works within a line but not across lines that were split, joined or moved. Uploaded photos exist only in the browser they were added in, unless moved with a backup. Step rewrites rarely match word for word, so popular edits will mostly cover ingredients. Text normalization handles case, spacing and Unicode only, so "egg" and "eggs" count as different.
