import { createHash } from "node:crypto";
import { tellChange } from "../push.js";
import { type Lang, type Words, wordsIn } from "../words/index.js";
import { type SectionEntry, whenOf } from "../record-sections.js";
import type { Taf } from "../handler.js";
import { APPS, type DoorApp } from "./apps.js";
import { replySubject } from "./email.js";
import { answerHeldReply, answerKnock, defang, heldDraft, replyPrompt, type ProposalKind, DoorError, type DoorsContext, doorsOf, heldRepliesOf, knocksOf, oneLine, type Owner,
  holdingOf, plainText, sentOf, textSHA256, unsentOf, update, whoOf } from "./doors.js";
import { type Arrival, DOOR, type Door, doorKeys, type HeldReply, type Knock, type Reply, type ThreadRef } from "./model.js";
import { cut, writerName } from "./text.js";
import { concernWords } from "./guard.js";
import { DOOR as DOOR_CHANNELS } from "../request.js";
import { HIDDEN_IN_NAMES, INVISIBLE, line } from "../plain.js";

/**
 * A door's cases: each mail conversation that came through a door, as one thread the apps draw the same way
 * for every taf. A case is grouped by its door, its sender and its thread's root, as the thread's chat is: a stranger's
 * knock, the run that answers a key's message and the reply sent all go on one timeline. Its status and its actions
 * are tafs cloud's: the apps draw buttons only from `actions`, never from the status, and never from the taf's words.
 *
 * Cases are kept only where they're switched on (DoorsConfig.keepCases), once the privacy page, the door's DPIA and
 * the account export name what a case keeps. Until then no door message makes a case, and the case routes list none.
 */

/**
 * Where a case stands: something waits for the owner; the taf is on it; it was answered; the reply that went asks the
 * writer something (from the proposal step on); or the owner closed or archived it.
 */
export type CaseStatus = "waiting_on_you" | "working" | "handled" | "waiting_on_them" | "closed";

/** Every action a case can offer, by id: the apps map each to a button, with the label tafs cloud sends. */
export const CASE_ACTIONS = ["send", "edit", "reply_myself", "close", "archive", "keep", "undo", "pair", "do_it", "connect_app"] as const;
export type CaseActionID = (typeof CASE_ACTIONS)[number];

/** The actions that write to someone outside, so the case route takes a device signature or a passkey for them. */
export const SIGNED_ACTIONS = ["send", "reply_myself"] as const;

/** How long an archived case can be brought back. */
export const CASE_UNDO_DAYS = 30;
/** Messages kept on one case's timeline, newest kept. */
export const CASE_MESSAGES = 50;
/** Cases listed per taf, newest activity first. */
export const CASES_KEPT = 100;
/** The most characters of the taf's one-line reason. */
export const REASON_CHARS = 200;
/** Attachment names kept per message, and characters per name. */
const ATTACHMENT_NAMES = { most: 20, chars: 120 } as const;

export interface CaseMessage {
  /** Incoming: the message's own id, hashed, so a message taken again goes on its case once. */
  id?: string;
  dir: "in" | "out";
  from: string;
  name?: string;
  to: string;
  subject?: string;
  /** The text: of a message in, cut as a knock's is (none of tafs cloud's own mail); of a reply, as sent. */
  text?: string;
  attachments: number;
  attachment_names?: string[];
  /** Incoming: whether the door proved who wrote it. */
  proof?: "pass" | "fail" | "none";
  /** Incoming, from one of tafs cloud's own sending domains: for reading only. */
  ours?: true;
  /** Outgoing: whose mail it is. The taf's sent on its own, or the owner's (their own words, or a draft they sent). */
  by?: "taf" | "owner";
  knock?: string;
  run?: string;
  at: string;
}

export interface Case {
  id: string;
  door: string;
  app: string;
  /** The thread's sender: the only one a reply goes to. */
  from: string;
  name?: string;
  subject?: string;
  /** Where a reply goes back, in the same thread. */
  thread: ThreadRef;
  messages: CaseMessage[];
  /** Older messages no longer on the timeline (past CASE_MESSAGES), counted so the case says so. */
  cut?: number;
  /** When the case opened: its first message's time, set once and never moved, so "Since" is when the thread started. */
  /** Its number on its taf (a handle, "Case 12"), given once in the order cases opened; none until it's first read or written. */
  n?: number;
  opened?: string;
  runs: string[];
  /** The runs whose answer tafs cloud settled: their work is over, whatever became of the reply. */
  ended?: string[];
  knocks: string[];
  /** The case's knocks the owner answered (Do it or Ignore): one that falls off the taf's newest knocks stays answered. */
  answered?: string[];
  closed?: { at: string; how: "close" | "archive"; undo_until?: string };
  /**
   * The taf's proposal on the case's latest message (doors.ts PROPOSAL): its kind and its own reason, kept as written and
   * served only through reasonText. A new message clears it; Keep drops an archive proposal.
   */
  proposed?: { kind: ProposalKind; reason?: string; run: string; at: string };
  at: string;
}

const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 24 * 3600_000);

/** A case's id: its door, its sender and its thread's root, as the thread's chat keys them. */
export function caseID(door: string, from: string, threadKey: string): string {
  return `c-${createHash("sha256").update(["case", door, from.toLowerCase(), threadKey].join("\u0000")).digest("base64url").slice(0, 22)}`;
}

/** Whether cases are kept here at all: off, no door message makes or changes a case, and the routes list none. */
export async function casesOn(ctx: DoorsContext): Promise<boolean> {
  return (await ctx.doors.config()).keepCases === true;
}

/** A timeline kept to its newest CASE_MESSAGES, with the count of older ones it no longer has. */
function keptMessages(c: Case, messages: CaseMessage[]): void {
  const over = messages.length - CASE_MESSAGES;
  c.messages = over > 0 ? messages.slice(over) : messages;
  if (over > 0) c.cut = (c.cut ?? 0) + over;
}

