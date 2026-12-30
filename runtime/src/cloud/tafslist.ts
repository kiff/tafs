/**
 * Coach's list of an account's tafs, held to a length that it's sure to read whole (docs/coach.md). kiff/agents cuts a
 * tool's answer at 32 KB: a list that grows with every taf and every version made loses its last tafs there, and Coach
 * then said that a taf its person had named wasn't on the account. So the list bounds itself, and says what it left out.
 */
import { nameKey } from "./named.js";

/** The whole answer's most, in bytes of its JSON: under kiff/agents' 32 KB, with room for the dates and counts it adds. */
export const LIST_MAX = 28_000;
/** How much of the list the tafs shown by id and name alone may take: the rest is for those shown whole. */
const NAMES_MAX = 12_000;
/** Tafs read at a time: each is five reads, and an account may have hundreds. */
export const WAVE = 10;
/** How many of a taf's open runs a read names, and how long a held call's arguments may be in it: taf_run gives the rest. */
export const OPEN_RUNS_SHOWN = 5;
export const ARGUMENTS_MAX = 1_500;

export const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");

interface Named { id: string; name: string }

/** How much the short rows may take, where each carries more than its id and name (`Short`). */
const SHORT_MAX = 16_000;

/** A taf past the list's cut, said short: `row` reads it, and `extra` is what it adds to its id and name, at most. */
export interface Short<T, S> { row: (t: T) => Promise<S>; extra: number }

/**
 * The tafs as the list gives them: whole in their order while they fit in `room` bytes, then short (by id and name alone,
 * or by `short`'s row), then counted. The first is always whole, so one that the chat names is there whatever its length.
 */
export async function fitTafs<T extends Named, R, S extends Named = Named>(tafs: readonly T[], row: (t: T) => Promise<R>, room: number,
  short?: Short<T, S>): Promise<{ whole: R[]; others: S[]; notShown: number }> {
  const most = short ? SHORT_MAX : NAMES_MAX;
  const names = tafs.map((t) => bytesOf({ id: t.id, name: t.name }) + 1 + (short?.extra ?? 0));
  // What the short rows of those not shown whole take, at most: known before any taf is read.
  const namesFrom = (i: number): number => Math.min(most, names.slice(i).reduce((a, b) => a + b, 0));
  const whole: R[] = [];
  let used = 0;
  reading: for (let i = 0; i < tafs.length; i += WAVE) {
    for (const r of await Promise.all(tafs.slice(i, i + WAVE).map(row))) {
      const size = bytesOf(r) + 1;
      if (whole.length && used + size + namesFrom(whole.length + 1) > room) break reading;
      whole.push(r);
      used += size;
    }
  }
  const others: S[] = [];
  let left = Math.min(most, room - used);
  const shortOf = short?.row ?? (async (t: T) => ({ id: t.id, name: t.name }) as unknown as S);
  // Read in waves, as the whole ones are, and only while what's read can still fit.
  shorts: for (let i = whole.length; i < tafs.length && names[i]! <= left; i += WAVE) {
    for (const r of await Promise.all(tafs.slice(i, i + WAVE).map(shortOf))) {
      const size = bytesOf(r) + 1;
      if (size > left) break shorts;
      others.push(r);
      left -= size;
    }
  }
  return { whole, others, notShown: tafs.length - whole.length - others.length };
}

/**
 * The versions a change needs: the live one and the one before it (to go back to), the newest, the one that waits for a
 * yes, the one being tried and the last one declined. The others are read for one taf, when somebody asks.
 */
export function versionsForAChange<V extends { n: number; live: boolean }>(versions: readonly V[], of: { pending?: number; trying?: number; declined: (n: number) => boolean }): V[] {
  const live = versions.find((v) => v.live);
  const newest = (which: (v: V) => boolean) => versions.filter(which).reduce<V | undefined>((a, v) => (!a || v.n > a.n ? v : a), undefined);
  const keep = new Set([live?.n, newest(() => true)?.n, of.pending, of.trying, newest((v) => of.declined(v.n))?.n,
    ...(live ? [newest((v) => v.n < live.n && !of.declined(v.n))?.n] : [])]);
  return versions.filter((v) => keep.has(v.n));
}

/** How much of one taf's own read its versions may take. */
const VERSIONS_MAX = 14_000;

/** One taf's versions, for its own read: those a change needs, and as many of the others as fit, the newest first to stay. */
export function newestToo<V extends { n: number; note?: string }>(versions: readonly V[], needed: readonly V[]): V[] {
  const keep = new Set<V>(needed);
  // Each is shown with its marks and its date beside its note.
  const cost = (v: V) => bytesOf(v.note ?? "") + 260;
  let left = VERSIONS_MAX - needed.reduce((a, v) => a + cost(v), 0);
  for (const v of [...versions].sort((a, b) => b.n - a.n)) {
    if (keep.has(v)) continue;
    if ((left -= cost(v)) < 0) break;
    keep.add(v);
  }
  return versions.filter((v) => keep.has(v));
}

/** The names nearest to `want`, letter for letter, nearest first: a fact shown beside "there's no such taf", never a pick. */
export function nearestNames<T extends Named>(want: string, tafs: readonly T[], most = 5): T[] {
  const pairs = (s: string) => { const c = [...` ${nameKey(s)} `]; return new Set(c.slice(1).map((x, i) => c[i]! + x)); };
  const asked = pairs(want);
  const near = (t: T) => { const its = pairs(t.name); return (2 * [...its].filter((p) => asked.has(p)).length) / (its.size + asked.size || 1); };
  return tafs.map((t) => ({ t, near: near(t) })).filter((x) => x.near >= 0.3).sort((a, b) => b.near - a.near).slice(0, most).map((x) => x.t);
}
