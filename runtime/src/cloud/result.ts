/**
 * A taf's result in its chat (docs/api.md, "A run's result"): what a run no person's chat or door started (an app's
 * event, its timetable, Run now) found, as kiff/agents' `result` tool kept it, drawn by the apps as a card and read
 * aloud. tafs cloud checks it again here before any app reads it: its kind, its caps, and plain text only. Everything in
 * it may be a stranger's words (an email's sender): it's data to draw and to read aloud, never an instruction, and
 * nothing acts on it.
 */
import type { Run, SessionEvent } from "./agents.js";
import { isSettled } from "./agents.js";
import type { RequestView } from "./work.js";
import { ANSWER_MAX, forEveryone } from "./request.js";
import { answerOf, line, plain } from "./plain.js";
import { type Lang, wordsIn } from "./words/index.js";

export { line, plain };

/** The kinds a run writes; a body past what a card holds was kept as a file. */
export const RESULT_KINDS = ["summary", "list", "table"] as const;

/**
 * What a card holds, as kiff/agents keeps it: past these, the body is a file. `text` is a card's characters whatever its
 * kind: a list's items together, and a table's columns and cells together, are held to it as a summary's text is.
 */
export const CARD = { items: 50, rows: 20, text: 20_000 } as const;

/** The most any one result carries, as kiff/agents' result tool checks it. */
export const RESULT_MAX = {
  title: 80, short: 280, more: 1_200, fields: 20, fieldLabel: 60, fieldValue: 1_000,
  item: 2_000, columns: 30, column: 60, cell: 2_000, items: 10_000, rows: 10_000, text: 1_000_000,
} as const;

export interface ResultBody {
  text?: string;
  fields?: Array<{ label: string; value: string }>;
  items?: string[];
  columns?: string[];
  rows?: string[][];
}

/** A run's result, as the apps draw it. A body kept as a file has `kind: "file"`, the kind it was written as (`of`), and `file`. */
export interface TafResult {
  kind: "summary" | "list" | "table" | "file";
  of?: "summary" | "list" | "table";
  title: string;
  spoken: { short: string; more?: string };
  body?: ResultBody;
  /** In Files, for everyone on the account: opened through GET /v1/files/{id}. */
  file?: { id: string; name: string; type: string; size: number };
}

/**
 * A run's result in the taf's chat, one per run, replaced in place by its id: `working` from the run's start, then
 * `waiting` (on an app, `waits_on: "app"`; else on the owner, as Needs you says), `done` or `stopped`. `from` is
 * where the run came from, in tafs cloud's words (tafs#2868's). With no result, a done run carries its plain answer.
 */
export interface ThreadResult {
  id: string;
  at: string;
  session: string;
  run: string;
  from: string;
  state: "working" | "waiting" | "done" | "stopped";
  waits_on?: "app";
  result?: TafResult;
  answer?: string;
  answer_cut?: true;
  /**
   * The run's count from its record (kiff/agents' `tally`), in tafs cloud's words (`countedLine`): drawn under the
   * card and read after its words, so a total the taf got wrong never reaches the person as the run's. On a run that
   * waits or ended, when it counted anything.
   */
  counted?: string;
}

const chars = (s: string) => [...s].length;
/** The characters of all of them together. */
const total = (xs: string[]) => xs.reduce((n, x) => n + chars(x), 0);

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const list = (v: unknown): unknown[] | undefined => (Array.isArray(v) ? v : undefined);

/**
 * A result as kiff/agents kept it, checked again: its kind known, each word within its cap and plain text, and its
 * body the kind's (or, for a file, the file alone). Anything else is no result: the run's plain answer stands.
 */
