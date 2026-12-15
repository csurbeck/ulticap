import { useLayoutEffect, useRef, type KeyboardEvent } from "react";

/** Where focus should land: an offset into the text, or its end. */
export type Caret = number | "end";

/** Lines a list can move focus to, by id. Filled in by each EditableText as it mounts. */
export type LineRegistry = Map<string, { focus: (caret: Caret) => void }>;

interface EditableTextProps {
  /** The text as typed. While the field has focus, the page's copy follows the field, not the other way. */
  value: string;
  onChange: (text: string) => void;
  editable: boolean;
  /** Its name for screen readers, such as "Ingredient 3". */
  label: string;
  placeholder?: string;
  className?: string;
  /** "span" inside headings and paragraphs. Either way it's laid out as a block. */
  as?: "div" | "span";
  /** How the text looks when it isn't being edited, built from the same characters. */
  display?: (text: string) => Node[];
  /**
   * Allows line breaks. Prose such as the blurb takes Enter as a new paragraph; in a list, such as
   * the method, Enter starts the next item and Shift+Enter breaks the line within this one.
   */
  multiline?: boolean;
  /** Called when the cursor leaves, with the text, so it can be tidied. */
  onDone?: (text: string) => void;

  /** For lines in a list. */
  id?: string;
  registry?: LineRegistry;
  onSplit?: (before: string, after: string) => void;
  onJoinPrevious?: (text: string) => void;
  onMove?: (direction: -1 | 1) => void;
  onReorder?: (direction: -1 | 1) => void;
  onPasteLines?: (before: string, lines: string[], after: string) => void;
}

/**
 * Text that reads exactly like the page, and turns editable in place when clicked. The
 * browser edits the element directly; React never redraws its contents, so the cursor stays put.
 */
export function EditableText(props: EditableTextProps) {
  const { value, editable, label, placeholder, className, display, multiline, id, registry } = props;
  const element = useRef<HTMLElement>(null);
  const Tag = props.as ?? "div";
  const focused = useRef(false);
  const latest = useRef(props);
  latest.current = props;

  const draw = () => {
    const el = element.current!;
    if (focused.current) {
      if (el.textContent !== value) el.textContent = value;
    } else {
      el.replaceChildren(...(display ? display(value) : [document.createTextNode(value)]));
    }
    el.toggleAttribute("data-empty", value === "");
  };
  useLayoutEffect(draw, [value, display]);

  // A layout effect, so a line is listed before its list moves focus to it.
  useLayoutEffect(() => {
    if (!id || !registry) return;
    registry.set(id, {
      focus: (caret) => {
        const el = element.current!;
        el.focus({ preventScroll: true });
        setCaret(el, caret === "end" ? (el.textContent ?? "").length : caret);
        el.scrollIntoView({ block: "nearest" });
      },
    });
    return () => void registry.delete(id);
  }, [id, registry]);

  // Older browsers without plain-text editing still get editing, with formatting stripped on paste.
  useLayoutEffect(() => {
    const el = element.current!;
    if (!editable) return void el.removeAttribute("contenteditable");
    try {
      el.contentEditable = "plaintext-only";
    } catch {
      el.contentEditable = "true";
    }
  }, [editable]);

  function onFocus() {
    if (!editable) return;
    const el = element.current!;
    // The display uses the same characters as the text, so the click position carries over.
    const caret = caretIn(el);
    focused.current = true;
    if (display) {
      el.textContent = value;
      setCaret(el, caret ?? value.length);
    }
  }

  function onBlur() {
    focused.current = false;
    const text = element.current!.textContent ?? "";
    latest.current.onDone?.(text);
    draw();
  }

  function onKeyDown(event: KeyboardEvent) {
    const p = latest.current;
    const el = element.current!;
    if (event.nativeEvent.isComposing) return;
    const text = el.textContent ?? "";
    const caret = caretIn(el) ?? text.length;
    const collapsed = window.getSelection()?.isCollapsed ?? true;

    if (event.key === "Escape") return el.blur();
    if (event.key === "Enter") {
      const lineBreak = multiline && (p.onSplit ? event.shiftKey : !event.shiftKey);
      if (lineBreak) return; // typed as usual
      event.preventDefault();
      if (p.onSplit) p.onSplit(text.slice(0, caret), text.slice(caret));
      else el.blur();
      return;
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && p.onReorder) {
      event.preventDefault();
      return p.onReorder(event.key === "ArrowUp" ? -1 : 1);
    }
    if (event.key === "Backspace" && collapsed && caret === 0 && p.onJoinPrevious) {
      event.preventDefault();
      return p.onJoinPrevious(text);
    }
    if (event.key === "ArrowUp" && p.onMove && onEdgeLine(el, "first")) {
      event.preventDefault();
      return p.onMove(-1);
    }
    if (event.key === "ArrowDown" && p.onMove && onEdgeLine(el, "last")) {
      event.preventDefault();
      return p.onMove(1);
    }
  }

  function onPaste(event: React.ClipboardEvent) {
    event.preventDefault();
    const pasted = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    const lines = pasted.split("\n");
    const el = element.current!;
    const onPasteLines = latest.current.onPasteLines;
    if (lines.length > 1 && onPasteLines) {
      const text = el.textContent ?? "";
      const range = selectionIn(el);
      onPasteLines(text.slice(0, range[0]), lines, text.slice(range[1]));
      return;
    }
    // execCommand keeps the browser's undo history. It's deprecated, but nothing replaces it yet.
    document.execCommand("insertText", false, multiline ? pasted : pasted.replace(/\n/g, " "));
  }

  return (
    <Tag
      ref={element as React.RefObject<HTMLDivElement>}
      className={className ? `text ${className}` : "text"}
      role={editable ? "textbox" : undefined}
      aria-label={editable ? label : undefined}
      aria-multiline={editable ? multiline || !!props.onSplit : undefined}
      aria-placeholder={editable ? placeholder : undefined}
      data-placeholder={editable ? placeholder : undefined}
      spellCheck={editable}
      onFocus={onFocus}
      onBlur={onBlur}
      onInput={() => {
        const text = element.current!.textContent ?? "";
        element.current!.toggleAttribute("data-empty", text === "");
        latest.current.onChange(text);
      }}
      onKeyDown={editable ? onKeyDown : undefined}
      onPaste={editable ? onPaste : undefined}
    />
  );
}

