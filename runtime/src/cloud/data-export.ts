/**
 * "Download my data" (the owner's yes on 7 Dec): one .zip of everything tafs, KIFF and planque keep about a
 * person. Step 1 is tafs cloud's own part, under `tafs/`, with README.txt saying what each folder is and what isn't there.
 * KIFF's (`kiff/`) and planque's (`planque/`) parts come from their own exports in step 2.
 */
import type { ExportData } from "./handler.js";
import { type Lang, LANGUAGES, wordsIn } from "./words/index.js";
import { safeName, type ZipEntry } from "./zip.js";

/**
 * A taf's name as a file or folder name: its own words, with what a path can't hold ("/", "\", control characters, a
 * leading dot) replaced, at most 80 characters, and never empty. Two tafs with one name are told apart by their ids.
 */
export function fileNameOf(name: string): string {
  const cleaned = name.normalize("NFC").replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  return [...cleaned].slice(0, 80).join("").trim() || "taf";
}

/**
 * What README.txt says, in the language of the tap (words/<lang>.ts `export_readme`, English for a language without them):
 * what each folder holds and what isn't in the download. It says no more than tafs Privacy does.
 */
export function readmeText(lang: Lang, exportedAt: string): string {
  const w = wordsIn(lang).export_readme;
  return [
    w.title,
    "",
    `tafs/chats/   ${w.chats}`,
    `tafs/notes.json   ${w.notes}`,
    `tafs/items.json   ${w.items}`,
    `tafs/doors/   ${w.doors}`,
    "",
    w.not_in,
    w.contact,
    "",
    w.exported.replace("{at}", exportedAt),
    "",
  ].join("\n");
}

/** A job's README.txt language: the one it recorded, if tafs cloud has it, otherwise English (a job from before `lang`). */
export function readmeLang(job: Pick<DataExportJob, "lang">): Lang {
  return (LANGUAGES as readonly string[]).includes(job.lang ?? "") ? job.lang as Lang : "en";
}

