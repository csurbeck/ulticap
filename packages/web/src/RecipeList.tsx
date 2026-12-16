import { duration, folderTree, type Folder, type Tag } from "@ulticap/core";
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { recipeHref, repos, userId, useSideBySide } from "./app.ts";
import { FolderDialog, TagDialog } from "./LabelDialogs.tsx";
import { ImportDialog } from "./ImportDialog.tsx";
import { everything, recipesIn, useLibrary, validView, type Library, type View } from "./library.ts";
import { MenuButton } from "./MenuButton.tsx";
import { NewRecipeDialog } from "./NewRecipeDialog.tsx";
import { OrganizeDialog } from "./OrganizeDialog.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import { RecipeView } from "./RecipeView.tsx";
import { StartDialog } from "./StartDialog.tsx";

/** Kept while the app is open, so coming back from a recipe returns to the same place. */
let lastView = everything;

type OpenDialog =
  | { kind: "start" }
  | { kind: "recipe" }
  | { kind: "import" }
  | { kind: "paste"; address: string }
  | { kind: "organize"; recipeId: string; title: string }
  | { kind: "folder"; folder?: Folder }
  | { kind: "tag"; tag: Tag };

const dots = (
  <svg width="16" height="4" viewBox="0 0 16 4" fill="currentColor" aria-hidden="true">
    {[2, 8, 14].map((x) => (
      <circle key={x} cx={x} cy="2" r="1.5" />
    ))}
  </svg>
);

/**
 * The recipe list. With enough room, the chosen recipe is open beside it, or the first one
 * if none is chosen. On a small screen a chosen recipe takes the whole page.
 */
