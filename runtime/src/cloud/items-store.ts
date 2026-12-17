/**
 * Where a taf's items are kept: one record per item, with its last versions, and one index per taf, newest change first.
 * Every key is under the account's prefix, so deleting the account erases them. An item that isn't done is kept until
 * the person crosses it off, or the taf or the account is removed; a done one is kept for its days after its last change,
 * and the index drops what's past them.
 *
 * Writes are conditional on the version read (putAt), so two writers never lose each other's change: the loser reads
 * again. The index holds no words of the taf's, only ids, codes and times, so a thousand items stay one small record.
 */
import type { CoachStore } from "./coach.js";
import { ITEM_LIMITS, type ItemFields, type ItemStateCode, type Reach, type StoredItem } from "./items.js";

export const itemKeys = {
  item: (tenant: string, taf: string, id: string) => `${tenant}#item#${taf}#${id}`,
  index: (tenant: string, taf: string) => `${tenant}#items#${taf}`,
  runWrites: (tenant: string, taf: string, run: string) => `${tenant}#items-run#${taf}#${run}`,
  minuteWrites: (tenant: string, taf: string, minute: number) => `${tenant}#items-min#${taf}#${minute}`,
  /** Set once any write of the taf's is outside; never cleared while the taf lives, so outside sticks past its items. */
  outside: (tenant: string, taf: string) => `${tenant}#items-outside#${taf}`,
  /** The ids of the items one run of the taf's read (list_items and read_item results): ids only, never a copy. */
  read: (tenant: string, taf: string, run: string) => `${tenant}#items-read#${taf}#${run}`,
};

/**
 * What's kept of the items a run read, for its answer in the chat to show them under it (docs/chat.md, "The items an answer
 * read"): at most `max` ids, in the order first read, for as long as kiff/agents keeps the run's messages (30 days). The
 * rows are drawn from each item as it is when the thread is read, so an item that's gone draws none.
 */
export const ITEMS_READ = Object.freeze({ max: 20, keptMs: 30 * 24 * 3600_000 });

/** An item as kept: the current version and up to the 9 before it, oldest first. */
export interface KeptItem { version: number; item: StoredItem; earlier: StoredItem[] }
export interface IndexRow { id: string; kind: string; state: ItemStateCode; at: string; updated_at: string; reach?: Reach }
interface KeptIndex { version: number; rows: IndexRow[] }

const DAY_MS = 24 * 3600_000;
/** How long a record that must last as long as the account is kept: removing the taf or the account erases it first. */
const ACCOUNT_LIFE_MS = 100 * 365 * DAY_MS;
const done = (state: ItemStateCode | undefined) => state === "done";
/** When a record holding an item in this state may go: a done item after its days, any other only with the taf. */
const keepUntil = (now: Date, state: ItemStateCode | undefined) => new Date(now.getTime() + (done(state) ? ITEM_LIMITS.keep_days * DAY_MS : ACCOUNT_LIFE_MS));
/** An index row is listed while its item is: always when it isn't done, else for its days after its last change. */
const live = (r: { state?: ItemStateCode; updated_at: string }, now: Date) => !done(r.state) || Date.parse(r.updated_at) + ITEM_LIMITS.keep_days * DAY_MS > now.getTime();
/** The index is kept as long as the longest-kept row it lists. */
const indexUntil = (rows: readonly IndexRow[], now: Date) => keepUntil(now, rows.every((r) => done(r.state)) ? "done" : undefined);
/** How many times a conditional write is tried again after another writer changed the record first. */
const TRIES = 8;

export type Kept = { ok: KeptItem } | { refused: "exists" | "limit" | "changed" };

async function readIndex(store: CoachStore, tenant: string, taf: string): Promise<KeptIndex> {
  const kept = await store.get(itemKeys.index(tenant, taf)) as Partial<KeptIndex> | undefined;
  return { version: typeof kept?.version === "number" ? kept.version : 0, rows: Array.isArray(kept?.rows) ? kept.rows : [] };
}

/** Puts the item's row first in the taf's index, dropping rows past their days, again until no other writer is in between. */
async function indexed(store: CoachStore, tenant: string, taf: string, row: IndexRow, now: Date): Promise<void> {
  for (let i = 0; i < TRIES; i++) {
    const idx = await readIndex(store, tenant, taf);
    const rows = [row, ...idx.rows.filter((r) => r.id !== row.id && live(r, now))];
    if (await store.putAt(itemKeys.index(tenant, taf), { version: idx.version + 1, rows }, indexUntil(rows, now), idx.version)) return;
  }
  throw new Error("items index: too many writers at once");
}

/** Adds one to a counter kept until `until`; false, and nothing counted, when it's at `max` already. */
async function counted(store: CoachStore, key: string, max: number, until: Date): Promise<boolean> {
  for (let i = 0; i < TRIES; i++) {
    const kept = await store.get(key) as { version?: number; n?: number } | undefined;
    const version = typeof kept?.version === "number" ? kept.version : 0, n = typeof kept?.n === "number" ? kept.n : 0;
    if (n >= max) return false;
    if (await store.putAt(key, { version: version + 1, n: n + 1 }, until, version)) return true;
  }
  return false;
}

