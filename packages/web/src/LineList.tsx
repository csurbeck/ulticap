import { useLayoutEffect, useRef, useState } from "react";
import type { Line } from "./draft.ts";
import { newLine, stripListMarker } from "./draft.ts";
import { EditableText, type LineRegistry } from "./EditableText.tsx";
import { MenuButton } from "./MenuButton.tsx";
import { moveItem } from "./reorder.ts";
import { useRowDrag } from "./useRowDrag.ts";

interface LineListProps {
  lines: Line[];
  onChange: (lines: Line[]) => void;
  /** What one line is called, for screen readers: "Ingredient", "Step". */
  name: string;
  placeholder: string;
  as: "ul" | "ol";
  className: string;
  registry: LineRegistry;
  /** Lines with their own look, such as group headings. */
  lineClass?: (text: string) => string | undefined;
  /** A line's number in an ordered list, or nothing for lines that aren't counted. */
  numberOf?: (index: number) => number | undefined;
  display?: (text: string) => Node[];
  tidy?: (text: string) => string;
  /** Prose lines, like steps, can hold line breaks. */
  multiline?: boolean;
}

const grip = (
  <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
    {[2, 8, 14].flatMap((y) => [2, 8].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.5" />))}
  </svg>
);

/**
 * A list edited like a note: Enter starts a new line, Backspace at the start of a line joins it
 * to the one above, the arrow keys move between lines, and pasting several lines adds them all.
 * Each line has a grip in the margin to drag it, or to open a menu that moves or deletes it.
 */
export function LineList(props: LineListProps) {
  const { lines, onChange, name, placeholder, registry, lineClass, numberOf, display, tidy, multiline } = props;
  const list = useRef<HTMLUListElement & HTMLOListElement>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // The list always has a line to type in. Its id is kept, so typing into it doesn't redraw it.
  const blank = useRef(newLine());
  const shown = lines.length ? lines : [blank.current];
  const drag = useRowDrag({ list, onStart: () => setMenuFor(null), onDrop: (from, to) => move(from, to) });

  // Focus moves as soon as the change is drawn, before the next key press can arrive.
  const pending = useRef<{ id: string; caret: number | "end" } | { handle: number } | null>(null);
  const focus = (id: string, caret: number | "end") => (pending.current = { id, caret });
  useLayoutEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    if ("handle" in target) list.current?.querySelectorAll<HTMLElement>(":scope > .row .handle")[target.handle]?.focus();
    else registry.get(target.id)?.focus(target.caret);
  });
  const set = onChange;

  function move(from: number, to: number) {
    if (to < 0 || to >= shown.length) return;
    set(moveItem(shown, from, to));
    setAnnouncement(`Moved to position ${to + 1} of ${shown.length}`);
    pending.current = { handle: to };
  }

  function remove(index: number) {
    const next = shown.filter((_, i) => i !== index);
    set(next);
    setAnnouncement(`Deleted ${name.toLowerCase()} ${index + 1}`);
    const neighbour = next[Math.min(index, next.length - 1)];
    if (neighbour) focus(neighbour.id, "end");
  }

  const Tag = props.as;
  return (
    <>
      {/* Before the list, so the list stays next to whatever follows it on the page. */}
      <p className="unseen" aria-live="polite">
        {announcement}
      </p>
      <Tag ref={list} className={`${props.className} editing${drag.dragging ? " dragging" : ""}`}>
        {shown.map((line, i) => {
          const label = `${name} ${i + 1}`;
          const { className, style } = drag.rowProps(i);
          const extra = lineClass?.(line.text);
          const number = numberOf?.(i);
          return (
            <li
              key={line.id}
              className={extra ? `${className} ${extra}` : className}
              style={style}
              value={number}
              data-unnumbered={numberOf && number === undefined ? "" : undefined}
            >
              <EditableText
                id={line.id}
                registry={registry}
                editable
                label={label}
                placeholder={i === 0 ? placeholder : undefined}
                value={line.text}
                display={display}
                multiline={multiline}
                onChange={(text) => set(shown.map((l) => (l.id === line.id ? { ...l, text } : l)))}
                onDone={(text) => {
                  const tidied = tidy ? tidy(text) : text.trim();
                  if (tidied !== line.text) set(shown.map((l) => (l.id === line.id ? { ...l, text: tidied } : l)));
                }}
                onSplit={(before, after) => {
                  const added = newLine(after);
                  set([...shown.slice(0, i), { ...line, text: before }, added, ...shown.slice(i + 1)]);
                  focus(added.id, 0);
                }}
                onJoinPrevious={(text) => {
                  const previous = shown[i - 1];
                  if (!previous) return;
                  set([...shown.slice(0, i - 1), { ...previous, text: previous.text + text }, ...shown.slice(i + 1)]);
                  focus(previous.id, previous.text.length);
                }}
                onMove={(direction) => {
                  const next = shown[i + direction];
                  if (next) focus(next.id, direction < 0 ? "end" : 0);
                }}
                onReorder={(direction) => {
                  const to = i + direction;
                  if (to < 0 || to >= shown.length) return;
                  set(moveItem(shown, i, to));
                  focus(line.id, "end");
                }}
                onPasteLines={(before, pasted, after) => {
                  const cleaned = pasted.map(stripListMarker);
                  const texts = [before + cleaned[0], ...cleaned.slice(1, -1), cleaned.at(-1) + after];
                  const added = texts.slice(1).map((text) => newLine(text));
                  set([...shown.slice(0, i), { ...line, text: texts[0]! }, ...added, ...shown.slice(i + 1)]);
                  const last = added.at(-1)!;
                  focus(last.id, last.text.length - after.length);
                }}
              />
              <MenuButton
                label={`Move or delete ${label.toLowerCase()}`}
                icon={grip}
                buttonProps={{
                  className: "handle",
                  title: "Drag to move, or click for options",
                  ...drag.handleProps(i),
                }}
                isClick={drag.isClick}
                open={menuFor === line.id}
                setOpen={(open) => setMenuFor(open ? line.id : null)}
                actions={[
                  { name: "Move up", disabled: i === 0, run: () => move(i, i - 1) },
                  { name: "Move down", disabled: i === shown.length - 1, run: () => move(i, i + 1) },
                  { name: "Delete", run: () => remove(i) },
                ]}
              />
            </li>
          );
        })}
      </Tag>
    </>
  );
}
