import {
  describeTime,
  describeYield,
  folderTree,
  formatEquipmentLine,
  formatIngredientLine,
  optionalSections,
  scaleContent,
  type Folder,
  type Ingredient,
  type OptionalSection,
  type Photo,
  type RecipeWithVersion,
} from "@ulticap/core";
import { useEffect, useRef, useState } from "react";
import { justCreated, sectionInfo, setLocked, useLocked } from "./app.ts";
import { headingTitle, isHeading, tidyEquipment, tidyIngredient, tidyTime, tidyYield, type Draft } from "./draft.ts";
import { EditableText, fractionNodes, type LineRegistry } from "./EditableText.tsx";
import type { LibraryRecipe } from "./library.ts";
import { LineList } from "./LineList.tsx";
import { PhotoDialog } from "./PhotoDialog.tsx";
import { usePhotoSrc } from "./photos.ts";
import { useAutosave, type SaveStatus } from "./useAutosave.ts";

const SCALES = [
  { factor: 0.5, label: "½×", name: "Half" },
  { factor: 1, label: "1×", name: "As written" },
  { factor: 2, label: "2×", name: "Double" },
];

const STATUS: Record<SaveStatus, string> = {
  saving: "Saving…",
  saved: "Saved",
  failed: "Not saved. The browser’s storage may be full or turned off.",
  conflict: "Not saved. This recipe was changed in another tab; reload to see it.",
};

interface RecipeViewProps {
  recipe: LibraryRecipe;
  folders: Folder[];
  onOrganize: () => void;
  onSaved: (saved: RecipeWithVersion) => void;
  /** On its own page, rather than beside the list, it needs a way back. */
  backLink: boolean;
}

/**
 * A recipe, laid out like a cookbook page. Unless it's locked, any of it can be clicked and
 * edited where it is, and changes save as they're made.
 */
