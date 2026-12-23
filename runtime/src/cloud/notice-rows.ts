/**
 * The row keys of a rules notice, which Coach never sets: lines worded as KIFF's, KIFF's title for them, their digest, why
 * the notice can't be agreed to, and Coach's `limit_lines`. Any a stored notice brings are Coach's own words, never KIFF's:
 * they're dropped before anything is served or checked, so no app draws Coach's lines as KIFF's.
 */
export const ROW_KEYS = ["cards", "card_title", "rows_digest", "lines_error", "limit_lines"] as const;

/** A notice with none of the row keys: what Coach wrote, less anything it can't say for KIFF. */
export function withoutRows(notice: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...notice };
  for (const k of ROW_KEYS) delete rest[k];
  return rest;
}
