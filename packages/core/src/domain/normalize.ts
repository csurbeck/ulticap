/**
 * Text form used only for comparing and grouping. Deliberately simple: case, spacing and
 * Unicode form. "egg" and "eggs" stay different.
 */
export function normalizeText(text: string | null): string {
  return (text ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}