/**
 * The cases past the newest CASES_KEPT that may go: each one's runs read, and one with a reply waiting for the owner
 * (a held draft) stays, however old. Only cases read here can go: one the list gained since is kept until the next write.
 */
async function mayDrop(ctx: DoorsContext, tenant: string, taf: string, id: string): Promise<Set<string>> {
  const { store } = ctx.doors;
  const ids = [id, ...(((await store.get(doorKeys.cases(tenant, taf))) as { ids?: string[] } | undefined)?.ids ?? []).filter((x) => x !== id)];
  const past = ids.slice(CASES_KEPT);
  if (!past.length) return new Set();
  const waiting = new Set((await heldRepliesOf(store, tenant, taf)).map((h) => h.reply.run));
  const read = await Promise.all(past.map((x) => store.get(doorKeys.case(tenant, taf, x)) as Promise<Case | undefined>));
  return new Set(past.filter((x, i) => !(read[i]?.runs ?? []).some((r) => waiting.has(r))));
}

async function writeCase(ctx: DoorsContext, tenant: string, taf: string, id: string, change: (c: Case | undefined) => Case | undefined): Promise<Case | undefined> {
  if (!(await casesOn(ctx))) return undefined;
  const { store } = ctx.doors;
  const until = addDays(ctx.now, DOOR.threadDays);
  const next = await update<Case>(store, doorKeys.case(tenant, taf, id), change, until);
  if (next) {
    const droppable = await mayDrop(ctx, tenant, taf, id);
    let dropped: string[] = [];
    await update<{ ids: string[] }>(store, doorKeys.cases(tenant, taf), (read) => {
      const ids = [id, ...(read?.ids ?? []).filter((x) => x !== id)];
      // The newest CASES_KEPT stay; of the older ones, a case with a draft waiting for the owner stays too, and so does
      // one not read above. The rest go.
      dropped = ids.slice(CASES_KEPT).filter((x) => droppable.has(x));
      return { ids: ids.filter((x) => !dropped.includes(x)) };
    }, until);
    // A case that falls off the list goes with it, so the list names every case kept and removing the taf removes all.
    for (const old of dropped) await store.remove(doorKeys.case(tenant, taf, old));
  }
  return next;
}

/**
 * A message that came through a door goes on its case, made if it's the thread's first: as a knock (`knock`), or as a
 * key's message whose run answers it (`run`, added once the run started). A new message opens a closed case again.
 */
export async function noteArrival(ctx: DoorsContext, tenant: string, taf: string, door: Door, app: DoorApp, a: Arrival, link: { knock?: string; run?: string }): Promise<{ id: string; message: string } | undefined> {
  if (!(await casesOn(ctx))) return undefined;
  const id = caseID(door.id, a.from, a.threadKey);
  const messageID = createHash("sha256").update(["case-message", a.route, a.from, a.id].join("\u0000")).digest("base64url").slice(0, 16);
  // On every door, a file's name and the subject lose HIDDEN_IN_NAMES's characters, which can turn a name around or hide part of it.
  const names = (a.attachmentNames ?? []).slice(0, ATTACHMENT_NAMES.most).map((n) => oneLine(n.replace(HIDDEN_IN_NAMES, ""), ATTACHMENT_NAMES.chars)).filter(Boolean);
  const subject = a.subject?.replace(HIDDEN_IN_NAMES, "");
  const message: CaseMessage = {
    id: messageID, dir: "in", from: a.from, ...(writerName(a.name) ? { name: writerName(a.name) } : {}), to: door.address,
    // tafs cloud's own mail keeps no subject or text anywhere (a sign-in code is in one of them).
    ...(subject && !a.ours ? { subject } : {}),
    ...(!a.ours && a.text ? { text: cut(a.text).text } : {}),
    attachments: a.attachments, ...(names.length ? { attachment_names: names } : {}),
    proof: a.spoofed ? "fail" : app.proof === "proven" && a.proven ? "pass" : "none",
    ...(a.ours ? { ours: true as const } : {}),
    ...(link.knock ? { knock: link.knock } : {}), ...(link.run ? { run: link.run } : {}),
    at: ctx.now.toISOString(),
  };
  await writeCase(ctx, tenant, taf, id, (read) => {
    const c: Case = read ?? { id, door: door.id, app: app.id, from: a.from, ...(writerName(a.name) ? { name: writerName(a.name) } : {}), ...(subject && !a.ours ? { subject } : {}),
      thread: a.thread, messages: [], runs: [], knocks: [], at: message.at, opened: message.at };
    // A message taken again (a provider's retry, a message held for credits and replayed) is the same message.
    if (!c.messages.some((m) => m.id === messageID)) keptMessages(c, [...c.messages, message]);
    if (link.knock && !c.knocks.includes(link.knock)) c.knocks = [...c.knocks, link.knock];
    if (link.run && !c.runs.includes(link.run)) c.runs = [...c.runs, link.run];
    c.thread = a.thread;
    delete c.closed;
    // A new message is answered afresh: the last one's proposal is over.
    delete c.proposed;
    c.at = message.at;
    return c;
  });
  return { id, message: messageID };
}

/** The run started for a case's message, once kiff/agents named it: tied to that message, by its id. */
export async function noteRun(ctx: DoorsContext, tenant: string, taf: string, id: string, message: string, run: string): Promise<void> {
  await writeCase(ctx, tenant, taf, id, (c) => {
    if (!c) return undefined;
    if (!c.runs.includes(run)) c.runs = [...c.runs, run];
    const m = c.messages.find((x) => x.id === message);
    if (m) m.run = run;
    return c;
  });
}

/** tafs cloud settled a case's run (its reply sent, held, said not sent, or none due): its work is over. */
export async function noteRunEnded(ctx: DoorsContext, tenant: string, taf: string, id: string, run: string): Promise<void> {
  await writeCase(ctx, tenant, taf, id, (c) => {
    if (!c) return undefined;
    if (!(c.ended ?? []).includes(run)) c.ended = [...(c.ended ?? []), run].slice(-CASE_MESSAGES);
    return c;
  });
}

