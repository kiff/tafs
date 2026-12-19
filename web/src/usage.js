// Plan & usage (docs/web.md, "Plan & usage"; the Mac's docs/usage.md, `Usage` and `KIFFUsage`): the balance now and the
// period's credits in tafs cloud's words, and who bills the plan in KIFF's. Read-only: the web buys, raises, asks and
// declines nothing; buying is the phone's (`billing.buy_on_phone`).

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
/** Words that show, else none. */
const text = (v) => (isStr(v) && v.trim() ? v : undefined);

/** The two periods the credits panel shows, this one first. */
export const PERIODS = Object.freeze(["current", "previous"]);

/** tafs cloud's credits for a period. */
export const creditsPath = (period) => (period === "previous" ? "/v1/usage/credits?period=previous" : "/v1/usage/credits");

/**
 * Whether `buy` offers one thing, as the phones read it: `true`, or a value that isn't `false` or null (an object).
 */
const offered = (buy, key) => key in buy && buy[key] !== null && buy[key] !== false;

/**
 * The balance now (`GET /v1/usage/balance`), as the Mac's `Usage.Balance`: its state and words are needed; the meter is
 * how much is used, kept within 0 to 100, and no number is no bar. Undefined when it doesn't read.
 */
export function readBalance(a) {
  const b = isObj(a) && isObj(a.balance) ? a.balance : undefined;
  if (!b || !isStr(b.state) || !isStr(b.words)) return undefined;
  const buy = isObj(b.buy) ? b.buy : undefined;
  return {
    state: b.state,
    words: b.words,
    meter: Number.isInteger(b.meter_pct) ? Math.min(Math.max(b.meter_pct, 0), 100) : undefined,
    detail: text(b.detail),
    warning: text(b.warning),
    offersPacks: buy ? offered(buy, "packs") : false,
    offersSolo: buy ? offered(buy, "solo") : false,
    // Whether the period's credits are worth a panel: false only for an account with no plan and no run in either period.
    creditsPanel: b.credits_panel !== false,
  };
}

/** The balance's tone: red while the tafs wait, amber with a warning. */
export const balanceTone = (b) => (b.state === "waiting" ? "bad" : b.state === "warning" || b.warning ? "amber" : "good");

/**
 * Where to buy, as every desktop decides it from the balance's `buy` (`Usage.whereToBuy`): the phone's line, for someone
 * who manages billing, only when packs or Solo are offered. Nothing is bought on the web.
 */
export const buysOnPhone = (b, managesBilling) => Boolean(managesBilling && (b.offersPacks || b.offersSolo));

/**
 * The period's credits (`GET /v1/usage/credits`), as the Mac's `Usage.Credits`: its words and list of tafs are needed;
 * a row that doesn't read is left out, never the period; why each run wasn't counted, line by line.
 */
export function readCredits(a) {
  if (!isObj(a) || !isStr(a.words) || !Array.isArray(a.tafs)) return undefined;
  const rows = a.tafs.flatMap((r) => (isObj(r) && text(r.words) ? [{ taf: isStr(r.taf) ? r.taf : undefined, words: r.words, pace: text(r.pace) }] : []));
  const nc = isObj(a.not_counted) ? a.not_counted : undefined;
  return {
    words: a.words,
    rows,
    coach: isObj(a.coach) ? text(a.coach.words) : undefined,
    notCounted: nc ? text(nc.words) : undefined,
    notCountedLines: nc && Array.isArray(nc.lines) ? nc.lines.flatMap((l) => (isObj(l) && text(l.words) ? [l.words] : [])) : [],
    note: text(a.note),
  };
}

const BILLED = Object.freeze({ apple: "billing.by_apple", google: "billing.by_google_play", stripe: "billing.by_kiff", contract: "billing.by_agreement" });

/** Apple's page for the Apple account's subscriptions: where Solo bought in the App Store is managed or cancelled. */
export const APPLE_SUBSCRIPTIONS = "https://apps.apple.com/account/subscriptions";

/**
 * Who bills the plan (KIFF's `GET /v1/me/usage` `billing`), as the iPad's `billingPanel`: the line's key, whether Apple
 * bills it (Manage), and after a move from Solo to Company the date Solo still renews with Apple. A billing with no
 * source, or with a date that doesn't read, is none; with no billing, or a source the web doesn't know, there's no line.
 */
export function readBilling(a) {
  const b = isObj(a) && isObj(a.billing) ? a.billing : undefined;
  if (!b || !isStr(b.source)) return undefined;
  const until = b.apple_solo_until;
  if (until !== undefined && until !== null && (!isStr(until) || Number.isNaN(Date.parse(until)))) return undefined;
  const line = BILLED[b.source];
  if (!line) return undefined;
  return { line, apple: b.source === "apple", soloRenews: b.source === "stripe" && isStr(until) ? until : undefined };
}

/** Whether this person manages billing: KIFF's `billing.manage`, or a session KIFF listed no capabilities for. */
export const managesBilling = (capabilities) => (Array.isArray(capabilities) ? capabilities.includes("billing.manage") : true);
