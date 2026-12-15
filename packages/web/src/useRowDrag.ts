import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from "react";
import { dragTo, positionDuring, type Box } from "./reorder.ts";

/** Movement under this many pixels is a click, not a drag. */
const CLICK_SLOP = 5;
/** Dragging this close to the top or bottom of the window scrolls the page. */
const SCROLL_EDGE = 90;

interface Options {
  list: RefObject<HTMLElement | null>;
  onStart: () => void;
  onDrop: (from: number, to: number) => void;
}

/** Dragging rows by a handle, with mouse, pen or touch. Escape cancels. */
export function useRowDrag({ list, onStart, onDrop }: Options) {
  const pointer = useRef<{ index: number; startY: number; y: number; boxes: Box[] | null } | null>(null);
  const frame = useRef(0);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ from: number; to: number; offset: number; space: number } | null>(null);

  function stop() {
    pointer.current = null;
    cancelAnimationFrame(frame.current);
    setDrag(null);
  }

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && stop();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging]);

  /** Positions are measured on the page, not the window, so scrolling counts as movement. */
  function follow() {
    const p = pointer.current;
    if (!p?.boxes) return null;
    const { to, offset } = dragTo(p.boxes, p.index, p.y + window.scrollY - p.startY);
    setDrag((d) => d && (d.to === to && d.offset === offset ? d : { ...d, to, offset }));
    return to;
  }

  function scrollNearEdge() {
    const p = pointer.current;
    if (!p) return;
    const above = SCROLL_EDGE - p.y;
    const below = p.y - (window.innerHeight - SCROLL_EDGE);
    if (above > 0) window.scrollBy(0, -above / 6);
    else if (below > 0) window.scrollBy(0, below / 6);
    follow();
    frame.current = requestAnimationFrame(scrollNearEdge);
  }

  function start(index: number) {
    const rows = [...list.current!.querySelectorAll<HTMLElement>(":scope > .row")];
    const boxes = rows.map((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return { top: top + window.scrollY, bottom: bottom + window.scrollY };
    });
    const box = boxes[index]!;
    const space = box.bottom - box.top + parseFloat(getComputedStyle(rows[index]!).marginBottom);
    pointer.current!.boxes = boxes;
    dragged.current = true;
    setDrag({ from: index, to: index, offset: 0, space });
    onStart();
    frame.current = requestAnimationFrame(scrollNearEdge);
  }

  return {
    dragging,
    handleProps: (index: number) => ({
      onPointerDown(e: PointerEvent) {
        if (e.button !== 0 || !e.isPrimary) return;
        dragged.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.current = { index, startY: e.clientY + window.scrollY, y: e.clientY, boxes: null };
      },
      onPointerMove(e: PointerEvent) {
        const p = pointer.current;
        if (!p) return;
        p.y = e.clientY;
        if (!p.boxes && Math.abs(p.y + window.scrollY - p.startY) >= CLICK_SLOP) start(index);
        follow();
      },
      onPointerUp() {
        const to = follow();
        stop();
        if (to !== null && to !== index) onDrop(index, to);
      },
      onPointerCancel: stop,
      onLostPointerCapture: stop,
    }),
    /** The click a browser sends after a drag should not open the menu. Keyboard clicks always count. */
    isClick: (detail: number) => detail === 0 || !dragged.current,
    position: (index: number) => (drag ? positionDuring(index, drag.from, drag.to) : index),
    rowProps(index: number): { className: string; style?: CSSProperties } {
      if (!drag) return { className: "row" };
      if (index === drag.from) {
        return { className: "row dragged", style: { transform: `translateY(${drag.offset}px)` } };
      }
      const shift = positionDuring(index, drag.from, drag.to) - index;
      return { className: "row", style: { transform: `translateY(${shift * drag.space}px)` } };
    },
  };
}