/** The taf proposed what becomes of the case's message, with its own reason (doors.ts proposalIn). */
export async function noteProposal(ctx: DoorsContext, tenant: string, taf: string, id: string, run: string, p: { kind: ProposalKind; reason: string }): Promise<void> {
  await writeCase(ctx, tenant, taf, id, (c) => {
    if (!c) return undefined;
    // Only the run of the case's latest message proposes: an older run's proposal never covers a newer message.
    if ([...c.messages].reverse().find((m) => m.dir === "in")?.run !== run) return c;
    c.proposed = { kind: p.kind, ...(p.reason ? { reason: p.reason } : {}), run, at: ctx.now.toISOString() };
    return c;
  });
}

/**
 * The owner answered a knock (Do it or Ignore): its case keeps that, so once the knock falls off the taf's newest knocks
 * the case still reads as answered, never as a message nobody answered. Nothing when no case covers the knock.
 */
export async function noteKnockAnswered(ctx: DoorsContext, tenant: string, taf: string, knock: string): Promise<void> {
  const id = (await onCases(ctx, tenant, taf)).knocks.get(knock);
  if (!id) return;
  await writeCase(ctx, tenant, taf, id, (c) => {
    if (!c) return undefined;
    if (!(c.answered ?? []).includes(knock)) c.answered = [...(c.answered ?? []), knock].slice(-CASE_MESSAGES);
    return c;
  });
}

/** A reply that went out through the door goes on its case, as sent. */
export async function noteSent(ctx: DoorsContext, tenant: string, taf: string, door: Door, reply: Reply, text: string, by: "taf" | "owner"): Promise<void> {
  if (!reply.case) return;
  await writeCase(ctx, tenant, taf, reply.case, (c) => {
    if (!c) return undefined;
    keptMessages(c, [...c.messages, {
      dir: "out" as const, from: door.address, to: reply.to, subject: replySubject(reply.subject), text,
      attachments: 0, by, ...(reply.run ? { run: reply.run } : {}), at: ctx.now.toISOString(),
    }]);
    c.at = ctx.now.toISOString();
    return c;
  });
}

/**
 * What the taf's cases cover while they're kept: each run and knock with its case's id, and the cases' ids. Every read
 * that also lists held replies, writers or knocks (the doors read, the taf's chat) marks such an item with its case
 * (doors.ts withCase), so an app that draws cases leaves it to its case and a build that draws none still sees it.
 * Empty when off.
 */
export async function onCases(ctx: DoorsContext, tenant: string, taf: string): Promise<{ runs: Map<string, string>; knocks: Map<string, string>; ids: Set<string> }> {
  const kept = await casesOn(ctx) ? await casesOf(ctx, tenant, taf) : [];
  return {
    runs: new Map(kept.flatMap((c) => c.runs.map((r) => [r, c.id] as const))),
    knocks: new Map(kept.flatMap((c) => c.knocks.map((k) => [k, c.id] as const))),
    ids: new Set(kept.map((c) => c.id)),
  };
}

/** A taf's cases, newest activity first, each with its number (numbered). */
export async function casesOf(ctx: DoorsContext, tenant: string, taf: string): Promise<Case[]> {
  const ids = ((await ctx.doors.store.get(doorKeys.cases(tenant, taf))) as { ids?: string[] } | undefined)?.ids ?? [];
  const all = await Promise.all(ids.map((id) => ctx.doors.store.get(doorKeys.case(tenant, taf, id)) as Promise<Case | undefined>));
  return numbered(ctx, tenant, taf, all.filter((c): c is Case => !!c));
}

/**
 * Gives each case without a number the next one, in the order they opened, and keeps it on the case. The count is the
 * taf's and only goes up, so a number is never given twice, even to a case that ends; a case another read numbered
 * meanwhile keeps that one, and the number taken here is skipped, never reused.
 */
async function numbered(ctx: DoorsContext, tenant: string, taf: string, cases: Case[]): Promise<Case[]> {
  const unnumbered = cases.filter((c) => c.n === undefined)
    .sort((a, b) => (a.opened ?? a.at).localeCompare(b.opened ?? b.at) || a.id.localeCompare(b.id));
  for (const c of unnumbered) {
    const next = (await update<{ n: number }>(ctx.doors.store, doorKeys.caseCount(tenant, taf), (read) => ({ n: (read?.n ?? 0) + 1 })))!.n;
    const kept = await update<Case>(ctx.doors.store, doorKeys.case(tenant, taf, c.id),
      (read) => (read && read.n === undefined ? { ...read, n: next } : read), addDays(ctx.now, DOOR.threadDays));
    c.n = kept?.n ?? next;
  }
  return cases;
}

/** A case's items, removed with its taf's doors. */
export async function removeCases(ctx: DoorsContext, tenant: string, taf: string): Promise<void> {
  for (const c of await casesOf(ctx, tenant, taf)) await ctx.doors.store.remove(doorKeys.case(tenant, taf, c.id));
  await ctx.doors.store.remove(doorKeys.cases(tenant, taf));
  await ctx.doors.store.remove(doorKeys.caseCount(tenant, taf));
}

/**
 * The taf's one-line reason, as every app shows it (its three guards): plain text on one line, no
 * control, line-separator, direction or zero-width character, no Markdown, and no link, domain or address left live, cut at
 * REASON_CHARS. It is served apart, as the taf's, and never read to decide anything.
 */
export function reasonText(s: string): string {
  const flat = oneLine(plainText(s).replace(INVISIBLE, ""), REASON_CHARS);
  return defang(flat);
}

