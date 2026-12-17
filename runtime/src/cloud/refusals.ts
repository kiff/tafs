/**
 * A refusal that needs the person (docs/api.md, "Needs you: a refusal"): a call KIFF refused because its class is closed on
 * the taf's Card (`mandate_category_closed`, a browser's fill and click), drawn as a card with its action, never as the
 * taf's own `notice` text. The first of the refusals the design names; the others come with their words.
 *
 * Read each time from what's kept, and stored nowhere: the taf's newest run that used fill and click, and only when every
 * one of its fill-and-click calls was refused that way. A later run whose fill and click went through clears it. The site
 * is one the taf's own browser connection is signed for, matched to the refused call's address, never the address as the
 * model wrote it; a call no signed site covers gets no card. Every word is tafs cloud's, in the person's language.
 */
import type { Run, SessionEvent } from "./agents.js";
import type { AccountConnection } from "./connections.js";
import { tafPageSites } from "./connections.js";
import { onSites } from "./page-sites.js";
import { hasOwnWords, type Lang, wordsIn } from "./words/index.js";

/** KIFF's code for a call its Card covers but holds closed until the owner opens its class (kiff/cloud gateway result.go). */
export const CLOSED_CODE = "mandate_category_closed";

/** The fill-and-click tool as planque names it, alone or with a connection's suffix (approval.ts, the same pattern). */
const FILL_AND_CLICK = /^browse_act(_[a-z0-9]+)?$/;

/** KIFF's refusal keeps its code in its words ("Refused by KIFF (blocked: mandate_category_closed). …"). */
const CLOSED_SAID = /\bmandate_category_closed\b/;

/** One refusal card, as every app draws it beside the rest of Needs you. */
export interface RefusalView {
  /** The card's own key, the same in every app and on every read while it shows: `refusal:{run}:{tool}`. */
  id: string;
  kind: "refusal";
  code: typeof CLOSED_CODE;
  /** What the card's button does: `open_card` opens Coach with `ask.message` written in, for the owner to send. */
  action: "open_card";
  taf: { id: string; name: string };
  run: string;
  /** The refused tool, as KIFF names it. */
  tool: string;
  /** The signed site the refused call was on. */
  site: string;
  /** When KIFF refused it. */
  since: string;
  ask: { taf: string; message: string };
  words: { title: string; body: string; add: string };
}

/** Whether a run's own count shows fill and click, every call of it refused. */
function allRefused(r: Run): string | undefined {
  for (const [tool, t] of Object.entries(r.tally ?? {})) {
    if (!FILL_AND_CLICK.test(tool)) continue;
    if ((t.sent ?? 0) > 0 || (t.held ?? 0) > 0) return undefined;
    if ((t.refused ?? 0) > 0) return tool;
  }
  return undefined;
}

/** Whether a run used fill and click at all, by its own count. */
function usedFillAndClick(r: Run): boolean {
  return Object.entries(r.tally ?? {}).some(([tool, t]) => FILL_AND_CLICK.test(tool) && ((t.sent ?? 0) + (t.held ?? 0) + (t.refused ?? 0) + (t.failed ?? 0) + (t.unknown ?? 0)) > 0);
}

/**
 * The run a refusal card may come from: the taf's newest run that used fill and click (runs are newest first), when every
 * fill-and-click call of it was refused. Undefined otherwise, so one session is read at most, and only then.
 */
export function refusalRun(runs: readonly Run[] | undefined): { run: Run; tool: string } | undefined {
  const r = (runs ?? []).find(usedFillAndClick);
  const tool = r && allRefused(r);
  return r && tool && r.session ? { run: r, tool } : undefined;
}

/** The address a kept call was for: its `url`, read from the kept input even when the input was cut short. */
function calledURL(input: unknown): string | undefined {
  if (input && typeof input === "object" && typeof (input as { url?: unknown }).url === "string") return (input as { url: string }).url;
  const raw = typeof input === "string" ? input : undefined;
  return raw ? /"url"\s*:\s*"(https:\/\/[^"\\]{1,400})"/.exec(raw)?.[1] : undefined;
}

/** The signed site covering `url`, or undefined: https only, and only a site the taf's connection is signed for. */
export function signedSiteOf(url: string | undefined, sites: readonly string[]): string | undefined {
  if (!url) return undefined;
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return undefined;
    host = u.hostname.toLowerCase().replace(/\.$/, "");
  } catch { return undefined; }
  if (!onSites(host, sites)) return undefined;
  // The most specific signed site that covers it, as planque holds the connection to it.
  return [...sites].filter((s) => onSites(host, [s])).sort((a, b) => b.length - a.length)[0];
}

/** A sentence's end, in the languages that don't end one with a full stop. */
const STOP: Partial<Record<Lang, string>> = { ja: "。", "zh-Hant": "。", th: " ", hi: "। ", bn: "। ", ne: "। ", hy: "։ ", km: "។ ", ur: "۔ " };

/**
 * The message the card's button writes in Coach for the owner to send: the taf, the card's own title and its button's
 * words, so it reads in the person's language with no line of its own. Coach drafts the Card change from it; nothing
 * changes until the owner approves that Card.
 */
export function askOf(taf: string, title: string, add: string, lang: Lang): string {
  return `${taf}: ${title}${STOP[lang] ?? ". "}${add}${(STOP[lang] ?? ".").trim()}`;
}

/**
 * The card for a taf's refused fill and click, from its run's kept record lines, or undefined: the newest closed refusal
 * of `tool` in `run`, with no later call of it that went past the Card, on a site the taf is signed for.
 */
export function refusalOf(taf: { id: string; name: string; kiffAgent: string }, run: Run, tool: string, events: readonly SessionEvent[],
  conns: AccountConnection[], lang: Lang = "en"): RefusalView | undefined {
  let found: { at: string; url?: string } | undefined;
  for (const e of events) {
    if (e.kind !== "called" || e.run !== run.id) continue;
    const b = (e.body ?? {}) as { tool?: unknown; input?: unknown; outcome?: unknown; reason?: unknown };
    if (b.tool !== tool || typeof b.outcome !== "string") continue;
    if (b.outcome === "refused by KIFF, not sent" && typeof b.reason === "string" && CLOSED_SAID.test(b.reason)) found = { at: e.time, url: calledURL(b.input) };
    else if (b.outcome === "done" || b.outcome.startsWith("held by KIFF") || b.outcome.startsWith("sent")) found = undefined;
  }
  if (!found) return undefined;
  const site = signedSiteOf(found.url, tafPageSites(conns, taf.kiffAgent));
  if (!site) return undefined;
  const w = wordsIn(lang);
  const title = w.refusal_closed_title(site);
  // The sentences end as the language they're written in does: a partial language without its own two lines is sent
  // English's, which end with a full stop.
  const said: Lang = hasOwnWords(lang, "refusal_closed_title") && hasOwnWords(lang, "refusal_closed_add") ? lang : "en";
  return {
    id: `refusal:${run.id}:${tool}`, kind: "refusal", code: CLOSED_CODE, action: "open_card", taf: { id: taf.id, name: taf.name }, run: run.id, tool, site, since: found.at,
    ask: { taf: taf.id, message: askOf(taf.name, title, w.refusal_closed_add, said) },
    words: { title, body: w.refusal_closed_body, add: w.refusal_closed_add },
  };
}
