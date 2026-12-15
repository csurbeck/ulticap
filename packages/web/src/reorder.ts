/** Where a row sits on the page. */
export interface Box {
  top: number;
  bottom: number;
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * Where a row dragged `distance` pixels would land. It swaps with a neighbor once its leading
 * edge passes the neighbor's middle, which works for rows of different heights. The distance
 * is limited so the row stays inside its list.
 */
export function dragTo(boxes: Box[], from: number, distance: number): { to: number; offset: number } {
  const row = boxes[from]!;
  const offset = Math.min(
    Math.max(distance, boxes[0]!.top - row.top),
    boxes[boxes.length - 1]!.bottom - row.bottom,
  );
  const middle = (box: Box) => (box.top + box.bottom) / 2;
  let to = from;
  while (to < boxes.length - 1 && row.bottom + offset > middle(boxes[to + 1]!)) to++;
  while (to > 0 && row.top + offset < middle(boxes[to - 1]!)) to--;
  return { to, offset };
}

/** The position a row takes while another is dragged from one place to another. */
export function positionDuring(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (index > from && index <= to) return index - 1;
  if (index < from && index >= to) return index + 1;
  return index;
}