/** What the case route shows of the taf's proposal. */
export interface Proposal {
  /** `archive`: the taf found nothing to answer, and nothing was sent; Archive or Keep. */
  kind: "draft" | "needs_you" | "archive";
  /** The taf's own reason, labelled as its words: never the app's or KIFF's voice. */
  /**
   * `at`: when the taf wrote it (the held reply's time, or its proposal's), so the thread can draw the note's time.
   * `line` and `short_line`: the note's line, wide and narrow, saying it went to nobody ("not sent to Ben").
   */
  reason?: { by: "taf"; label: string; text: string; at: string; line: string; short_line: string };
  /**
   * `at`: when the taf drafted it, the held reply's time: a draft waits unsent, so it is never a sent message's time.
   * `line` and `short_line`: who it's to, by which channel, and that it isn't sent yet, wide and narrow.
   */
  draft?: { to: string; name?: string; subject: string; text: string; text_sha256: string; at: string; line: string; short_line: string };
  cant_do?: NonNullable<HeldReply["cant_do"]>;
  needs?: HeldReply["needs"];
}

interface CaseState {
  c: Case;
  held?: HeldReply;
  knock?: Knock;
  /** The case's latest run has neither ended with a reply held nor been answered. */
  working: boolean;
  door?: Door;
  /**
   * The case's latest message knocked, and its knock is gone from the taf's kept knocks (past the newest
   * DOOR.knocksKept): nobody answered it, and Pair and Do it went with the knock. It waits for the owner, never handled.
   */
  knockGone?: true;
  /**
   * The case's latest run's door reply was given up on and is kept for Send again: the writer got nothing, so the
   * case waits for the owner, never handled.
   */
  unsent?: true;
  /**
   * The case's latest run is paused on a call KIFF holds for the owner (a post kept until its end, a refund): nothing
   * goes until they answer it in Needs you, so the case waits on them, never working.
   */
  holding?: true;
  /** When replies went through the door that the case couldn't be told of (Sent.unrecorded), oldest first. */
  unrecorded: string[];
}

/** What a taf's cases are read against, read once for all of them. */
interface DoorState {
  held: HeldReply[];
  knocks: Knock[];
  sent: Awaited<ReturnType<typeof sentOf>>;
  doors: Door[];
  /** Of the cases' latest runs, those whose door reply was given up on and waits for Send again. */
  unsent: Set<string>;
  /** Of the cases' latest runs, those paused on a call KIFF holds for the owner. */
  holding: Set<string>;
}

async function doorStateOf(ctx: DoorsContext, tenant: string, taf: string, cases: Case[]): Promise<DoorState> {
  const { store } = ctx.doors;
  const latest = [...new Set(cases.filter((c) => !c.closed).map((c) => c.runs.at(-1)).filter((r): r is string => !!r))];
  const [held, knocks, sent, doors, unsent, holding] = await Promise.all([heldRepliesOf(store, tenant, taf), knocksOf(store, tenant, taf),
    sentOf(store, tenant, taf), doorsOf(store, tenant, taf), unsentOf(store, tenant, taf, latest), holdingOf(ctx, tenant, taf, latest)]);
  return { held, knocks, sent, doors, unsent, holding };
}

function stateOf(d: DoorState, c: Case): CaseState {
  const h = d.held.filter((x) => c.runs.includes(x.reply.run)).at(-1);
  const knock = d.knocks.filter((k) => c.knocks.includes(k.id) && k.state === "open").at(-1);
  const last = c.runs.at(-1);
  // At work until tafs cloud settled the run's answer, or a reply of it went or was said not sent.
  const working = !!last && !h && !(c.ended ?? []).includes(last) && !d.sent.some((s) => s.run === last && s.status !== "held");
  const door = d.doors.find((x) => x.id === c.door);
  const lastIn = [...c.messages].reverse().find((m) => m.dir === "in");
  const knockGone = !knock && !h && !!lastIn?.knock && !lastIn.run && !(c.answered ?? []).includes(lastIn.knock)
    && !d.knocks.some((k) => k.id === lastIn.knock);
  const unrecorded = d.sent.filter((x) => x.unrecorded && c.runs.includes(x.run)).map((x) => x.at).sort();
  const unsent = !h && !!last && d.unsent.has(last);
  const holding = working && d.holding.has(last!);
  return { c, ...(h ? { held: h } : {}), ...(knock ? { knock } : {}), working, ...(door ? { door } : {}), ...(knockGone ? { knockGone: true as const } : {}),
    ...(unsent ? { unsent: true as const } : {}), ...(holding ? { holding: true as const } : {}), unrecorded };
}

/** Whether tafs cloud itself sends through this door, so the owner's words can go back through it. */
function sendsThrough(door: Door | undefined): boolean {
  return door?.kind === "email" || door?.kind === "whatsapp";
}

/**
 * The actions a case offers now, from its state only: what's held, what knocks, how it was closed. Never from the taf's
 * words, which can say anything: two cases alike but for their reasons offer the same actions.
 */
export function actionsOf(s: CaseState, now: Date): CaseActionID[] {
  const { c, held, knock } = s;
  if (c.closed) return c.closed.how === "archive" && c.closed.undo_until && Date.parse(c.closed.undo_until) > now.getTime() ? ["undo"] : [];
  // Send, Edit and Reply myself only where tafs cloud sends through the door; on a door the taf posts to itself (Slack,
  // Telegram), nothing of the owner's would reach the writer.
  const writes = sendsThrough(s.door);
  if (held && !held.cant_do) return writes ? ["send", "edit", "reply_myself", "close"] : ["close"];
  // A writer the taf couldn't answer: with a draft of the owner's reply, the same as a draft; without one, the owner's own
  // words. Either way it's the owner's mail, never sent by the taf.
  if (held?.cant_do) {
    const own = writes ? (held.text ? ["send" as const, "edit" as const, "reply_myself" as const] : ["reply_myself" as const]) : [];
    return [...(held.cant_do === "no_app" ? ["connect_app" as const] : []), ...own, "close"];
  }
  if (knock) {
    return [
      ...(knock.proof === "pass" && !knock.ours && !knock.paired ? ["pair" as const] : []),
      ...(!knock.ours && knock.text ? ["do_it" as const] : []),
      "close",
    ];
  }
  // Its knock is gone: nothing left to pair or run, so the owner closes it once they've seen it.
  if (s.knockGone) return ["close"];
  if (s.working) return [];
  // The taf proposed archiving it: Archive, or Keep it as handled. Archive is still the owner's tap.
  return s.c.proposed?.kind === "archive" ? ["archive", "keep"] : ["archive"];
}