export function RecipeList({ recipeId }: { recipeId: string | null }) {
  const wide = useSideBySide();
  const listScroll = useRef(0);
  const { library, failed, reload, replace } = useLibrary();
  const [chosenView, setChosenView] = useState(lastView);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const setView = (view: View) => {
    lastView = view;
    setChosenView(view);
    // Keep the open recipe if it's still listed. Otherwise open the first one that is.
    const listed = library ? recipesIn(library, view) : [];
    if (recipeId && listed.length && !listed.some((r) => r.recipe.id === recipeId)) location.hash = "#/";
  };
  const close = () => setDialog(null);
  const openNew = async (id: string) => {
    await reload();
    close();
    location.hash = recipeHref(id);
  };

  async function remove(id: string, title: string) {
    if (!confirm(`Delete “${title}”?`)) return;
    await repos.recipes.remove(userId, id);
    if (id === recipeId) location.hash = "#/";
    await reload();
  }

  const view = library ? validView(chosenView, library) : chosenView;
  const folder = library?.folders.find((f) => f.id === view.folderId);
  const recipes = library ? recipesIn(library, view) : [];
  const openId = recipeId ?? (wide ? recipes[0]?.recipe.id : undefined);
  const openRecipe = library?.recipes.find((r) => r.recipe.id === openId);
  const started = !!library && library.recipes.length + library.folders.length > 0;
  const newRecipe = (
    <button className="primary" onClick={() => setDialog({ kind: "start" })}>
      New recipe
    </button>
  );

  // On a small screen the recipe and the list share the page's scroll position.
  useLayoutEffect(() => {
    if (!wide) window.scrollTo(0, recipeId ? 0 : listScroll.current);
  }, [wide, recipeId]);

  const detail = library && openId && (
    openRecipe ? (
      <RecipeView
        key={openId}
        recipe={openRecipe}
        folders={library.folders}
        onOrganize={() =>
          setDialog({ kind: "organize", recipeId: openId, title: openRecipe.version.content.title })
        }
        onSaved={replace}
        backLink={!wide}
      />
    ) : (
      <>
        {!wide && (
          <header className="bar">
            <a href="#/">Your recipes</a>
          </header>
        )}
        <p role="alert">This recipe doesn’t exist in this browser.</p>
      </>
    )
  );

  const dialogs = (
    <>
      {dialog?.kind === "start" && (
        <StartDialog
          onClose={close}
          onImport={() => setDialog({ kind: "import" })}
          onPaste={() => setDialog({ kind: "paste", address: "" })}
          onWrite={() => setDialog({ kind: "recipe" })}
        />
      )}
      {dialog?.kind === "recipe" && (
        <NewRecipeDialog
          folder={folder}
          onClose={close}
          onCreated={openNew}
          onBack={() => setDialog({ kind: "start" })}
        />
      )}
      {dialog?.kind === "import" && (
        <ImportDialog
          recipes={library?.recipes ?? []}
          folder={folder}
          onClose={close}
          onCreated={openNew}
          onBack={() => setDialog({ kind: "start" })}
          onPaste={(address) => setDialog({ kind: "paste", address })}
        />
      )}
      {dialog?.kind === "paste" && (
        <PasteDialog
          recipes={library?.recipes ?? []}
          folder={folder}
          address={dialog.address}
          onClose={close}
          onCreated={openNew}
          onBack={() => setDialog({ kind: dialog.address ? "import" : "start" })}
        />
      )}
      {dialog?.kind === "organize" && (
        <OrganizeDialog recipeId={dialog.recipeId} title={dialog.title} onClose={close} onSaved={reload} />
      )}
      {dialog?.kind === "folder" && (
        <FolderDialog
          folders={library?.folders ?? []}
          folder={dialog.folder}
          parentId={folder?.id}
          onClose={close}
          onSaved={reload}
        />
      )}
      {dialog?.kind === "tag" && <TagDialog tag={dialog.tag} onClose={close} onSaved={reload} />}
    </>
  );

  if (!wide && recipeId && !failed) {
    return (
      <main>
        {detail}
        {dialogs}
      </main>
    );
  }

  return (
    <main className={wide && started ? "panels" : undefined}>
      <header className="bar">
        <h1>Your recipes</h1>
        {started && newRecipe}
      </header>

      {failed && (
        <p role="alert" className="error">
          The recipes saved in this browser couldn’t be read.
        </p>
      )}
      {library && !started && (
        <div className="empty">
          <p>Nothing here yet. Write down the first recipe you want to keep, or import one from a link.</p>
          {newRecipe}
        </div>
      )}

      {library && started && (
        <div className="library">
          <div className="side">
            <Browse library={library} view={view} setView={setView} onNewFolder={() => setDialog({ kind: "folder" })} />
            <Results
              library={library}
              recipes={recipes}
              openId={wide ? openId : undefined}
              onLeave={() => (listScroll.current = window.scrollY)}
              view={view}
              setView={setView}
              menuFor={menuFor}
              setMenuFor={setMenuFor}
              openDialog={setDialog}
              onDelete={remove}
            />
          </div>
          {wide && (
            // Keyed so each recipe starts at its top. Focusable so the keyboard can scroll it.
            <section key={openId} className="detail" aria-label="Recipe" tabIndex={0}>
              {detail}
            </section>
          )}
        </div>
      )}

      {dialogs}
    </main>
  );
}