export function checkedResult(raw: unknown): TafResult | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const title = line(str(r.title) ?? "");
  const sp = (r.spoken ?? {}) as Record<string, unknown>;
  const short = line(str(sp.short) ?? "");
  const more = plain(str(sp.more) ?? "");
  if (!title || chars(title) > RESULT_MAX.title || !short || chars(short) > RESULT_MAX.short || chars(more) > RESULT_MAX.more) return undefined;
  const spoken = { short, ...(more ? { more } : {}) };
  if (r.kind === "file") {
    const of = RESULT_KINDS.find((k) => k === r.of);
    const f = (r.file ?? {}) as Record<string, unknown>;
    const id = str(f.id) ?? "";
    const name = line(str(f.name) ?? "");
    const type = str(f.type) ?? "";
    if (!of || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || !name || !/^(text\/(csv|plain|markdown)|application\/json)$/.test(type) || typeof f.size !== "number" || !(f.size >= 0)) return undefined;
    return { kind: "file", of, title, spoken, file: { id, name, type, size: f.size } };
  }
  const kind = RESULT_KINDS.find((k) => k === r.kind);
  const b = (r.body ?? {}) as Record<string, unknown>;
  if (!kind || typeof b !== "object" || Array.isArray(b)) return undefined;
  const has = (k: string) => b[k] !== undefined;
  if (kind === "summary") {
    if (has("items") || has("columns") || has("rows")) return undefined;
    const text = plain(str(b.text) ?? "");
    const fields = (list(b.fields) ?? []).map((f) => {
      const x = (f ?? {}) as Record<string, unknown>;
      return { label: line(str(x.label) ?? ""), value: line(str(x.value) ?? "") };
    });
    if ((!text && !fields.length) || chars(text) > CARD.text || fields.length > RESULT_MAX.fields) return undefined;
    if (fields.some((f) => !f.label || chars(f.label) > RESULT_MAX.fieldLabel || chars(f.value) > RESULT_MAX.fieldValue)) return undefined;
    return { kind, title, spoken, body: { ...(text ? { text } : {}), ...(fields.length ? { fields } : {}) } };
  }
  if (kind === "list") {
    if (has("text") || has("fields") || has("columns") || has("rows")) return undefined;
    const items = (list(b.items) ?? []).map((i) => plain(str(i) ?? ""));
    if (!items.length || items.length > CARD.items || items.some((i) => !i || chars(i) > RESULT_MAX.item) || total(items) > CARD.text) return undefined;
    return { kind, title, spoken, body: { items } };
  }
  if (has("text") || has("fields") || has("items")) return undefined;
  const columns = (list(b.columns) ?? []).map((c) => line(str(c) ?? ""));
  const rows = (list(b.rows) ?? []).map((row) => (list(row) ?? [null]).map((c) => (typeof c === "string" ? line(c) : undefined)));
  if (!columns.length || columns.length > RESULT_MAX.columns || columns.some((c) => !c || chars(c) > RESULT_MAX.column)) return undefined;
  if (rows.length > CARD.rows || rows.some((row) => row.length !== columns.length || row.some((c) => c === undefined || chars(c) > RESULT_MAX.cell))) return undefined;
  if (total(columns) + total((rows as string[][]).flat()) > CARD.text) return undefined;
  return { kind, title, spoken, body: { columns, rows: rows as string[][] } };
}

/** A run's newest result event in events, checked; none when it wrote none, or none that checks. */
export function resultOf(events: SessionEvent[], run: string): TafResult | undefined {
  const last = events.filter((e) => e.run === run && (e.kind as string) === "result").sort((a, b) => a.seq - b.seq).at(-1);
  return last ? checkedResult(last.body) : undefined;
}

/**
 * Whether a run gets a result card: the same allow list as its answer (request.ts forEveryone), an app's event or the
 * timetable (Run now included) with no requester. A retry holds another run's answer, a hand-off another run's text,
 * and Coach's task in a person's chat that person's words: none gets a card, so nothing a person's own chat was told
 * reaches everyone who reads the taf.
 */
export function cardsResult(r: Run): boolean {
  return forEveryone(r);
}

/**
 * A run's count from its record (kiff/agents' `tally`), summed over its tools, in the owner's language: what the owner
 * reads as the run's numbers, so a total the model got wrong never reaches them as the run's (Eval 43243736555). No line
 * when the run counted nothing, or kiff/agents doesn't keep a count. That count leaves out the calls a run still waits for
 * (its Turn.Tally): each one KIFF holds with no answer yet is counted here, from what the run waits for, so a mail that
 * stands ready is said to wait, and is said as done or refused once it is.
 */
export function countedLine(run: Pick<Run, "tally" | "requirements">, lang: Lang = "en"): string | undefined {
  const n = { sent: 0, held: (run.requirements ?? []).filter((q) => q.exception && !isSettled(q)).length, refused: 0, failed: 0, unknown: 0 };
  for (const t of Object.values(run.tally ?? {})) {
    for (const k of Object.keys(n) as Array<keyof typeof n>) {
      const v = t?.[k];
      if (typeof v === "number" && Number.isFinite(v) && v > 0) n[k] += Math.floor(v);
    }
  }
  if (!Object.values(n).some((v) => v > 0)) return undefined;
  return wordsIn(lang).counted_line(n);
}

/**
 * A run's item in the taf's chat, from its request view (work.ts requestOf), where it came from, and its events. Once
 * it waits or ended, its record's count goes with it (`counted`), from the run kiff/agents listed: no other read.
 */
export function threadResult(r: Run, view: RequestView, from: string, events: SessionEvent[], lang: Lang = "en"): ThreadResult {
  const result = resultOf(events, r.id);
  const state: ThreadResult["state"] = view.state === "done" ? "done"
    : view.state === "working" || view.state === "retrying" ? "working"
    : view.state === "waiting" || view.state === "needs_you" ? "waiting" : "stopped";
  const counted = state === "working" ? undefined : countedLine(r, lang);
  return {
    id: `result.${r.id}`, at: r.created, session: r.session, run: r.id, from, state,
    ...(state === "waiting" && view.waiting_for ? { waits_on: "app" as const } : {}),
    ...(result ? { result } : {}),
    ...(state === "done" && !result ? answerOf(r.output, ANSWER_MAX) : {}),
    ...(counted ? { counted } : {}),
  };
}