function statusOf(s: CaseState): CaseStatus {
  if (s.c.closed) return "closed";
  if (s.held || s.knock || s.knockGone || s.unsent || s.holding) return "waiting_on_you";
  if (s.working) return "working";
  return s.c.proposed?.kind === "archive" ? "waiting_on_you" : "handled";
}

function labelOf(w: Words, id: CaseActionID): string {
  switch (id) {
    case "send": return w.door_reply_send;
    case "edit": return w.case_edit;
    case "reply_myself": return w.case_reply_myself;
    case "close": return w.case_close;
    case "archive": return w.case_archive;
    case "keep": return w.case_keep;
    case "undo": return w.case_undo;
    case "pair": return w.case_pair;
    case "do_it": return w.case_do_it;
    case "connect_app": return w.door_cant_do_action;
  }
}

function proposalOf(s: CaseState, w: Words, taf: Taf): Proposal | undefined {
  // The taf's own reason, from the reply it held or from its proposal: always through reasonText, labelled as its words.
  const said = (raw: string | undefined, at: string) => {
    const text = raw ? reasonText(raw) : "";
    return text ? { reason: { by: "taf" as const, label: w.case_says(taf.name), text, at,
      line: w.case_note_line(taf.name, whoOf(s.c.name, s.c.from)), short_line: w.case_note_short(taf.name) } } : {};
  };
  // The draft as the owner will send it: their own mail, with no AI line, to the thread's sender only (no Cc, and no
  // address the mail names).
  const draftOf = (h: HeldReply) => {
    const r = h.reply;
    const text = heldDraft(h, taf.writesFor);
    return { to: r.to, ...(writerName(r.name) ? { name: writerName(r.name) } : {}), subject: replySubject(r.subject), text, text_sha256: textSHA256(text), at: h.at,
      line: w.case_draft_line(whoOf(r.name, r.to), channelOf(s, w)), short_line: w.case_draft_short };
  };
  // Why the reply was held (guard.ts: a link off the door's list, another address, an app named), in the person's
  // language, exactly as the doors read serves a held reply's: the thread draws them above Send, as its card does.
  const concerns = (h: HeldReply) =>
    h.concern_codes?.length ? { concerns: h.concern_codes.map((c) => concernWords(w, c)) } : h.concerns?.length ? { concerns: h.concerns } : {};
  const { held } = s;
  if (held && !held.cant_do) return { kind: "draft", ...said(held.reason, held.at), draft: draftOf(held), ...concerns(held) };
  if (held?.cant_do) {
    const why = { cant_do: held.cant_do, ...(held.needs?.length ? { needs: held.needs } : {}), ...concerns(held) };
    // A writer the taf couldn't answer, with the reply it drafted for the owner to send as their own, or none.
    return held.text ? { kind: "draft", ...said(held.reason, held.at), draft: draftOf(held), ...why } : { kind: "needs_you", ...said(held.reason, held.at), ...why };
  }
  if (s.knock || s.knockGone) return { kind: "needs_you" };
  if (!s.working && !s.c.closed && s.c.proposed?.kind === "archive") return { kind: "archive", ...said(s.c.proposed.reason, s.c.proposed.at) };
  return undefined;
}

/** A case's status as an item's state is served (items.ts servedState): its code, its words, and the tone apps draw. */
const CASE_TONES: Record<CaseStatus, string> = { waiting_on_you: "waiting_on_you", working: "in_progress", waiting_on_them: "neutral", handled: "done", closed: "done" };

function caseState(w: Words, code: CaseStatus): { code: CaseStatus; label: string; tone: string } {
  const label = { waiting_on_you: w.case_state_waiting_on_you, working: w.case_state_working, waiting_on_them: w.case_state_waiting_on_them,
    handled: w.case_state_handled, closed: w.case_state_closed }[code];
  return { code, label, tone: CASE_TONES[code] };
}

/** The most characters of the writer's words a case's card quotes, its ellipsis included. */
export const QUOTE_CHARS = 200;

/**
 * The writer's latest words, as a case's card quotes them in an item's own shape (a text preview, `by: them`): plain, on
 * one line, no Markdown, every link and host inactive, cut. None for a case whose last message in has no text, or is
 * one of tafs cloud's own mails.
 */
export function caseQuote(c: Pick<Case, "messages">): string | undefined {
  const last = [...c.messages].reverse().find((m) => m.dir === "in" && !m.ours && m.text?.trim());
  if (!last) return undefined;
  const words = defang(line(plainText(last.text!)));
  if (!words) return undefined;
  const chars = [...words];
  return chars.length <= QUOTE_CHARS ? words : `${chars.slice(0, QUOTE_CHARS - 1).join("").trimEnd()}…`;
}

/** The case's channel as a word, from its door's kind (the case's own door id once the door is gone): none for one it can't name. */
function channelOf(s: CaseState, w: Words): string | undefined {
  const kind = s.door?.kind ?? s.c.door;
  return kind === "email" ? w.door_name("email", "email") : DOOR_CHANNELS[kind];
}

/** The case's channel in words, as fromWords says a run's ("By email"). */
function sourceLineOf(s: CaseState, w: Words): string {
  return w.from_door(channelOf(s, w));
}

/**
 * When the case started: when it opened, or, for a case kept before that was, its oldest message while none was cut.
 * None when older messages were cut, so "Since" never names a day after the thread began.
 */
function startedAt(c: Case): string | undefined {
  if (c.opened) return c.opened;
  if (c.cut || !c.messages.length) return undefined;
  return c.messages.map((m) => m.at).reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
}

