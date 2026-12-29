/**
 * Whether something a person is asked can still be answered, by its own end: Needs you lists and counts only that, on
 * every device: what's out of date leaves at its end. Each kind of thing in Needs you
 * reads its end here, and what has none keeps standing until an answer changes it (docs/api.md, Needs you).
 *
 * An end that's missing or can't be read keeps it standing: a thing dropped while it still waits is the worse mistake.
 */
export function stillOpen(end: string | undefined, now: Date): boolean {
  const at = Date.parse(end ?? "");
  return Number.isNaN(at) || at > now.getTime();
}
