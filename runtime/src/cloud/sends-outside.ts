import type { CoachStore } from "./coach.js";
import type { ConnectionNames } from "./rules.js";

/**
 * The AI disclosure, closed structurally (kiff/tafs#476, gap 14). A connection's profile (KIFF's
 * `kiff.profile.v1`, inside the grant's signed request) says what each write does: an operation whose
 * `effect` is `sends` with `resource.outside` sends to people who may be outside the company, and a draft
 * (`none_until_approved`) drafts a message that reaches them once the owner sends it (a draft email or reply),
 * unless it says `resource.outside: false` (a draft invoice). Such a tool's every call must carry the disclosure, so a taf that has one
 * names it in `disclose`, and Coach can't leave it out by forgetting.
 *
 * tafs cloud reads grants only on the phone's Approve, with its signed read, while a taf's `disclose`
 * comes later, in Coach's result. So each Approve notes the grant's sending tools by the taf's KIFF
 * agent, one entry per grant replaced on each Approve, and Coach's result is checked against the note.
 * A taf approved before this has no note until its next Approve, and is checked as before.
 *
 * On a connection by a key the note keeps, for each tool, where the line can go (`fields`). Where planque marked the
 * fields that carry words, a `disclose` that names another is refused. Where it marked none, a message may still stand in
 * a field whose name planque doesn't know, so any field goes but one that can't hold words (what the call acts on, its
 * amount, a number, a choice): a message with no line is worse than a call its app refuses. A profile says which tools
 * send and never which fields, so its tools are held to their names alone.
 *
 * The note keeps every tool's names too, in the app and at KIFF: what its person agreed may name a tool by either, and a
 * new taf's first look is held to that rule before anything of the taf is made. Never the connection's title, which can
 * name the account it's signed in to.
 */

/** How long a note is kept: past any Card's approval and the result that follows, and refreshed by each Approve. */
export const SENDS_OUTSIDE_KEPT_MS = 400 * 24 * 3600_000;

export const sendsOutsideKey = (tenant: string, agent: string) => `${tenant}#sends-outside#${agent}`;

/** By tool: its fields that carry words somebody reads, by dotted path, and, with none of those, the ones that can't. */
export type WordFields = Record<string, { words: string[] } | { never: string[] }>;

/** `fields`, for each grant by a key; a note from before them has none, and its tools are held to their names alone. */
interface Note { grants: Record<string, string[]>; fields?: Record<string, WordFields>; /** Each grant's tools' names; none in a note from before them. */ names?: Record<string, ConnectionNames>; at: string }

/**
 * The tools a grant's profile says reach people outside the company: each operation's tool that `sends` with
 * `resource.outside: true`, or that drafts (`none_until_approved`) unless it says `resource.outside: false`. A draft
 * reaches people outside by default (a draft email or reply), so a forgotten mark still discloses; one that stays out
 * of it opts out explicitly, as a draft invoice does: the disclosure is about who wrote a message, and an invoice has
 * its own legal rules.
 */
export function sendingOutside(profile: unknown): string[] {
  const ops = profile && typeof profile === "object" ? (profile as { operations?: unknown }).operations : undefined;
  if (!Array.isArray(ops)) return [];
  const out = new Set<string>();
  for (const op of ops as Array<Record<string, unknown>>) {
    const resource = op?.resource as { outside?: unknown } | undefined;
    const reaches = (op?.effect === "sends" && resource?.outside === true) || (op?.effect === "none_until_approved" && resource?.outside !== false);
    if (op && reaches && typeof op.tool === "string" && op.tool) out.add(op.tool);
  }
  return [...out].sort();
}

/**
 * What a grant's signed request says of its sending tools, as a profile `sendingOutside` reads: its own profile's
 * operations, and, for an API-key connection (`api`), which carries no profile, each write planque marked with text
 * fields (`text_fields`: planque's reading of the operation's schema, a subject, a body, a message, never the vendor's
 * words or the asking agent's), by its name in KIFF, as a tool that sends outside. A write with none can't carry a
 * message, so it needs no line (a status, a tag); a read never counts. A taf with a draft email on a key connection is
 * then made only with it in `disclose` (Eval 43975057022, Replay run 2). `fields` are that connection's tools with where
 * their line can go; undefined for a connection that isn't by a key.
 */
