/**
 * The row keys of a rules notice, which Coach never sets: lines worded as KIFF's, KIFF's title for them, their digest, why
 * the notice can't be agreed to, and Coach's `limit_lines`. Any a stored notice brings are Coach's own words, never KIFF's:
 * they're dropped before anything is served or checked, so no app draws Coach's lines as KIFF's, and no Agree stands on a
 * digest Coach wrote.
 */
export const ROW_KEYS = ["cards", "card_title", "rows_digest", "lines_error", "limit_lines"] as const;

/** A notice with none of the row keys: what Coach wrote, less anything it can't say for KIFF. */
export function withoutRows(notice: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...notice };
  for (const k of ROW_KEYS) delete rest[k];
  return rest;
}

/**
 * Why a notice can't be agreed to, as served in `lines_error`: KIFF's class for one of its tools couldn't be read, so its
 * text can't say when KIFF asks. With one, the apps show no Agree.
 */
export type RowsError = "preview";

/** The notice as served with nothing to agree to, and why: no `cards`, no `limit_lines`, no Agree in the apps. */
export function withError(notice: Record<string, unknown>, error: RowsError): Record<string, unknown> {
  return { ...withoutRows(notice), lines_error: error };
}