/**
 * The case's status line's date, from when the case started (never its latest activity, which moves with every message
 * and reply), as a day in the person's language and zone, with its year only when it isn't this year's. None when the
 * start isn't known.
 */
function sinceLineOf(c: Case, w: Words, lang: string, zone: string, now: Date): string | undefined {
  const at = startedAt(c);
  if (!at || Number.isNaN(Date.parse(at))) return undefined;
  const format = (tz: string) => {
    const year = new Intl.DateTimeFormat("en", { timeZone: tz, year: "numeric" });
    const other = year.format(new Date(at)) !== year.format(now);
    return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { timeZone: tz, day: "numeric", month: "short", ...(other ? { year: "numeric" as const } : {}) })
      .format(new Date(at));
  };
  let day: string;
  try { day = format(zone); } catch { day = format("UTC"); }
  return w.case_since(day);
}

/** A sent message's line, by whose mail it is: a person's on the account ("Sent by a person"), or the taf's on its own ("Sent by Refunds"). */
function byLineOf(w: Words, taf: Taf, m: CaseMessage): string | undefined {
  if (m.dir !== "out" || !m.by) return undefined;
  return m.by === "owner" ? w.case_sent_by_person : w.case_sent_by_taf(taf.name);
}

/** A case as the list shows it: one row of Activity. */
function rowOf(s: CaseState, w: Words, taf: Taf, now: Date, lang: string, zone: string) {
  const { c } = s;
  const proposal = proposalOf(s, w, taf);
  const status = statusOf(s);
  const quote = caseQuote(c);
  const since = sinceLineOf(c, w, lang, zone, now);
  return {
    id: c.id, ...(c.n !== undefined ? { handle: w.case_handle(c.n) } : {}), door: c.door, app: c.app, label: APPS.find((a) => a.id === c.app)?.label ?? c.app,
    // Where the thread came in, as a run's source line says it ("By email", "By WhatsApp"): `label` is the connected
    // app's ("Gmail"), never the door's channel, so the thread draws this line and never words a channel itself.
    source_line: sourceLineOf(s, w), ...(since ? { since_line: since } : {}),
    from: c.from, ...(writerName(c.name) ? { name: writerName(c.name) } : {}), ...(c.subject ? { subject: c.subject } : {}),
    status, ...(proposal ? { proposal: proposal.kind } : {}),
    // The card in an item's own shape (design/typed-items-mockup frame 2), so every app reads a case and an item with one
    // reader: its state with its words and tone, and the writer's latest words as a quote. A case keeps no typed facts.
    state: caseState(w, status), ...(quote ? { preview: { type: "text" as const, text: quote, by: "them" as const } } : {}),
    ...(c.closed ? { closed: c.closed } : {}), at: c.at, messages: c.messages.length,
    // Older messages the case no longer keeps, and replies that went that it couldn't be told of: the case says both,
    // so it never reads as the whole conversation when it isn't.
    // Each with its line in the person's language, for the app to show as it is.
    ...(c.cut ? { messages_cut: c.cut, messages_cut_line: w.case_messages_cut(c.cut) } : {}),
    ...(s.unrecorded.length ? { unrecorded: s.unrecorded.map((at) => ({ at })), unrecorded_line: w.case_unrecorded } : {}),
    ...(s.knockGone ? { knock_gone: true, knock_gone_line: w.case_knock_gone } : {}),
    // Its reply was given up on: the chat's Send again is the owner's step, and the line says where it is.
    ...(s.unsent ? { unsent: true, unsent_line: w.door_reply_not_sent(whoOf(c.name, c.from), taf.name) } : {}),
    // Paused on a call KIFF holds for the owner: where the answer goes, since the case offers nothing of its own.
    ...(s.holding ? { holding: true, holding_line: w.door_reply_holding(whoOf(c.name, c.from), taf.name) } : {}),
    // Signed marks the actions the phone or a computer's passkey signs, so an app that can't sign draws them elsewhere,
    // with the words the fingerprint prompt shows, as a held reply's card carries them: the app never words it itself.
    actions: actionsOf(s, now).map((id) => ({ id, label: labelOf(w, id),
      ...((SIGNED_ACTIONS as readonly string[]).includes(id) ? { signed: true, prompt: replyPrompt(w, c.name, c.from) } : {}) })),
  };
}

/**
 * The taf's cases as Activity's record rows (record-sections.ts): each says its state and where it came in, opens the
 * case, and for one waiting on the person names where its answer is. Its title is the case's subject as the case list
 * serves it, or where it came in when it has none.
 */
export async function caseRecords(ctx: DoorsContext, owner: Owner, taf: Taf): Promise<SectionEntry[]> {
  const w = wordsIn(ctx.lang ?? "en");
  const lang = (ctx.lang ?? "en") as Lang;
  return (await listed(ctx, owner, taf)).map(({ row }) => ({
    id: row.id, kind: "case" as const, title: row.handle ?? row.subject ?? row.source_line, ...(row.subject ? { subject: row.subject } : {}),
    line: row.state.label, source_line: row.source_line,
    ...whenOf(row.at, ctx.zone ?? "UTC", ctx.now, lang, w), at: row.at, open: { screen: "case" as const, taf: taf.id, case: row.id },
    ...(row.status === "waiting_on_you" ? { link: w.act_answer_in_chat(taf.name) } : {}),
  }));
}

/**
 * Messages from senders the door doesn't know, as Activity's record rows: one that waits, or was ignored, said in tafs
 * cloud's own words ("An unknown sender wrote", "By email · not paired · nothing was done"), never the sender's name,
 * address, subject or words; it opens the door's page, where its Do it, Pair and Ignore are. tafs cloud's own mail,
 * a door's count line, and a message acted on or paired (which went on as a run or a case) are left out.
 */