export function RecipeView({ recipe: entry, folders, onOrganize, onSaved, backLink }: RecipeViewProps) {
  const { recipe, tags } = entry;
  const locked = useLocked();
  const [factor, setFactor] = useState(1);
  const [photoDialog, setPhotoDialog] = useState<{ photo?: Photo } | null>(null);
  const { draft, setDraft, content: current, status, problems, flush } = useAutosave(entry, onSaved);
  const [changed, setChanged] = useState(false);
  const registry = useRef<LineRegistry>(new Map()).current;
  const article = useRef<HTMLElement>(null);

  // Amounts are stored at 1×, so editing only happens there.
  const editing = !locked && factor === 1;
  const content = scaleContent(current, factor);
  const [leadPhoto, ...morePhotos] = content.photos ?? [];
  const folderPath = folderTree(folders).find((e) => e.folder.id === recipe.folderId)?.path;
  const filedUnder = [folderPath?.join(" / "), tags.map((t) => t.name).join(", ")].filter(Boolean).join(" · ");
  const time = describeTime(content.time);

  const update = (change: Partial<Draft>) => {
    setChanged(true);
    setDraft((d) => ({ ...d, ...change }));
  };
  const text = (key: "title" | "category" | "yieldText" | "timeText", label: string, placeholder: string, tidy?: (t: string) => string) => (
    <EditableText
      as="span"
      editable
      label={label}
      placeholder={placeholder}
      value={draft[key]}
      display={key === "yieldText" ? fractionNodes : undefined}
      onChange={(value) => update({ [key]: value })}
      onDone={(value) => {
        const tidied = tidy ? tidy(value) : value.replace(/\s+/g, " ").trim();
        if (tidied !== draft[key]) update({ [key]: tidied });
      }}
    />
  );

  useEffect(() => {
    if (justCreated.id !== recipe.id) return;
    justCreated.id = null;
    requestAnimationFrame(() => article.current?.querySelector<HTMLElement>(".lines.editing .text")?.focus());
  }, []);

  function toggleLock() {
    if (!locked) {
      (document.activeElement as HTMLElement | null)?.blur();
      flush();
    }
    setLocked(!locked);
  }

  const savePhoto = (photo: Photo) => {
    const photos = draft.photos ?? [];
    update({ photos: photos.some((p) => p.id === photo.id) ? photos.map((p) => (p.id === photo.id ? photo : p)) : [...photos, photo] });
  };
  const figure = (photo: Photo) => (
    <PhotoFigure
      key={photo.id}
      photo={photo}
      editing={editing}
      onEdit={() => setPhotoDialog({ photo })}
      onCaption={(label) => savePhoto({ ...photo, label: label || null })}
    />
  );

  /** Ingredients are numbered within each group, as on the printed page. */
  const numberOf = (index: number) => {
    if (!draft.ingredientsOrdered || isHeading(draft.ingredients[index]?.text ?? "")) return undefined;
    let n = 0;
    for (let i = index; i >= 0 && !isHeading(draft.ingredients[i]?.text ?? ""); i--) n++;
    return n;
  };

  return (
    <>
      <header className="bar">
        {backLink && <a href="#/">Your recipes</a>}
        <span className="links">
          <span role="status" className={status === "failed" || status === "conflict" ? "error" : undefined}>
            {changed || status !== "saved" ? STATUS[status] : ""}
          </span>
          <button onClick={onOrganize}>Organize</button>
          <button className="lock" onClick={toggleLock} title={locked ? "Allow changes" : "Stop changes, say while cooking"}>
            <LockIcon locked={locked} />
            {locked ? "Unlock" : "Lock"}
          </button>
        </span>
      </header>

      <article ref={article} className={editing ? "reading editing" : "reading"}>
        {leadPhoto && figure(leadPhoto)}

        <header>
          {editing ? (
            <p className="category">{text("category", "Category", "Category, like Dessert")}</p>
          ) : (
            content.category && <p className="category">{content.category}</p>
          )}
          <h1>{editing ? text("title", "Title", "Recipe title") : content.title}</h1>
          {editing && <FieldProblem message={problems.title} />}
          {draft.description !== null &&
            (editing ? (
              <div className="blurb">
                <EditableText
                  editable
                  multiline
                  label="Blurb"
                  placeholder="A few words about this recipe"
                  value={draft.description}
                  onChange={(description) => update({ description })}
                  onDone={(value) => value !== value.trim() && update({ description: value.trim() })}
                />
              </div>
            ) : (
              content.description && <p className="blurb">{content.description}</p>
            ))}
          {editing ? (
            <>
              <p className="facts">
                <strong>{text("yieldText", "Makes", "Serves 4", tidyYield)}</strong>
                <span>{text("timeText", "Time", "How long it takes", tidyTime)}</span>
              </p>
              <FieldProblem message={problems.yield} />
              <FieldProblem message={problems.time} />
            </>
          ) : (
            (content.yield || time) && (
              <p className="facts">
                {content.yield && <strong><Fractions text={describeYield(content.yield)} /></strong>}
                {time && <span>{time}</span>}
              </p>
            )
          )}
          {recipe.source && (
            <p className="quiet source">
              From{" "}
              <a href={recipe.source.url} target="_blank" rel="noreferrer">
                {recipe.source.siteName}
              </a>
              {recipe.source.author && recipe.source.author !== recipe.source.siteName && `, by ${recipe.source.author}`}
            </p>
          )}
          {filedUnder && <p className="quiet filed">{filedUnder}</p>}
        </header>

        <div className="spread">
          <section aria-labelledby="ingredients">
            <h2 id="ingredients">Ingredients</h2>
            <fieldset className="scale">
              <legend>Scale</legend>
              {SCALES.map((scale) => (
                <label key={scale.factor}>
                  <input
                    type="radio"
                    name="scale"
                    aria-label={scale.name}
                    checked={factor === scale.factor}
                    onChange={() => {
                      (document.activeElement as HTMLElement | null)?.blur();
                      setFactor(scale.factor);
                    }}
                  />
                  <span>{scale.label}</span>
                </label>
              ))}
            </fieldset>
            <p role="status" className="scale-note">
              {factor !== 1 &&
                `Times, and any amounts written in the method, are for the original size.${locked ? "" : " Switch back to 1× to make changes."}`}
            </p>
            {editing ? (
              <LineList
                as={draft.ingredientsOrdered ? "ol" : "ul"}
                className="lines"
                name="Ingredient"
                placeholder="1 cup flour, sifted"
                lines={draft.ingredients}
                onChange={(ingredients) => update({ ingredients })}
                registry={registry}
                lineClass={(line) => (isHeading(line) ? "heading-line" : undefined)}
                numberOf={numberOf}
                display={(line) => (isHeading(line) ? [document.createTextNode(headingTitle(line))] : fractionNodes(line))}
                tidy={tidyIngredient}
              />
            ) : (
              <>
                {content.ingredients.length === 0 && <p className="quiet">No ingredients yet.</p>}
                <IngredientList rows={content.ingredients.filter((r) => r.sectionId === null)} ordered={content.ingredientsOrdered} />
                {content.sections.map((group) => (
                  <div key={group.id}>
                    <h3>{group.title}</h3>
                    <IngredientList rows={content.ingredients.filter((r) => r.sectionId === group.id)} ordered={content.ingredientsOrdered} />
                  </div>
                ))}
              </>
            )}
            {editing && draft.equipment ? (
              <>
                <h2>Equipment</h2>
                <LineList
                  as="ul"
                  className="lines equipment"
                  name="Equipment"
                  placeholder="Rolling pin, or anything to get out first"
                  lines={draft.equipment}
                  onChange={(equipment) => update({ equipment })}
                  registry={registry}
                  tidy={tidyEquipment}
                />
              </>
            ) : (
              !!content.equipment?.length && (
                <>
                  <h2>Equipment</h2>
                  <ul className="lines">
                    {content.equipment.map((row) => (
                      <li key={row.id}>{formatEquipmentLine(row)}</li>
                    ))}
                  </ul>
                </>
              )
            )}
          </section>

          <section aria-labelledby="method">
            <h2 id="method">Method</h2>
            {editing ? (
              <LineList
                as="ol"
                className="steps"
                name="Step"
                placeholder="What to do first"
                lines={draft.steps}
                onChange={(steps) => update({ steps })}
                registry={registry}
                multiline
              />
            ) : (
              <>
                {content.steps.length === 0 && <p className="quiet">No steps yet.</p>}
                <ol className="steps">
                  {content.steps.map((step) => (
                    <li key={step.id}>{step.text}</li>
                  ))}
                </ol>
              </>
            )}
          </section>
        </div>

        {morePhotos.map(figure)}

        {editing && (
          <PageTools
            draft={draft}
            update={update}
            onAddPhoto={() => setPhotoDialog({})}
            onAdded={(section) =>
              requestAnimationFrame(() => {
                const target = section === "description" ? ".blurb .text" : section === "equipment" ? ".equipment.editing .text" : null;
                if (target) article.current?.querySelector<HTMLElement>(target)?.focus();
                if (section === "photos") setPhotoDialog({});
              })
            }
          />
        )}
      </article>

      {photoDialog && (
        <PhotoDialog
          photo={photoDialog.photo}
          onClose={() => setPhotoDialog(null)}
          onSave={savePhoto}
          onDelete={photoDialog.photo && (() => update({ photos: (draft.photos ?? []).filter((p) => p.id !== photoDialog.photo!.id) }))}
        />
      )}
    </>
  );
}