/** Counts one write of the taf's, in its run and in this minute: false when either is at its limit. */
export async function countWrite(store: CoachStore, tenant: string, taf: string, run: string, now: Date): Promise<boolean> {
  const minute = Math.floor(now.getTime() / 60_000);
  return await counted(store, itemKeys.minuteWrites(tenant, taf, minute), ITEM_LIMITS.minute_writes, new Date((minute + 2) * 60_000))
    && await counted(store, itemKeys.runWrites(tenant, taf, run), ITEM_LIMITS.run_writes, new Date(now.getTime() + DAY_MS));
}

export async function getItem(store: CoachStore, tenant: string, taf: string, id: string): Promise<KeptItem | undefined> {
  const kept = await store.get(itemKeys.item(tenant, taf, id)) as KeptItem | undefined;
  return kept && typeof kept.version === "number" && kept.item ? kept : undefined;
}

const rowOf = (item: StoredItem): IndexRow => ({ id: item.id, kind: item.kind, state: item.fields.state.code, at: item.at, updated_at: item.updated_at, ...(item.reach ? { reach: item.reach } : {}) });

/**
 * The reach a write keeps: inside only when the taf is inside now, every item it keeps (which it can read back and copy
 * from) was written inside, and none of its writes was ever outside (`itemKeys.outside`). So outside sticks to a taf
 * once any write of it is, after that item is gone too.
 */
async function keptReach(store: CoachStore, tenant: string, taf: string, now: Reach, rows: readonly IndexRow[], at: Date): Promise<Reach> {
  const inside = now === "inside" && rows.filter((r) => live(r, at)).every((r) => r.reach === "inside")
    && (await store.get(itemKeys.outside(tenant, taf)).catch(() => true)) === undefined;
  if (inside) return "inside";
  // Kept for as long as the account, so an item that expires or is removed doesn't take its reach with it.
  await store.put(itemKeys.outside(tenant, taf), { outside: true }, new Date(at.getTime() + ACCOUNT_LIFE_MS));
  return "outside";
}

/** Keeps a new item: refused `exists` when its id is kept already, `limit` when the taf keeps as many as it may. */
export async function createItem(store: CoachStore, tenant: string, taf: string, run: string, made: { id: string; key: string; kind: string; fields: ItemFields; thumbs?: Record<string, string> }, now: Date, reach: Reach = "outside"): Promise<Kept> {
  const idx = await readIndex(store, tenant, taf);
  if (idx.rows.filter((r) => live(r, now)).length >= ITEM_LIMITS.items) return { refused: "limit" };
  if (await getItem(store, tenant, taf, made.id)) return { refused: "exists" };
  const at = now.toISOString();
  const item: StoredItem = { ...made, taf, version: 1, run, reach: await keptReach(store, tenant, taf, reach, idx.rows, now), at, updated_at: at };
  const kept: KeptItem = { version: 1, item, earlier: [] };
  // The index row first, then the item: removing the taf finds every item it ever kept. A row whose item never came
  // reads as nothing and is removed with the rest.
  await indexed(store, tenant, taf, rowOf(item), now);
  if (!(await store.putAt(itemKeys.item(tenant, taf, made.id), kept, keepUntil(now, item.fields.state.code), 0))) {
    // Another call kept the same id in between: its row, not this one, describes it.
    const other = await getItem(store, tenant, taf, made.id);
    if (other) await indexed(store, tenant, taf, rowOf(other.item), now);
    return { refused: "exists" };
  }
  return { ok: kept };
}

/** Keeps the next version of an item read as `from`: refused `changed` when another write came in between. */
export async function updateItem(store: CoachStore, tenant: string, from: KeptItem, run: string, fields: ItemFields, now: Date, reach: Reach = "outside", thumbs?: Record<string, string>): Promise<Kept> {
  const rows = (await readIndex(store, tenant, from.item.taf)).rows;
  // A products item's new picks bring their own pictures; any other change keeps the ones it has.
  const item: StoredItem = { ...from.item, fields, ...(thumbs ? { thumbs } : {}), version: from.version + 1, run, reach: await keptReach(store, tenant, from.item.taf, reach, rows, now), updated_at: now.toISOString() };
  const kept: KeptItem = { version: item.version, item, earlier: [...from.earlier, from.item].slice(-(ITEM_LIMITS.versions - 1)) };
  if (!(await store.putAt(itemKeys.item(tenant, from.item.taf, item.id), kept, keepUntil(now, item.fields.state.code), from.version))) return { refused: "changed" };
  await indexed(store, tenant, from.item.taf, rowOf(item), now);
  return { ok: kept };
}

export interface ItemQuery { kind?: string; state?: string; cursor?: string; limit?: number }