export async function knockRecords(ctx: DoorsContext, owner: Owner, taf: Taf): Promise<SectionEntry[]> {
  const w = wordsIn(ctx.lang ?? "en");
  const lang = (ctx.lang ?? "en") as Lang;
  const knocks = await knocksOf(ctx.doors.store, owner.tenant, taf.id);
  return knocks.filter((k) => !k.ours && !k.rest && (k.state === "open" || k.state === "ignored")).map((k) => ({
    id: k.id, kind: "knock" as const, title: w.act_knock_unknown, line: w.act_knock_line(doorSourceLine(k.app, w)),
    ...whenOf(k.at, ctx.zone ?? "UTC", ctx.now, lang, w), at: k.at, open: { screen: "door" as const, taf: taf.id, door: k.door },
  }));
}

/** A door's kind as a line names where a message came in ("By email", "By WhatsApp"). */
export function doorSourceLine(kind: string, w: Words): string {
  return w.from_door(kind === "email" ? w.door_name("email", "email") : DOOR_CHANNELS[kind]);
}

/** The taf's cases for Activity: waiting on the owner first, then the rest by their latest activity. */
export async function listCases(ctx: DoorsContext, owner: Owner, taf: Taf) {
  return { cases: (await listed(ctx, owner, taf)).map((x) => x.row) };
}

/**
 * The taf's cases for the running list beside its chat (handling.ts): each one's id, status and time, and its door's
 * channel in the person's language, as the case's source line names it ("email", "WhatsApp"), none for one it can't
 * name. Activity's rows are unchanged: the channel is the running list's alone.
 */
export async function openCasesOf(ctx: DoorsContext, owner: Owner, taf: Taf): Promise<Array<{ id: string; status: CaseStatus; at: string; channel?: string; handle?: string }>> {
  return (await listed(ctx, owner, taf)).map(({ row, channel }) => ({ id: row.id, status: row.status, at: row.at, ...(channel ? { channel } : {}), ...(row.handle ? { handle: row.handle } : {}) }));
}

async function listed(ctx: DoorsContext, owner: Owner, taf: Taf) {
  if (!(await casesOn(ctx))) return [];
  const w = wordsIn(ctx.lang ?? "en");
  const all = await casesOf(ctx, owner.tenant, taf.id);
  const d = await doorStateOf(ctx, owner.tenant, taf.id, all);
  const states = all.map((c) => stateOf(d, c));
  const rows = states.map((s) => ({ row: rowOf(s, w, taf, ctx.now, ctx.lang ?? "en", ctx.zone ?? "UTC"), channel: channelOf(s, w) }));
  const order: Record<CaseStatus, number> = { waiting_on_you: 0, working: 1, waiting_on_them: 2, handled: 3, closed: 4 };
  rows.sort((a, b) => order[a.row.status] - order[b.row.status] || b.row.at.localeCompare(a.row.at));
  return rows;
}

/** A case as the account export gives it: what a case keeps, flattened as its view is, and none of tafs cloud's own ids. */
export interface ExportedCase {
  id: string;
  door: string;
  app: string;
  from: string;
  name?: string;
  subject?: string;
  at: string;
  /** When the case opened, if it was kept since cases knew. */
  opened?: string;
  messages: Array<{
    dir: "in" | "out"; from: string; name?: string; to: string; subject?: string; text?: string; attachments: number;
    attachment_names?: string[]; proof?: "pass" | "fail" | "none"; ours?: true; by?: "taf" | "owner"; at: string;
  }>;
  /** Older messages the case no longer keeps. */
  messages_cut?: number;
  proposal?: { kind: ProposalKind; reason?: string; at: string };
  closed?: { at: string; how: "close" | "archive"; undo_until?: string };
}

/**
 * The taf's cases for the account export (handler.ts exportChats), for someone who manages the taf: each as kept, its
 * messages flattened as the case's view does (the writer's name as tafs shows it, a knock's text from the knock) and
 * the taf's reason through its guards. Never a message's own hashed id, the knocks' or runs' ids, a thread's reference or
 * a draft's hash. Behind the same switch as every case route: off, there are none to give.
 */
export async function exportedCases(ctx: DoorsContext, tenant: string, taf: string): Promise<ExportedCase[]> {
  if (!(await casesOn(ctx))) return [];
  const all = await casesOf(ctx, tenant, taf);
  if (!all.length) return [];
  const { knocks } = await doorStateOf(ctx, tenant, taf, []);
  return all.map((c) => ({
    id: c.id, door: c.door, app: c.app, from: c.from,
    ...(writerName(c.name) ? { name: writerName(c.name) } : {}),
    ...(c.subject ? { subject: c.subject } : {}),
    at: c.at, ...(c.opened ? { opened: c.opened } : {}),
    ...(c.cut ? { messages_cut: c.cut } : {}),
    messages: c.messages.map((m) => {
      const k = m.knock && !m.text ? knocks.find((x) => x.id === m.knock) : undefined;
      const text = m.text ?? (k?.text && !k.ours ? k.text : undefined);
      return {
        dir: m.dir, from: m.from, ...(writerName(m.name) ? { name: writerName(m.name) } : {}), to: m.to,
        ...(m.subject ? { subject: m.subject } : {}), ...(text ? { text } : {}), attachments: m.attachments,
        ...(m.attachment_names?.length ? { attachment_names: m.attachment_names } : {}), ...(m.proof ? { proof: m.proof } : {}),
        ...(m.ours ? { ours: true as const } : {}), ...(m.by ? { by: m.by } : {}), at: m.at,
      };
    }),
    ...(c.proposed ? { proposal: { kind: c.proposed.kind, ...(c.proposed.reason && reasonText(c.proposed.reason) ? { reason: reasonText(c.proposed.reason) } : {}), at: c.proposed.at } } : {}),
    ...(c.closed ? { closed: c.closed } : {}),
  }));
}

/** One case's thread: its messages as mail, the taf's proposal, and the actions allowed now. */
/** The messages one read of a case serves: the newest 20 (every list pages at 20). */
export const CASE_PAGE = 20;