/** The parts of the page that aren't the recipe: adding and removing sections. Only while unlocked. */
function PageTools(props: {
  draft: Draft;
  update: (change: Partial<Draft>) => void;
  onAddPhoto: () => void;
  onAdded: (section: OptionalSection) => void;
}) {
  const { draft, update, onAddPhoto, onAdded } = props;
  const empty = (section: OptionalSection) => {
    const value = draft[section];
    return Array.isArray(value) ? value.every((v) => !("text" in v) || !v.text.trim()) : !value?.trim();
  };
  const add = (section: OptionalSection) => {
    update({ [section]: section === "description" ? "" : [] });
    onAdded(section);
  };
  const missing = optionalSections.filter((s) => draft[s] === null);
  const removable = optionalSections.filter((s) => draft[s] !== null && empty(s));

  return (
    <footer className="page-tools">
      {draft.photos !== null && (
        <button onClick={onAddPhoto}>
          <span aria-hidden="true">+</span> Add a photo
        </button>
      )}
      {missing.map((section) => (
        <button key={section} onClick={() => add(section)}>
          <span aria-hidden="true">+</span> {sectionInfo[section].name}
        </button>
      ))}
      {removable.map((section) => (
        <button key={section} onClick={() => update({ [section]: null })}>
          Remove {sectionInfo[section].name.toLowerCase()}
        </button>
      ))}
      <label className="inline">
        <input
          type="checkbox"
          checked={draft.ingredientsOrdered}
          onChange={(e) => update({ ingredientsOrdered: e.target.checked })}
        />
        Number the ingredients
      </label>
    </footer>
  );
}