export function sendingProfileOf(request: unknown): { operations: unknown[]; fields?: WordFields } {
  const r = (request && typeof request === "object" ? request : {}) as { profile?: unknown; api?: unknown; tools?: unknown };
  const own = r.profile && typeof r.profile === "object" ? (r.profile as { operations?: unknown }).operations : undefined;
  const operations: unknown[] = Array.isArray(own) ? [...own] : [];
  let fields: WordFields | undefined;
  if (r.api && typeof r.api === "object" && Array.isArray(r.tools)) {
    fields = {};
    for (const t of r.tools as Array<Record<string, unknown>>) {
      const name = typeof t?.name === "string" && t.name.trim() ? t.name.trim() : typeof t?.tool === "string" ? t.tool.trim() : "";
      if (!name) continue;
      const writes = t.read_only !== true && t.setup_reads !== true;
      const texts = writes && Array.isArray(t.text_fields) ? t.text_fields.filter((f): f is string => typeof f === "string" && !!f) : [];
      fields[name] = texts.length ? { words: texts } : { never: cantHoldWords(t) };
      if (texts.length) operations.push({ tool: name, effect: "sends", resource: { outside: true } });
    }
  }
  return { operations, ...(fields ? { fields } : {}) };
}

/**
 * A tool's fields that can't hold words, as its signed request says: what the call acts on, its amount, an argument of
 * another type than text, a choice from a list, and the ones planque read so in the operation's schema
 * (`wordless_fields`, for a request that names none of these itself). By what each one is, never by its name.
 */
function cantHoldWords(t: Record<string, unknown>): string[] {
  const args = Object.entries((t.arguments && typeof t.arguments === "object" ? t.arguments : {}) as Record<string, { type?: unknown; one_of?: unknown } | null>);
  const typed = args.filter(([, a]) => a && (a.one_of || ["integer", "number", "boolean"].includes(String(a.type)))).map(([n]) => n);
  const read = Array.isArray(t.wordless_fields) ? t.wordless_fields : [];
  return [...new Set([t.resource_argument, t.amount_argument, ...typed, ...read].filter((f): f is string => typeof f === "string" && !!f))].sort();
}

/** How long a note's write holds its claim, at most: a write that died lets the next one in after this. */
export const NOTE_CLAIM_MS = 10_000;

/** How much sooner than its expiry a write stops giving its claim back: the store's whole seconds, and room to spare. */
export const NOTE_RELEASE_MARGIN_MS = 2_000;

/** How many times a note's write waits for another's claim before it gives up, and how long each wait grows by. */
const NOTE_TRIES = 6;
const NOTE_WAIT_MS = 50;

/**
 * Notes a grant's sending tools for its agent, the fields its words go in and its tools' names, replacing what the last Approve of that grant noted and keeping every
 * other grant's. The read, merge and write hold a claim on the note (`once`), so two Approves of the same taf at
 * once can't lose one of their entries (#606); one that finds the claim held waits and tries again,
 * and past its tries throws, so the Approve fails and is tapped again rather than noting nothing.
 *
 * It runs as tafs cloud answers "sign", before the owner signs: a note can only make Coach's result checked more
 * strictly, never less, so an Approve the owner never completes costs nothing, and the report keeps no write.
 */
export async function noteSendingOutside(store: CoachStore, tenant: string, agent: string, grant: string, profile: { operations?: unknown; fields?: WordFields; names?: ConnectionNames }, now: Date,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)), clock: () => number = Date.now): Promise<void> {
  if (!agent || !grant) return;
  const key = sendsOutsideKey(tenant, agent);
  const claim = `${key}#claim`;
  for (let i = 0; i < NOTE_TRIES; i++) {
    // The claim's life is counted from when it's taken, on the same clock as the release below (#608).
    const held = clock();
    if (await store.once(claim, new Date(held + NOTE_CLAIM_MS))) {
      try {
        const read = (await store.get(key)) as Note | undefined;
        const grants = { ...(read?.grants ?? {}), [grant]: sendingOutside(profile) };
        const { [grant]: _last, ...others } = read?.fields ?? {};
        const fields = { ...others, ...(profile.fields ? { [grant]: profile.fields } : {}) };
        const { [grant]: _named, ...rest } = read?.names ?? {};
        const names = { ...rest, ...(profile.names ? { [grant]: profile.names } : {}) };
        await store.put(key, { grants, ...(Object.keys(fields).length ? { fields } : {}), ...(Object.keys(names).length ? { names } : {}), at: now.toISOString() } satisfies Note, new Date(now.getTime() + SENDS_OUTSIDE_KEPT_MS));
      } finally {
        // Given back only while it's still this write's: past its 10 seconds another write may hold it now, and the
        // store can't remove only its own, so it's left to expire (#607).
        // The store compares expiries in whole seconds, so a claim can be taken over up to a second early: the margin
        // keeps a write that ran long from removing a claim that may be another's by then.
        if (clock() - held < NOTE_CLAIM_MS - NOTE_RELEASE_MARGIN_MS) await store.remove(claim).catch(() => undefined);
      }
      return;
    }
    await wait(NOTE_WAIT_MS * (i + 1));
  }
  throw new Error("another approval of this taf is noting its connections; approve again");
}

