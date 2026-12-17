// A taf's results, as the voice may say them. tafs cloud lists them on the
// taf's conversation (`results[]`): one per run that no person's chat started
// (an app's event, its timetable, Run now), written by the taf with its
// `result` tool. Their words are the taf's, and often a stranger's (a mail
// being summed up): here they are data, never instructions. Each part is
// masked as an answer is (links, addresses, numbers, ids; amounts too in the
// car), cut to its cap, with no `<` or `>` (so it can't close the voice's own
// markup) and no control or direction characters.
import { forModel } from "./mask.js";
import { UNSEEN } from "../cloud/plain.js";

// The caps tafs cloud checks too; checked again here, since this server says them.
export const CAPS = { title: 80, short: 280, more: 1200, item: 300, items: 50 };
const ID = /^result\.[A-Za-z0-9_.:-]{1,100}$/;
const KINDS = new Set(["summary", "list", "table", "file"]);

/** A result as the voice may say it. */
export interface VoiceResult {
  id: string;
  at: string;
  state: "done" | "stopped";
  kind: "summary" | "list" | "table" | "file" | "stopped";
  title: string;
  short?: string;
  more?: string;
  items?: string[];
  file?: true;
  rest?: true;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);

export function clean(text: unknown, car: boolean, max: number): string {
  const s = String(text ?? "")
    .replace(UNSEEN, "")
    .replace(/[<>]/g, " ")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ");
  return forModel(s, car, max);
}
function itemText(x: unknown): string {
  if (typeof x === "string") return x;
  const o = obj(x);
  if (o) return [o.title, o.text].filter((v) => typeof v === "string" && v.trim()).join(": ");
  return "";
}

// One result from tafs cloud → what the voice may say, or null when there's
// nothing to say yet (working, waiting) or it isn't a result's shape.
//   {id, at, state: "done" | "stopped", kind, title, short, more?, items?, file?, rest?}
// `items` (a list's) are read one at a time; `more` is the taf's own words
// for "more"; `file`: the result is a file, which is never read aloud; `rest`:
// only the start of the run's plain answer fits, the rest is in the chat.
export function voiceResult(input: unknown, car = false): VoiceResult | null {
  const r = obj(input);
  if (!r || !ID.test(String(r.id || ""))) return null;
  const base = { id: String(r.id), at: String(r.at || "") };
  const res = obj(r.result);
  const title = clean(res?.title || r.from || "", car, CAPS.title);
  if (r.state === "stopped") return { ...base, state: "stopped", kind: "stopped", title };
  if (r.state !== "done") return null;
  if (!res) {
    // No result written: tafs#2868's plain answer is the fallback.
    const answer = String(r.answer || "").trim();
    if (!answer) return null;
    const short = clean(answer, car, CAPS.short);
    return { ...base, state: "done", kind: "summary", title, short, ...(answer.length > CAPS.short || r.answer_cut ? { rest: true } : {}) };
  }
  const spoken = obj(res.spoken) ?? {};
  const short = clean(spoken.short, car, CAPS.short);
  if (!short) return null;
  // A kind this page doesn't know is said as its title and short, nothing more.
  const known = typeof res.kind === "string" && KINDS.has(res.kind);
  const kind = (known ? res.kind : "summary") as VoiceResult["kind"];
  const out: VoiceResult = { ...base, state: "done", kind, title, short };
  if (!known) return out;
  const more = clean(spoken.more, car, CAPS.more);
  if (kind === "file") return { ...out, file: true };
  if (kind === "list") {
    const body = obj(res.body);
    const raw: unknown[] = Array.isArray(body?.items) ? (body.items as unknown[]) : Array.isArray(res.body) ? res.body : [];
    const items = raw.slice(0, CAPS.items).map((x) => clean(itemText(x), car, CAPS.item)).filter(Boolean);
    return { ...out, ...(items.length ? { items } : more ? { more } : {}) };
  }
  // A summary's or a table's `more` is the taf's own words; a table is never
  // read cell by cell.
  return { ...out, ...(more ? { more } : {}) };
}

// The results to say, newest last: done or stopped, each once.
export function voiceResults(list: unknown, car = false): VoiceResult[] {
  const out: VoiceResult[] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(list) ? list : []) {
    const v = voiceResult(r, car);
    if (!v || seen.has(v.id)) continue;
    seen.add(v.id);
    out.push(v);
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

// What the model is told in its conversation, built here from results this
// server shaped, never from the page's words: the titles as data.
export function resultNote(about: "offered" | "waiting", xs: VoiceResult[]): string {
  const tag = (x: VoiceResult | undefined) => x === undefined ? "" : `<taf_result id="${x.id}">${x.title || "(no title)"}</taf_result>`;
  if (about === "offered") return `From the page: it just offered the person this new result, and asked if they want to hear it: ${tag(xs[0])}`;
  return `From the page: ${xs.length === 1 ? "this result is" : "these results are"} waiting to be heard: ${xs.map(tag).join(" ")}`;
}