/**
 * Which of a case's kept messages one read serves, oldest first: the newest CASE_PAGE, or with `older` (a cursor a read
 * served) the CASE_PAGE before it. A message's place counts from the first the case ever had (`cut` older ones gone),
 * so a message added since, or one dropped off the front, never shifts a page. `older` is served while kept messages
 * remain before the page.
 */
export function casePage(c: Pick<Case, "messages" | "cut">, older?: string): { from: number; to: number; older?: string } {
  const base = c.cut ?? 0;
  let end = base + c.messages.length;
  if (older !== undefined) {
    const n = /^[0-9]{1,9}$/.test(older) ? Number(older) : NaN;
    if (!Number.isSafeInteger(n)) throw new DoorError(400, "not a cursor of this case");
    end = Math.min(end, n);
  }
  const to = Math.max(0, end - base);
  const from = Math.max(0, to - CASE_PAGE);
  return { from, to, ...(from > 0 ? { older: String(base + from) } : {}) };
}

export async function doorCaseView(ctx: DoorsContext, owner: Owner, taf: Taf, id: string, older?: string) {
  const c = !(await casesOn(ctx)) ? undefined : (await ctx.doors.store.get(doorKeys.case(owner.tenant, taf.id, id))) as Case | undefined;
  if (!c) throw new DoorError(404, "no such case");
  const w = wordsIn(ctx.lang ?? "en");
  const d = await doorStateOf(ctx, owner.tenant, taf.id, [c]);
  const s = stateOf(d, c);
  const knocks = d.knocks;
  // A knock already keeps its text: its message reads it from there.
  // Each message names its writer as tafs keeps a name (writerName), as every line does.
  const page = casePage(c, older);
  const messages = c.messages.slice(page.from, page.to).map(({ name, ...m }) => {
    const k = m.knock && !m.text ? knocks.find((x) => x.id === m.knock) : undefined;
    const by = byLineOf(w, taf, m);
    const shown = { ...m, ...(writerName(name) ? { name: writerName(name) } : {}), ...(by ? { by_line: by } : {}) };
    return k?.text && !k.ours ? { ...shown, text: k.text } : shown;
  });
  const proposal = proposalOf(s, w, taf);
  return { ...rowOf(s, w, taf, ctx.now, ctx.lang ?? "en", ctx.zone ?? "UTC"), messages, ...(page.older ? { older: page.older } : {}), ...(proposal ? { proposal } : {}) };
}

/**
 * The owner acts on a case. Only an action the case offers now is taken (409 otherwise), so a stale screen never sends.
 * Send and Reply myself are bound to the text the owner read or wrote (`text_sha256`), as a held reply's Send is; Archive
 * answers with the time Undo is offered until.
 */
export async function actOnCase(ctx: DoorsContext, owner: Owner, taf: Taf, id: string, body: Record<string, unknown>) {
  const key = doorKeys.case(owner.tenant, taf.id, id);
  const c = !(await casesOn(ctx)) ? undefined : (await ctx.doors.store.get(key)) as Case | undefined;
  if (!c) throw new DoorError(404, "no such case");
  const action = body.action;
  if (typeof action !== "string" || !(CASE_ACTIONS as readonly string[]).includes(action)) throw new DoorError(400, `action is one of ${CASE_ACTIONS.join(", ")}`);
  if (action === "edit") throw new DoorError(400, "edit is the app's: send the edited text with send");
  if (action === "connect_app") throw new DoorError(400, "connect_app opens Coach's add-app flow in the app");
  const s = stateOf(await doorStateOf(ctx, owner.tenant, taf.id, [c]), c);
  if (!actionsOf(s, ctx.now).includes(action as CaseActionID)) throw new DoorError(409, "this case doesn't offer that now: read it again", "action_not_offered");
  const close = (how: "close" | "archive") => writeCase(ctx, owner.tenant, taf.id, id, (x) => (x ? {
    ...x, closed: { at: ctx.now.toISOString(), how, ...(how === "archive" ? { undo_until: addDays(ctx.now, CASE_UNDO_DAYS).toISOString() } : {}) },
  } : undefined));
  let out: Record<string, unknown> = {};
  switch (action) {
    case "send":
    case "reply_myself": {
      // A draft sent as drawn, or as the owner edited it, or the owner's own words in its place: always bound to the
      // hash of the text sent. Reply myself always carries the owner's text; Send carries it only when edited.
      if (action === "reply_myself" && typeof body.text !== "string") throw new DoorError(400, "reply_myself sends your own text, with its text_sha256");
      out = await answerHeldReply(ctx, owner, taf, s.held!.reply.run, { action: "send", text_sha256: body.text_sha256, ...(typeof body.text === "string" ? { text: body.text } : {}) });
      break;
    }
    case "close":
      if (s.held) out = await answerHeldReply(ctx, owner, taf, s.held.reply.run, { action: "discard" });
      else if (s.knock) out = await answerKnock(ctx, owner, taf, s.knock.id, { action: "ignore" });
      await close("close");
      break;
    case "archive": {
      const closed = await close("archive");
      out = { undo_until: closed?.closed?.undo_until };
      break;
    }
    case "keep":
      // The owner keeps it: the taf's proposal to archive is over, and the case stands handled.
      await writeCase(ctx, owner.tenant, taf.id, id, (x) => {
        if (!x) return undefined;
        delete x.proposed;
        return x;
      });
      break;
    case "undo":
      await writeCase(ctx, owner.tenant, taf.id, id, (x) => {
        if (!x) return undefined;
        delete x.closed;
        return x;
      });
      break;
    case "pair":
    case "do_it":
      out = await answerKnock(ctx, owner, taf, s.knock!.id, { action: action === "pair" ? "pair" : "do", ...(typeof body.say === "string" ? { say: body.say } : {}) });
      break;
  }
  await tellChange(owner.tenant, "taf", taf.id, { push: ctx.push, apns: ctx.apns, pushAudience: ctx.pushAudience });
  return { case: id, action, ...out };
}