/** A page of the taf's items, newest change first, and the cursor of the next page when there is one. */
export async function listItems(store: CoachStore, tenant: string, taf: string, q: ItemQuery, now: Date): Promise<{ items: StoredItem[]; kept: KeptItem[]; next?: string }> {
  const rows = (await readIndex(store, tenant, taf)).rows
    .filter((r) => live(r, now) && (!q.kind || r.kind === q.kind) && (!q.state || r.state === q.state));
  const start = q.cursor ? rows.findIndex((r) => r.id === q.cursor) + 1 : 0;
  const limit = Math.min(Math.max(q.limit ?? ITEM_LIMITS.page, 1), ITEM_LIMITS.page);
  const page = start > 0 || !q.cursor ? rows.slice(start, start + limit) : [];
  const kept = (await Promise.all(page.map((r) => getItem(store, tenant, taf, r.id)))).flatMap((k) => (k ? [k] : []));
  const more = start + limit < rows.length && page.length === limit;
  return { items: kept.map((k) => k.item), kept, ...(more ? { next: page.at(-1)!.id } : {}) };
}

/**
 * Lifts the expiry of the taf's items that aren't done to the taf's life, and the index's with them: for the records
 * written before open items were kept until done, when every record was kept its days whatever its state. It writes
 * only the expiry (extend), and only on the version it read, so a write in between (the person crossing an item off)
 * wins and keeps the expiry it set. A done item, a record already past its date (gone, however late the store erases
 * it) and one already kept that long are left as they are, so running it twice changes nothing the second time.
 * Returns how many records it lifted.
 */
export async function liftOpen(store: CoachStore, tenant: string, taf: string, now: Date): Promise<number> {
  const idx = await readIndex(store, tenant, taf);
  const open = idx.rows.filter((r) => !done(r.state));
  let lifted = 0;
  for (const r of open) {
    const kept = await getItem(store, tenant, taf, r.id);
    if (!kept || done(kept.item.fields.state.code)) continue;
    if (await store.extend(itemKeys.item(tenant, taf, r.id), keepUntil(now, kept.item.fields.state.code), kept.version)) lifted++;
  }
  // The index is kept as long as its longest-kept row; one written since already is.
  if (open.length && idx.version && await store.extend(itemKeys.index(tenant, taf), indexUntil(idx.rows, now), idx.version)) lifted++;
  return lifted;
}

/** Every item of the taf, for the person's data export. */
export async function allItems(store: CoachStore, tenant: string, taf: string, now: Date): Promise<KeptItem[]> {
  const rows = (await readIndex(store, tenant, taf)).rows.filter((r) => live(r, now));
  return (await Promise.all(rows.map((r) => getItem(store, tenant, taf, r.id)))).flatMap((k) => (k ? [k] : []));
}

/**
 * Notes that `run` read the items `ids` (a list_items page, or a read_item): added to what it read already, in the order
 * first read, at most ITEMS_READ.max. Ids only. Conditional on the version read, so two calls of one run never lose
 * each other's ids. False when it couldn't be kept, which costs only the rows under that answer.
 */
export async function noteRead(store: CoachStore, tenant: string, taf: string, run: string, ids: readonly string[], now: Date): Promise<boolean> {
  if (!run || !ids.length) return true;
  const key = itemKeys.read(tenant, taf, run);
  for (let i = 0; i < TRIES; i++) {
    const kept = await store.get(key) as { version?: unknown; ids?: unknown } | undefined;
    const version = typeof kept?.version === "number" ? kept.version : 0;
    const had = Array.isArray(kept?.ids) ? kept.ids.filter((x): x is string => typeof x === "string") : [];
    const next = [...new Set([...had, ...ids])].slice(0, ITEMS_READ.max);
    if (next.length === had.length && next.every((x, j) => x === had[j])) return true;
    if (await store.putAt(key, { version: version + 1, ids: next }, new Date(now.getTime() + ITEMS_READ.keptMs), version)) return true;
  }
  return false;
}

/** The ids each of `runs` read, by run: one read per run, a run with none left out. A read that fails reads as none. */
export async function readIdsOf(store: CoachStore, tenant: string, taf: string, runs: ReadonlySet<string>): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  await Promise.all([...runs].map(async (run) => {
    const kept = await store.get(itemKeys.read(tenant, taf, run)).catch(() => undefined) as { ids?: unknown } | undefined;
    const ids = Array.isArray(kept?.ids) ? kept.ids.filter((x): x is string => typeof x === "string") : [];
    if (ids.length) out.set(run, ids);
  }));
  return out;
}

/** Forgets what each of `runs` read, with the chat they were in. */
export async function forgetRead(store: CoachStore, tenant: string, taf: string, runs: ReadonlySet<string>): Promise<void> {
  await Promise.all([...runs].map((run) => store.remove(itemKeys.read(tenant, taf, run))));
}

/** Removes every item of a taf being deleted, then its index. */
export async function removeItems(store: CoachStore, tenant: string, taf: string): Promise<void> {
  const rows = (await readIndex(store, tenant, taf)).rows;
  await Promise.all(rows.map((r) => store.remove(itemKeys.item(tenant, taf, r.id))));
  await store.remove(itemKeys.index(tenant, taf));
  await store.remove(itemKeys.outside(tenant, taf));
}
