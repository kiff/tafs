/**
 * Needs you's one order, made once here for every app: each part that waits for the person, by the list it stands in and
 * its id there, the newest first by when it began to wait (newest-first.ts). An app draws its cards in this order and
 * sorts nothing; a part with no time stands after those with one, in the order its list has it.
 *
 * This file imports nothing but the order itself.
 */
import { newestFirst } from "./newest-first.js";

/** Where a part stands: the name of its list (Home's field, or `kiff_held` for KIFF's held calls), and its id in it. */
export interface NeedsYouRef {
  list: string;
  id: string;
}

/** A part as Home has it: its list, its id there, and when it began to wait, where that's known. */
export interface NeedsYouPart extends NeedsYouRef {
  since?: string;
}

/** The parts newest first, each once: a part named twice keeps its first place among its newest time. */
export function needsYouOrder(parts: readonly NeedsYouPart[]): NeedsYouRef[] {
  const seen = new Map<string, NeedsYouPart>();
  for (const p of parts) {
    if (!p.id) continue;
    const key = `${p.list}\u0000${p.id}`;
    const had = seen.get(key);
    if (!had || (p.since ?? "") > (had.since ?? "")) seen.set(key, p);
  }
  // Array.prototype.sort is stable, so parts with the same time, or none, keep the order they came in.
  return [...seen.values()].sort(newestFirst).map(({ list, id }) => ({ list, id }));
}