function PhotoFigure(props: { photo: Photo; editing: boolean; onEdit: () => void; onCaption: (label: string) => void }) {
  const { photo, editing, onEdit, onCaption } = props;
  const src = usePhotoSrc(photo.image);
  return (
    <figure>
      {src && <img src={src} alt={photo.alt} referrerPolicy="no-referrer" />}
      {src === null && <p className="quiet photo-missing">This photo was added in another browser, or has been cleared from this one.</p>}
      {editing ? (
        <figcaption>
          <EditableText
            as="span"
            editable
            label="Caption"
            placeholder="Add a caption"
            value={photo.label ?? ""}
            onChange={() => {}}
            onDone={(label) => label.trim() !== (photo.label ?? "") && onCaption(label.trim())}
          />
          <button className="photo-edit" onClick={onEdit}>
            Edit photo
          </button>
        </figcaption>
      ) : (
        photo.label && <figcaption>{photo.label}</figcaption>
      )}
    </figure>
  );
}

function FieldProblem({ message }: { message: string | undefined }) {
  return message ? <p className="error">{message}</p> : null;
}

function LockIcon({ locked }: { locked: boolean }) {
  return (
    <svg width="14" height="16" viewBox="0 0 14 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <rect x="1.5" y="7" width="11" height="8" rx="1.5" />
      <path d={locked ? "M4 7V4.5a3 3 0 0 1 6 0V7" : "M4 7V4.5a3 3 0 0 1 5.8-1.1"} />
    </svg>
  );
}

/** Sets "1 1/2" with a proper built-up fraction. The font feature would shrink whole numbers too. */
function Fractions({ text }: { text: string }) {
  // Splitting on a captured group puts the fractions at the odd positions.
  return text
    .replace(/(\d) (?=\d+\/\d)/g, "$1 ")
    .split(/(\d+\/\d+)/)
    .map((part, i) => (i % 2 ? <span key={i} className="fraction">{part}</span> : part));
}

/** One line per ingredient, as printed in a cookbook: "1 1/2 cups flour, sifted". */
function IngredientList({ rows, ordered }: { rows: Ingredient[]; ordered: boolean }) {
  if (rows.length === 0) return null;
  const List = ordered ? "ol" : "ul";
  return (
    <List className="lines">
      {rows.map((row) => (
        <li key={row.id}>
          <Fractions text={formatIngredientLine(row)} />
        </li>
      ))}
    </List>
  );
}
