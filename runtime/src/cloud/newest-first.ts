/**
 * The one order of what waits for a person, on every app: the newest first, so the request that just came is on top. A row
 * that doesn't say since when comes last. The apps draw the rows in the order they're given.
 *
 * This file imports nothing.
 */
export const newestFirst = (a: { since?: string }, b: { since?: string }): number => (b.since ?? "").localeCompare(a.since ?? "");