/** The folder tree and tags. On a phone it folds away behind a button. */
function Browse(props: { library: Library; view: View; setView: (view: View) => void; onNewFolder: () => void }) {
  const { library, view, setView, onNewFolder } = props;
  const [open, setOpen] = useState(false);

  const folderButton = (folderId: View["folderId"], name: string, depth = 0) => (
    <li key={folderId ?? name} style={{ paddingLeft: `${depth}rem` }}>
      <button
        aria-current={view.folderId === folderId ? "true" : undefined}
        onClick={() => {
          setView({ ...view, folderId });
          setOpen(false);
        }}
      >
        {name}
      </button>
    </li>
  );

  return (
    <nav aria-label="Sections and tags" className={open ? "browse open" : "browse"}>
      <button className="reveal" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide sections and tags" : "Sections and tags"}
      </button>
      <div className="choices">
        <h2>Sections</h2>
        <ul>
          {folderButton(null, "All recipes")}
          {folderTree(library.folders).map(({ folder, depth }) => folderButton(folder.id, folder.name, depth))}
        </ul>
        <button className="add" onClick={onNewFolder}>
          <span aria-hidden="true">+</span> New section
        </button>

        {library.tags.length > 0 && (
          <>
            <h2>Tags</h2>
            <ul className="tag-choices">
              {library.tags.map((tag) => {
                const on = view.tagIds.includes(tag.id);
                return (
                  <li key={tag.id}>
                    <button
                      aria-pressed={on}
                      onClick={() =>
                        setView({ ...view, tagIds: on ? view.tagIds.filter((id) => id !== tag.id) : [...view.tagIds, tag.id] })
                      }
                    >
                      {tag.name}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </nav>
  );
}

function Results(props: {
  library: Library;
  recipes: ReturnType<typeof recipesIn>;
  /** The recipe open beside the list, if there is one. */
  openId: string | undefined;
  onLeave: () => void;
  view: View;
  setView: (view: View) => void;
  menuFor: string | null;
  setMenuFor: (id: string | null) => void;
  openDialog: (dialog: OpenDialog) => void;
  onDelete: (id: string, title: string) => void;
}) {
  const { library, recipes, openId, onLeave, view, setView, menuFor, setMenuFor, openDialog, onDelete } = props;
  const panel = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (openId) panel.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [openId]);

  /** Up and down step through the recipes, opening each one. Down also leads out of the search box. */
  function onKeyDown(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!openId || !step || !target.matches("[type=search], .recipes a")) return;
    const stops = [...panel.current!.querySelectorAll<HTMLElement>("[type=search], .recipes a")];
    const next = stops[stops.indexOf(target) + step];
    if (!next) return;
    event.preventDefault();
    next.focus();
    // Replaced, so Back doesn't retrace every recipe passed on the way.
    if (next instanceof HTMLAnchorElement) location.replace(next.hash);
  }

  const folder = folderTree(library.folders).find((e) => e.folder.id === view.folderId);
  const tags = library.tags.filter((t) => view.tagIds.includes(t.id));
  const narrowed = folder !== undefined || tags.length > 0;
  const searching = view.query.trim() !== "";
  const place = [folder?.path.join(" / "), tags.map((t) => t.name).join(" + ")].filter(Boolean).join(", ");

  return (
    <section ref={panel} className="results" aria-label="Recipes" onKeyDown={onKeyDown}>
      <input
        type="search"
        aria-label="Search recipes"
        placeholder="Title, ingredient or tag"
        value={view.query}
        onChange={(e) => setView({ ...view, query: e.target.value })}
      />

      {narrowed && (
        <div className="place">
          <h2>{place}</h2>
          <span className="links">
            {folder && <button onClick={() => openDialog({ kind: "folder", folder: folder.folder })}>Edit section</button>}
            {tags.length === 1 && <button onClick={() => openDialog({ kind: "tag", tag: tags[0]! })}>Edit tag</button>}
            <button onClick={() => setView({ ...everything, query: view.query })}>Show all</button>
          </span>
        </div>
      )}
      <p role="status">
        {(searching || narrowed) && recipes.length > 0 && `${recipes.length} recipe${recipes.length === 1 ? "" : "s"}`}
        {recipes.length === 0 &&
          (searching
            ? `No recipes ${narrowed ? "here " : ""}match “${view.query.trim()}”.`
            : narrowed
              ? "No recipes here yet."
              : "No recipes yet.")}
      </p>

      <ul className="recipes">
        {recipes.map(({ recipe, version: { content }, tags, foundIngredients }) => (
          <li key={recipe.id}>
            <a href={recipeHref(recipe.id)} aria-current={recipe.id === openId ? "page" : undefined} onClick={onLeave}>
              <strong>{content.title}</strong>
              <span>
                {[
                  content.category,
                  content.time && duration(content.time.totalMinutes),
                  searching && foundIngredients.length
                    ? `with ${foundIngredients.join(", ")}`
                    : `${content.ingredients.length} ingredient${content.ingredients.length === 1 ? "" : "s"}`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
              {tags.length > 0 && <small>{tags.map((t) => t.name).join(", ")}</small>}
            </a>
            <MenuButton
              label={`Options for ${content.title}`}
              icon={dots}
              buttonProps={{ className: "dots" }}
              open={menuFor === recipe.id}
              setOpen={(open) => setMenuFor(open ? recipe.id : null)}
              actions={[
                {
                  name: "Organize",
                  run: () => openDialog({ kind: "organize", recipeId: recipe.id, title: content.title }),
                },
                { name: "Delete", run: () => onDelete(recipe.id, content.title) },
              ]}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