/** The cursor's position as an offset into the element's text, or null if it's elsewhere. */
function caretIn(el: HTMLElement): number | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !el.contains(selection.focusNode)) return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(selection.focusNode!, selection.focusOffset);
  return range.toString().length;
}

function selectionIn(el: HTMLElement): [number, number] {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !el.contains(selection.anchorNode)) {
    const end = (el.textContent ?? "").length;
    return [end, end];
  }
  const r = selection.getRangeAt(0);
  const offset = (node: Node, at: number) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.setEnd(node, at);
    return range.toString().length;
  };
  return [offset(r.startContainer, r.startOffset), offset(r.endContainer, r.endOffset)];
}

function setCaret(el: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent!.length;
    if (left <= length) return window.getSelection()?.collapse(node, left);
    left -= length;
  }
  window.getSelection()?.collapse(el, el.childNodes.length);
}

/** Whether the cursor is on the first or last line the text wraps to. */
function onEdgeLine(el: HTMLElement, edge: "first" | "last"): boolean {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) return false;
  const caret = selection.getRangeAt(0).getBoundingClientRect();
  const box = el.getBoundingClientRect();
  // An empty line has no caret box; it's both first and last.
  if (caret.height === 0) return true;
  const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || caret.height;
  return edge === "first" ? caret.top - box.top < lineHeight * 0.75 : box.bottom - caret.bottom < lineHeight * 0.75;
}

/** "1 1/2 cups" with built-up fractions, as nodes. Same characters, so the cursor maps across. */
export function fractionNodes(text: string): Node[] {
  return text
    .replace(/(\d) (?=\d+\/\d)/g, "$1 ")
    .split(/(\d+\/\d+)/)
    .map((part, i) => {
      if (!(i % 2)) return document.createTextNode(part);
      const span = document.createElement("span");
      span.className = "fraction";
      span.textContent = part;
      return span;
    });
}