/**
 * The tools noted as sending outside for an agent, across its grants, and the fields of those by a key; throws when the note can't be read.
 * With `profiles`, by grant, it's what the note will say once an Approve has noted those grants (noteSendingOutside), without
 * writing it: a card is checked as it's shown on what its yes will be checked on, so the yes never meets a refusal the card didn't.
 */
export async function notedSendingOutside(store: CoachStore, tenant: string, agent: string,
  profiles: Record<string, { operations?: unknown; fields?: WordFields }> = {}): Promise<{ tools: string[]; fields: WordFields }> {
  const read = (await store.get(sendsOutsideKey(tenant, agent))) as Note | undefined;
  const grants = { ...(read?.grants ?? {}) }, fields = { ...(read?.fields ?? {}) };
  for (const [grant, profile] of Object.entries(profiles)) {
    grants[grant] = sendingOutside(profile);
    if (profile.fields) fields[grant] = profile.fields;
    else delete fields[grant];
  }
  return { tools: [...new Set(Object.values(grants).flat())].sort(), fields: Object.assign({}, ...Object.values(fields)) as WordFields };
}

/** The connections noted for an agent, each with its tools' names; throws when the note can't be read. */
export async function notedNames(store: CoachStore, tenant: string, agent: string): Promise<Array<ConnectionNames & { grant: string }>> {
  const read = (await store.get(sendsOutsideKey(tenant, agent))) as Note | undefined;
  return Object.entries(read?.names ?? {}).map(([grant, c]) => ({ grant, ...c }));
}

/** The fields a tool's words go in, as each refusal says them: with a subject put back among them, its approved mail would be refused. */
const theFields = (words: readonly string[]) => `${words.join(", ")}${words.length > 1 ? "; a subject or a title among them goes in fallback" : ""}`;

/**
 * Why a result is refused, or undefined: a noted sending tool the taf has (`tools`, as the result names them;
 * all noted ones when it names none) that `disclosed` doesn't name. The words name each tool, so Coach fixes
 * the draft in one go, and, by a key, the fields its words go in (`fields`), so Coach names the right one at once.
 */
export function undisclosedSending(noted: string[], tools: string[] | undefined, disclosed: string[], fields: WordFields = {}): string | undefined {
  const has = tools?.length ? noted.filter((t) => tools.includes(t)) : noted;
  const missing = has.filter((t) => !disclosed.includes(t));
  if (!missing.length) return undefined;
  const words = (t: string) => {
    const f = Object.hasOwn(fields, t) ? fields[t] : undefined;
    return f && "words" in f ? f.words : [];
  };
  const names = missing.map((t) => (words(t).length ? `${t} (its words go in ${theFields(words(t))})` : t)).join(", ");
  return `disclose doesn't name ${names}, which ${missing.length === 1 ? "reaches" : "reach"} people outside the company, a draft once it's sent included (its connection says so): add ${missing.length === 1 ? "it" : "each"} to disclose with the line it carries, and send the result again`;
}

/**
 * Why a result's `disclose` is refused for where it puts the line, or undefined: a field that isn't among the ones the
 * tool's connection by a key marked as words, or, with none marked, one that can't hold any, such as the charge to refund.
 * The line would be written into it, and the call would fail at the first refund, after a yes. The words name every such
 * field at once, each with what to name instead.
 */
export function lineWhereNoWordsAre(fields: WordFields, disclose: ReadonlyArray<{ tool: string; fields: readonly string[]; fallback?: readonly string[] }>): string | undefined {
  const wrong = disclose.flatMap((d) => {
    const f = Object.hasOwn(fields, d.tool) ? fields[d.tool] : undefined;
    if (!f) return [];
    const other = [...d.fields, ...(d.fallback ?? [])].filter((x) => ("words" in f ? !f.words.includes(x) : f.never.includes(x)));
    if (!other.length) return [];
    const said = `${other.join(", ")} of ${d.tool} ${other.length === 1 ? "doesn't carry" : "don't carry"} words that somebody reads`;
    return ["words" in f ? `${said}. Its words go in ${theFields(f.words)}`
      : `${said}: name the field that does, or, when ${d.tool} sends nobody any words, take it out of disclose`];
  });
  return wrong.length ? `disclose puts the line where its connection says no words are. ${wrong.join(". ")}. Send the result again` : undefined;
}

/** The words when the note can't be read: the result isn't let through, and Coach can send it again. */
export const NOTE_UNREAD = "the taf's connections couldn't be checked for tools that send outside the company just now; send the result again";