/** tafs cloud's part of the download, as the zip's files, from a person's exportData; README.txt in `lang`. */
export function exportEntries(data: ExportData, readable: (data: ExportData) => string, lang: Lang = "en", planque?: PlanqueParts): ZipEntry[] {
  const theirs = planque ? planqueEntries(planque) : undefined;
  const readme = readmeText(lang, data.exported_at) + (theirs?.readme.length ? `\n${theirs.readme.join("\n")}\n` : "");
  const out: ZipEntry[] = [{ name: "README.txt", data: readme }];
  const used = new Map<string, number>();
  const folderOf = (taf: { id: string; name: string }): string => {
    const base = fileNameOf(taf.name);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base} (${taf.id})`;
  };
  const notes: Record<string, unknown> = {};
  const items: Record<string, unknown> = {};
  for (const taf of data.tafs) {
    const name = folderOf(taf);
    if (taf.chats.length) {
      const one: ExportData = { ...data, tafs: [{ ...taf, notes: [], door_cases: undefined, items: undefined }] };
      out.push({ name: `tafs/chats/${name}.txt`, data: readable(one) });
      out.push({ name: `tafs/chats/${name}.json`, data: JSON.stringify({ taf: { id: taf.id, name: taf.name }, chats: taf.chats }, null, 2) });
    }
    if (taf.notes.length) notes[taf.id] = { name: taf.name, notes: taf.notes };
    if (taf.items?.length) items[taf.id] = { name: taf.name, items: taf.items };
    if (taf.door_cases?.length) out.push({ name: `tafs/doors/${name}.json`, data: JSON.stringify({ taf: { id: taf.id, name: taf.name }, cases: taf.door_cases }, null, 2) });
  }
  out.push({ name: "tafs/notes.json", data: JSON.stringify(notes, null, 2) });
  out.push({ name: "tafs/items.json", data: JSON.stringify(items, null, 2) });
  if (theirs) out.push(...theirs.files);
  for (const e of out) if (!safeName(e.name)) throw new Error(`data export: not a safe name: ${e.name}`);
  return out;
}

/** Why a part of planque's isn't in the download, as README.txt says it: fixed codes, never planque's words. */
export type PlanqueLeftOut = "mine_unsigned" | "mine_unread" | "account_unread" | "pictures_unread" | "pictures_truncated";

/**
 * planque's part of the download, as the job read it with the phone's signatures: the person's own approvals
 * (`export/mine`, planque.oversight.mine.v1), and for someone who may export the account its record (`export`,
 * planque.oversight.v1) with the Chrome pictures it lists, each checked against the SHA-256 the record gives. Kept as
 * planque wrote them, so they read as planque documents them.
 */
export interface PlanqueParts {
  mine?: unknown;
  account?: unknown;
  pictures: Array<{ step: string; data: Uint8Array }>;
  leftOut: PlanqueLeftOut[];
}

/**
 * README.txt's lines for planque's part, in English until their words are written in every language (as tafs cloud's own
 * part was at first). What each file holds, and what isn't there and why.
 */
export const PLANQUE_README_EN = {
  mine: "planque/approvals.json   the connections and triggers you approved, as planque keeps your signed approvals",
  account: "planque/account.json   the account's connections and triggers, with what planque did for each (no call's arguments or answer)",
  pictures: "planque/pictures/   the pictures the agent took in your Chrome, kept 30 days",
  mine_unsigned: "Your approvals at planque aren't in this download: your phone didn't sign for them. Ask for the download again from the app.",
  mine_unread: "Your approvals at planque aren't in this download: planque couldn't be read in time. Ask for the download again.",
  account_unread: "The account's record at planque isn't in this download: planque couldn't be read in time. Ask for the download again.",
  pictures_unread: "Some of the pictures couldn't be read, and aren't in this download.",
  pictures_truncated: "Only the newest pictures are in this download; the account's record lists every one.",
} as const;

/** planque's files and README.txt's lines for them. A picture's file is its step, made safe for a path. */
export function planqueEntries(parts: PlanqueParts): { files: ZipEntry[]; readme: string[] } {
  const files: ZipEntry[] = [];
  const readme: string[] = [];
  if (parts.mine !== undefined) { files.push({ name: "planque/approvals.json", data: JSON.stringify(parts.mine, null, 2) }); readme.push(PLANQUE_README_EN.mine); }
  if (parts.account !== undefined) { files.push({ name: "planque/account.json", data: JSON.stringify(parts.account, null, 2) }); readme.push(PLANQUE_README_EN.account); }
  if (parts.pictures.length) {
    readme.push(PLANQUE_README_EN.pictures);
    for (const p of parts.pictures) files.push({ name: `planque/pictures/${fileNameOf(p.step)}.webp`, data: p.data });
  }
  if (parts.leftOut.length) readme.push("", ...parts.leftOut.map((why) => PLANQUE_README_EN[why]));
  return { files, readme };
}

/** What may be exported, read at the person's tap with their own session: KIFF's answer for each agent. */
export type ExportAccess = Array<[agent: string, access: { use: boolean; oversee: boolean; manage: boolean }]>;

/**
 * A person's data download, as tafs cloud keeps it (Coach's store), and the only authority its job reads:
 * made only by the person's own tap, with who they are, what they may export and when they tapped. The job's payload names
 * its id alone, never a token.
 */
export interface DataExportJob {
  id: string;
  tenant: string;
  subject: string;
  capabilities: string[];
  access: ExportAccess;
  /** The tap: nothing newer is exported. */
  at: string;
  /** The language of the tap (the app's Accept-Language), for README.txt; read back through `readmeLang`. */
  lang?: string;
  /**
   * The phone's signatures for planque's exports, given at the tap: each a one-use, 5-minute `Planque-Device-Signature`
   * planque checks itself. Kept only until the run claims the job, which removes them before it reads planque.
   */
  planque?: { mine?: string; account?: string };
  status: "preparing" | "ready" | "failed";
  /** Every write is conditional on it (CoachStore.putAt), so two taps at once make one job. */
  version: number;
  /** kiff/agents' export, once its upload is done. */
  export?: string;
  size?: number;
  /** A fixed code, never words: why it failed. */
  failed?: "read" | "too_big" | "store";
}

/** How long a download is kept: kiff/agents ends it then too. */
export const DATA_EXPORT_KEPT_MS = 24 * 3600_000;
/** A job not started within this of its tap is refused, and the person taps again. */
export const DATA_EXPORT_START_MS = 10 * 60_000;
/** A preparing job older than this is taken as dead: a new tap starts another. */
export const DATA_EXPORT_STALE_MS = 20 * 60_000;

/** Under the account's prefix, so deleting the account erases them (account.ts). */
export const jobKey = (tenant: string, subject: string) => `${tenant}#data-export#${subject}`;
/** The job's id to its person: the run's payload names the id, and this names whose record to read. */
export const jobIdKey = (tenant: string, id: string) => `${tenant}#data-export-job#${id}`;
/** Claimed by the one run a job gets. */
export const jobRunKey = (tenant: string, id: string) => `${tenant}#data-export-run#${id}`;

/**
 * Only what existed at the tap, each as it was then: chats and their messages, notes, door cases and their messages, and
 * items. An item is its newest version written no later than the tap, with the earlier versions before it; one first
 * written after the tap isn't there. A case's proposal or closing after the tap is left out with the messages after it.
 * A chat's or note's time that can't be read is kept; an item's or a case's is left out (fails closed).
 */
export function asAtTap(data: ExportData, at: string): ExportData {
  const t = Date.parse(at);
  const before = (s: string | undefined) => !s || Number.isNaN(Date.parse(s)) || Date.parse(s) <= t;
  // Items and door cases fail closed: one whose time is missing or can't be read is left out, never taken as before.
  const known = (s: string | undefined) => !!s && !Number.isNaN(Date.parse(s)) && Date.parse(s) <= t;
  type Item = NonNullable<ExportData["tafs"][number]["items"]>[number];
  type Case = NonNullable<ExportData["tafs"][number]["door_cases"]>[number];
  const itemAt = (i: Omit<Item, "earlier">) => i.updated_at || i.at;
  const item = (i: Item): Item | undefined => {
    const { earlier, ...latest } = i;
    const versions = [...earlier, latest].filter((v) => known(itemAt(v)));
    const last = versions.pop();
    return last ? { ...last, earlier: versions } : undefined;
  };
  const doorCase = (c: Case): Case => {
    const { proposal, closed, ...rest } = c;
    return { ...rest, messages: c.messages.filter((m) => known(m.at)),
      ...(proposal && known(proposal.at) ? { proposal } : {}), ...(closed && known(closed.at) ? { closed } : {}) };
  };
  return {
    ...data,
    tafs: data.tafs.map((taf) => ({
      ...taf,
      chats: taf.chats.filter((c) => before(c.started)).map((c) => ({ ...c, messages: c.messages.filter((m) => before(m.at)) })),
      notes: taf.notes.filter((n) => before(n.updated)),
      ...(taf.items ? { items: taf.items.map(item).filter((i): i is Item => i !== undefined) } : {}),
      ...(taf.door_cases ? { door_cases: taf.door_cases.filter((c) => known(c.at)).map(doorCase) } : {}),
    })),
  };
}
