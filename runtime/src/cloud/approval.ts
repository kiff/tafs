import { hasItemCards, ITEM_ACTIONS, ITEM_CARD_BODIES, ITEM_CARDS, itemCardsCheck, onlyItemCards } from "./items-mcp.js";
import { KIFF_GUARD } from "./card-grammar.js";
import { coveredDoorTool } from "./doors/send.js";
import { errorKind } from "./logsafe.js";
import { type AgreedRule, toolUnjustified, figuresUnspoken, type UnspokenFigure, readAsksUnquoted, cardsFromRules, figureLineOffOf, covers, grantSuffix, guardCountWritten, isCheckoutPay, isGuard, isKiffsGuard, isKiffsOwn, addressWords, isKiffsData, kiffsOwnCount, KIFF_COUNT_A_DAY, moneyCardsOff, type PayOff, payRulesOff, type MoneyCard, type MoneyUnbuilt, askUnheld, gateClosedOff, gatesUnsaid, ruleOf, rulesOf, moneyUnopened, readsCountDropped, rulesMismatch, rulesUnnamedFigures, rulesUnsaid, ruleTitle, type RulesAgreement, unpinnedConnection, unreadGrantFields, gatesOf } from "./rules.js";
import { type Brief, briefOf, type BriefGrant, builtDraftRequest, cardsFor, moneyWriteCards, withBuilt } from "./cards.js";
import { readProfile } from "./buying.js";
import type { CardAddress } from "./rules.js";
import { noteSendingOutside, sendingProfileOf } from "./sends-outside.js";
/**
 * An approval card's outcome is tafs cloud's to decide (kiff/tafs#413). The
 * phone says the person tapped Approve; tafs cloud reads planque's grant and
 * KIFF's draft, as that phone, and says what needs signing, if anything:
 *
 * - `answered`: nothing to sign, and Coach heard it from tafs cloud: `already
 *   approved: <why>` when the connection and its Card were approved earlier,
 *   with their own signature; `failed: <why>` otherwise. The card shows the note.
 * - `read_again`: the card is out of date (its terms or its draft changed since
 *   it was shown) or KIFF's words for the connection aren't on the phone yet.
 *   Nothing is told to Coach: the owner reads it again and approves.
 * - `sign`: one message for the device's key, under biometrics, and the call it
 *   goes into, exactly as the phone must make it: planque's approve body, or
 *   KIFF's draft and version. The phone signs only that, makes that call, and
 *   reports what came of it, signed as a setup call (KIFF-Device-Signature).
 *
 * The report answers Coach `approved` only once KIFF says this phone signed
 * it, and planque or KIFF says the connection or the Card went through: tafs
 * cloud never vouches for an answer, and the apps never build one. Every word
 * the apps show for an outcome comes from here.
 */
import { createHash } from "node:crypto";
import type { CoachStore } from "./coach.js";
import { sha256 } from "./jcs.js";
import { readsOnly, takesKey } from "./sheet.js";
import { actionsInForce, ask as askKIFF, cardsListed, draftInfo, dropped, type Fetch, gatewayConnections, issued, KIFF_API, KIFFError, previewDraft, signedDraft } from "./kiff.js";
import { vendorName } from "./steps.js";
import { type Lang, LANGUAGES, wordsIn } from "./words/index.js";
import { money } from "./allow.js";

/** A grant as planque sends it, in what the decision reads. */
export interface ApprovalGrant {
  id: string;
  status: string;
  digest: string;
  /**
   * What `digest` covers, as planque says: absent for the request alone; 2 for `{lang, request, text}`, the
   * words the phone shows (`text`) in their language (`lang`) with the request (grantDigest).
   */
  digest_v?: number;
  /** The language of `text`: the one the app asked in when planque has the grant's words in it, else `en`. */
  lang?: string;
  /** planque's words for the grant, in `lang`: what the phone shows, and with digest_v 2 what it signs. */
  text?: string;
  vendor?: string;
  /** The name of the taf it was made for, as planque keeps it: named before the taf exists, during its setup. */
  agent_name?: string;
  reason?: string;
  /** The app's sign-in was set up on the owner's pick, not by an operator (kiff/planque#87). */
  on_demand?: boolean;
  /**
   * planque's reading of each requested tool's structure, by its name in KIFF: `list` (a list or search), `one` (a read of one
   * item by its id) or `write`; a tool it can't tell isn't in it. Worked out as the grant is listed, beside the signed
   * request and never in it, so no ask can set it (kiff/planque#959).
   */
  tool_kinds?: Record<string, string>;
  /** planque's name for the connection, the same in every app: its app and, when known, its account ("Gmail · Demo Shop"). */
  title?: string;
  /** How the connection is made, as planque says: `browser` for a website connection. */
  provider?: string;
  request: {
    /**
     * A browser connection's sites, and whether it sends the AI pictures of websites (consent version 3): `look` in
     * planque's hosted browser, `shots` in the owner's Chrome (set by planque, never by an ask).
     */
    browser?: { sites?: string[]; look?: boolean; shots?: boolean };
    agent?: string; server?: string; profile?: unknown; tools?: Array<{ tool?: string; name?: string; title?: string; read_only?: boolean; setup_reads?: boolean; fixed_arguments?: Record<string, unknown> | null }>;
    /**
     * A managed connector's request (kiff/planque `ConnectorRequest`): `usual_access` when planque couldn't narrow the app's
     * sign-in to what the taf uses (its ceiling has no narrower scope, such as Google Sheets with no read-only one), so the
     * sign-in asks for more access than the job needs.
     */
    connector?: { usual_access?: boolean } & Record<string, unknown>;
  } & Record<string, unknown>;
  /** The tools it had before the addition that waits now: a connected grant whose new tools wait for their approval. */
  connected?: unknown[];
  /**
   * Setup's reads asked again on a connected grant, while they wait for the owner (planque's re-ask,
   * setup_reads_ask.go): KIFF's names of the reads, and the digest the owner's approve names.
   */
  setup_reads_ask?: { tools?: string[]; digest?: string };
  /** planque holds a confirmed sign-in for it (a reused one, or one made earlier): approving its tools needs no sign-in. */
  signed_in?: boolean;
  /** Its tools are declared in KIFF while they wait for approval, so a Card can be drafted and confirmed over them. */
  declared?: boolean;
}

/**
 * The Card's draft, read and checked for signing (the cards step's checks, and `key_and_cards`'): KIFF has it,
 * it's still a draft at the version the card showed, an app set up on demand lets none of its writes run outright,
 * and every tool the connection gives the taf is on a Card. Otherwise what answers instead.
 */
/**
 * The refusals of a draft's Cards that a new draft mends: Coach hears them before the owner is shown the card, when tafs
 * cloud checks the draft as the phone reads the chat (handler.ts, precheck), so the owner approves one Card, not a
 * refused one and then its redraft (Eval 43690861487's Refunds). The rest (no draft, a removed taf, another app first,
 * a read that didn't come back) wait for the owner's tap, as before.
 */
export const REDRAFT_CODES: ReadonlySet<string> = new Set(["card_id_taken", "money_lookup", "ask_refused", "ask_refused_rules", "rules_unpinned", "no_card", "vendor_name", "stray", "uncovered", "uncovered_elsewhere", "lifetime_cap", "lifetime_sum", "day_total_twice", "count_on_amount",
  "rules_on_exceed", "tool_unjustified", "rules_figure_unspoken", "rules_read_asks", "rules_ask_unheld", "rules_money_unopened", "rules_guard_count", "rules_missing", "rules_figures", "rules_unagreed_figure", "rules_line_figure", "rules_unagreed", "rules_required", "rules_unsaid", "money_cards", "money_rules",
  "pay_purchase", "pay_ways", "pay_total", "pay_rules_unheld", "pay_line_kept", "door_tool", "browse_act_opens", "opens_unneeded", "list_without_one", "gate_closed", "item_cards", "rules_gates_unsaid"]);
/** The refusals Coach mends by having the owner agree to the rules first, then drafting again. */
/**
 * Said with every refusal for rules not agreed: nothing waits for the owner until Coach shows the rules, so Coach shows
 * them in the same turn. 16 Nov: after this refusal, Coach ended its turn on "waiting for you to approve" with nothing
 * on screen to tap, and showed the rules card only when nudged.
 */
export const SHOW_NOW = "Nothing is waiting for the owner now: this approval is over, and there is no card for them to tap until you show one. Show the rules' confirm in this turn, before you end it, and never end a turn saying you're waiting for their approval with no card on screen.";

/** What Coach does next after ask_refused_rules: the owner answers first, and no approval is drawn before they do. */
export const OWNER_DECIDES = "Ask the owner in this turn, in their words, and end the turn on that question: draw no new approval before they answer.";

const AGREE_FIRST_CODES: ReadonlySet<string> = new Set(["rules_unagreed", "rules_required", "rules_unsaid"]);

/**
 * What a refusal Coach redrafts on adds, so the redraft mends only what was named: the redraft under Eval 43690861487's
 * refusal merged two agreed read limits into one and put a count back on a refund.
 */
/**
 * The one count a Card of reads carries: KIFF refuses a Card with no total, so the reads' Card has this, the same in
 * draft-the-card and here, never Coach's choice and never shown as the owner's limit. A held Card with no total of the
 * owner's carries it too (rules.ts, kiffsOwnCount).
 */
export const READS_A_DAY = KIFF_COUNT_A_DAY;

export const KEEP_THE_REST = "Change only what this names; every other line stays exactly as agreed.";

type CardsChecked = Decision | { waitsFor: string } | { draft: NonNullable<Awaited<ReturnType<typeof draftInfo>>> & { version: string } };

/**
 * What every refusal a new draft mends says to Coach, so it never reads as an approval still waiting (Eval 43705726781's
 * Refunds: told "failed: …" on the read, Coach said the open approval was the one to finish, and waited four turns).
 */
export const REFUSAL_CLOSED = "Refused by tafs cloud's check, not by the owner: this approval is closed and nothing waits for them.";
export const DRAW_AGAIN = "Draft it again now and show a new approval.";
/**
 * What Coach hears with an approval the owner's device reported failed while its Card draft still waits: the step
 * didn't finish there (a fingerprint closed, timed out, a key that didn't sign), which is never a refusal. Only Decline
 * refuses. On an Android phone, Coach told the owner "you refused the rules" for a fingerprint step they hadn't finished.
 */
export const NOT_FINISHED = "Not refused: the owner's approval didn't finish on their device, so nothing was approved and nothing was refused, and the Card draft still waits. Say it's waiting for their approval, never that they refused or declined, and show the approval again as a new card with the same draft.";
/** NOT_FINISHED after the reason the device gave, as its own sentence. */
function notFinished(why: string): string {
  return `${/\p{Sentence_Terminal}$/u.test(why.trim()) ? "" : "."} ${NOT_FINISHED}`;
}
export const AGREE_FIRST = "Show the rules for the owner to agree first, then draft it again and show a new approval.";

/**
 * Whether an approval's answer is Coach's own re-ask for the rules (rules_required, rules_unagreed, rules_unsaid): the
 * approval was checked before the owner agreed to the rules, and nothing was approved or refused by them. It's a step of
 * the setup, never a failure: the owner reads "Rules first" (approval_rules_first), never "it didn't go through" (28 Nov,
 * the owner on a Qonto read: "it just reads as if something didn't work out"). Their one approval comes after they agree.
 */
export function rulesFirstAnswer(answer: string): boolean {
  return answer.startsWith("failed: ") && answer.includes(AGREE_FIRST);
}
/**
 * What a held per-action limit's Card carries instead, said with a refusal that took its total away (count_on_amount on
 * that Card, day_total_twice): KIFF refuses a Card with no total, so its one total is KIFF's own count (kiffsOwnCount),
 * and the day's total goes once, on the refused Card. E2E 45557276812: told only to drop the count, then that the Card has
 * no day's total, Coach drafted the held Card with none, KIFF refused it, and Coach told the owner KIFF couldn't hold
 * "ask past €5 a refund, refuse past €50 a day", which the owner then changed to refuse past €5.
 */
export const KIFFS_OWN_TOTAL = `A held per-action limit's Card keeps no total: KIFF adds its own count to it, never the owner's, so draft none there. The day's total goes once, on the refused Card. Those two Cards hold the owner's rules as agreed: never tell them KIFF can't, and never ask them to change a rule for it.`;
/** A count_on_amount refusal's: the count was never the owner's, so Coach drops it without asking them again. */
export const COUNT_NEVER_A_RULE = "A count of calls on a tool with an amount limit is never one of the owner's rules: drop it without asking them.";

/**
 * cardsChecked, with what each refusal a new draft mends adds, wherever Coach hears it: the approval is closed, what it
 * would also have carried wasn't approved either (its tools or its key, on a grant not yet connected), and KEEP_THE_REST.
 * `failed: …` stays first, as the apps and the e2e read it.
 */
async function cardsReady(ask: ApprovalAsk, draftID: string, grant: ApprovalGrant, vendor: string, ctx: DecideContext, others: ApprovalGrant[] = [], combined = false, cards?: readonly unknown[], shapes = true): Promise<CardsChecked> {
  const checked = await cardsChecked(ask, draftID, grant, vendor, ctx, others, combined, cards, shapes);
  if ("outcome" in checked && checked.outcome === "answered" && checked.code && REDRAFT_CODES.has(checked.code)) {
    return { ...checked, answer: closedRefusal(checked.answer, checked.code, grant) };
  }
  return checked;
}

/**
 * A refusal a new draft mends, as Coach hears it: what it said, then that the approval is closed, what it would also have
 * carried (its tools or its key, on a grant not yet connected), and what Coach does next. `failed: …` stays first, as the
 * apps and the e2e read it.
 */
const KEY_CARRIED = " Its key wasn't approved either: the new approval carries it with the Card.";
const TOOLS_CARRIED = " Its tools weren't approved either: the new approval carries them with the Card.";

function closedRefusal(answer: string, code: string, grant: ApprovalGrant): string {
  const carried = grant.status === "connected" ? "" : takesKey(grant) ? KEY_CARRIED : TOOLS_CARRIED;
  // The owner's agreed limits that refuse KIFF's ask are theirs to decide: Coach asks them, and draws nothing new until then.
  return `${answer.replace(/\s+$/, "")}${closedTail(code, carried)}`;
}

function unagreedAnswer(notice: string): string {
  return `failed: the rules notice "${notice}" isn't agreed yet, so the owner is looking at rules they haven't agreed to. Show its confirm with agrees "${notice}", and draft once the owner tapped agree.`;
}

/**
 * The refusal an approval over a Card draft gets while its chat's newest rules notice isn't agreed, word for word what
 * Approve answers at the tap (rules_unagreed): the chat's read gives it before the card is drawn, from the chat it already
 * has, with no read of the draft (handler.ts, rulesFirst). 22 Nov, the emulator: the draft's read didn't finish in time, the
 * card was drawn with Approve, and the tap was refused with a line that gave no reason.
 */
export function unagreedRefusal(notice: string, grant: ApprovalGrant, lang: Lang): { answer: string; note: string; code: "rules_unagreed" } {
  return { answer: closedRefusal(unagreedAnswer(notice), "rules_unagreed", grant), note: approvalWords(lang).rulesUnagreed, code: "rules_unagreed" };
}

/**
 * `shapes` false reads a draft for what it covers alone (it exists, its version, a Card over each tool, nothing stray, no door
 * tool, the item Cards, the other apps): on built_cards, Coach's draft is only which tools the taf gets, and every check of a
 * Card's shape (money, lookups, a browser's fill and click, the agreed rules) reads the set tafs cloud built in its place.
 */
async function cardsChecked(ask: ApprovalAsk, draftID: string, grant: ApprovalGrant, vendor: string, ctx: DecideContext, others: ApprovalGrant[] = [], combined = false, cards?: readonly unknown[], shapes = true): Promise<CardsChecked> {
  const W = titledWords(ctx.lang, [grant, ...others]);
  // The conversation's rules are read once, for the money Cards and for the rules' own checks.
  if (ctx.rulesAgreement) {
    const read = ctx.rulesAgreement;
    let once: Promise<RulesAgreement> | undefined;
    ctx = { ...ctx, rulesAgreement: () => (once ??= read()) };
  }
  const read = await draftInfo(ctx.token, draftID, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now);
  // With `cards`, every check below reads those Cards in place of the draft's: the set tafs cloud built, which is what the
  // phone signs on built_cards, meets the same checks Coach's draft met (3.2 step 4).
  const draft = read && cards ? { ...read, cards: [...cards] } : read;
  if (!draft) return { outcome: "answered", answer: `failed: KIFF has no Card draft ${draftID} on this account`, note: `KIFF has no Card draft for this. Ask Coach for a new one.`, code: "no_draft" };
  // Its Card confirmed already: a real approval, signed earlier (another phone, or a tap before this one).
  if (issued(draft.status)) return { outcome: "answered", answer: `already approved: ${vendor} is connected and its Card is confirmed`, note: W.alreadyApproved, code: "already_approved" };
  if (draft.status !== "draft") return { outcome: "answered", answer: `failed: the Card draft is ${draft.status}`, note: `The Card draft is ${draft.status}. Ask Coach for a new one.`, code: "draft_status" };
  if (!draft.version || draft.version !== ask.shown_draft) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  // Every check below reads the Cards as KIFF shows them, so a draft is never signed without them (fail closed). A read
  // that didn't bring them is read again; a draft with no Card at all (KIFF's null, or an empty list) is answered, so
  // Coach drafts one rather than the card asking the same draft again (#1067).
  if (!draft.cards) return { outcome: "read_again", note: W.cardsUnread, code: "cards_unread" };
  if (!draft.cards.length) return { outcome: "answered", answer: `failed: the Card draft ${draftID} has no Card, so nothing in it covers the taf's tools and it isn't signed. Draft it again with a Card over each tool the taf's connections give it.`, note: W.noCard, code: "no_card" };
  // A Card id KIFF already lists that isn't this agent's own revision (held by it alone, in force) is refused at confirm: KIFF
  // keeps a revoked Card's id for good, and never lets another agent take one (cut 1's bench, task 11: a taf set up again
  // after an archive asked for its earlier taf's id). Its id then carries the agent, named here, before anything is signed.
  // An id this agent holds alone and in force stays as it is: that's a revision, and keeps its usage (a buying Card can't
  // be renamed at all).
  {
    let listed: Awaited<ReturnType<typeof cardsListed>>;
    try {
      listed = await cardsListed(ctx.token, ctx.fetch, ctx.kiffBase ?? KIFF_API);
    } catch {
      return { outcome: "read_again", note: W.cardsUnread, code: "cards_listed_unread" };
    }
    const taken = draft.cards.flatMap((c) => {
      const id = (c as { id?: unknown })?.id;
      if (typeof id !== "string" || !id) return [];
      const had = listed.find((m) => m.id === id);
      return had && !(had.active && had.holders.length === 1 && had.holders[0] === draft.agent) ? [id] : [];
    });
    if (taken.length) {
      const named = taken.map((id) => `"${id}" as "${draft.agent}-${id}"`).join(", ");
      return { outcome: "answered", answer: `failed: the draft names ${taken.length === 1 ? "a Card" : "Cards"} by an id KIFF already holds for another agent or a revoked Card, so KIFF would refuse it at confirm. Draft it again with ${named}, and change nothing else.`, note: W.cardId, code: "card_id_taken" };
    }
  }
  // A door's own send (doors/send.ts): its Cards are only send_connect's, given on the taf's doors in tafs, so what the
  // owner read there holds. A Card here over a door tool, even one in force, isn't signed, whatever else it covers.
  const door = coveredDoorTool(draft.cards);
  if (door) return { outcome: "answered", answer: `failed: a Card in the draft covers "${door}", a door's own send. Its Cards are only the ones the owner gives on the taf's doors in tafs, never a draft's, so it isn't signed. Draft it again without "${door}".`, note: W.stray(door), code: "door_tool" };
  // A browser's fill and click is irreversible to KIFF until its class is reviewed, so it runs only where its grant opens
  // that class, and KIFF still asks for each call: the Card says so (every call asks), so what the owner signs is what runs.
  const act = shapes ? browseOpensOff(draft.cards) : undefined;
  if (act) return withTheRest({ outcome: "answered" as const, answer: `failed: ${BROWSE_OPENS_OFF[act.kind](act.tool)} Draft it again that way, and change nothing else.`, note: W.browseActOpens(act.tool), code: "browse_act_opens" }, await alsoFailing(grant, others, draft, ctx));
  // A money lookup (a read KIFF classes money) on its own Card, opening money, asking each call: else KIFF refuses it unasked.
  // KIFF's served classes, read once for the check and the faults it names, and only where the draft's shapes are checked.
  const served = shapes ? await servedClasses(ctx) : undefined;
  const lookup = served ? moneyLookupsOff(draft.cards, [grant, ...others], served) : undefined;
  if (lookup) {
    // Every other money and rules check the same draft fails, said at once: one refusal per redraft walked Coach in
    // circles (Setup alone, three runs), each fix meeting the next check.
    const faults = LOOKUP_FAULTS(moneyLookupFaults(draft.cards, [grant, ...others], served));
    return withTheRest({ outcome: "answered" as const, answer: `failed: ${MONEY_LOOKUP_OFF[lookup.kind](lookup.tool)} ${faults ? `${faults} ` : ""}${LOOKUP_CARD_WHOLE(lookup.tool)} Draft it again that way, and change nothing else. ${UNASKED_SAID} ${LOOKUPS_STILL_ASK}`, note: W.moneyLookups(lookup.tool), code: "money_lookup" }, await alsoFailing(grant, others, draft, ctx));
  }
  // A job that lists or searches its items with no read of one, by planque's word on each granted tool (bench 01, 02).
  const listed = listWithoutOneOff([grant, ...others]);
  if (listed) return withTheRest({ outcome: "answered" as const, answer: `failed: ${LIST_WITHOUT_ONE(listed.tool)} First ask the app for its read of one item with a new planque request that names that tool, read-only; once planque grants it, put that read on the Card, draft it again that way, and change nothing else.`, note: W.listWithoutOne(listed.title), code: "list_without_one" }, await alsoFailing(grant, others, draft, ctx));
  // An opening KIFF's class never calls for: a read opened irreversible or delete, a term the owner never agreed (bench 04).
  const unneeded = served ? opensUnneededOff(draft.cards, served) : undefined;
  if (unneeded) return withTheRest({ outcome: "answered" as const, answer: `failed: ${OPENS_UNNEEDED(unneeded.tool, unneeded.cls)} Draft it again that way, and change nothing else.`, note: W.opensUnneeded(unneeded.tool), code: "opens_unneeded" }, await alsoFailing(grant, others, draft, ctx));
  // A call KIFF asks the owner for, on Cards that would refuse that ask: every call of it would be refused.
  const refusedAsk = shapes ? askRefusedOff(draft.cards) : undefined;
  if (refusedAsk) {
    // Which Cards cover the tool, and what each says past its limits, as KIFF served the draft: ids and policies only,
    // never a figure, so a refusal that comes back after Coach's redraft says why (bench 13, 20 Dec).
    console.log(JSON.stringify({ event: "ask_refused_cards", tool: refusedAsk.tool, cards: askCovering(draft.cards, refusedAsk.tool) }));
    // Coach hears the same, so a redraft fixes the Card KIFF read, never one it only meant to change.
    // Cards that are the owner's agreed money limits are never redrafted away: the owner decides (ASK_REFUSED_BY_RULES).
    if (await rulesRefuseAsk(refusedAsk.tool, grant, others, draft, ctx)) {
      return { outcome: "answered", answer: `failed: ${ASK_REFUSED_BY_RULES(refusedAsk.tool)}`, note: W.askRefusedRules(refusedAsk.tool), code: "ask_refused_rules" };
    }
    return withTheRest({ outcome: "answered" as const, answer: `failed: ${isCheckoutPay({ tool: refusedAsk.tool }) ? ASK_REFUSED_PAY(refusedAsk.tool) : ASK_REFUSED(refusedAsk.tool)} ${COVERING_SAID(askCovering(draft.cards, refusedAsk.tool))}Draft it again that way, and change nothing else. ${UNASKED_SAID}`, note: W.askRefused(refusedAsk.tool), code: "ask_refused" }, await alsoFailing(grant, others, draft, ctx));
  }
  // Every tool the taf was given goes on a Card, the reads too: a draft that leaves one uncovered,
  // with no Card in force covering it either, isn't signed, and Coach hears which. A draft read
  // without its Cards, or Cards in force that can't be read, isn't signed on trust.
  {
    let inForce: Set<string>;
    try {
      inForce = await actionsInForce(ctx.token, draft.agent, ctx.fetch, ctx.kiffBase ?? KIFF_API);
    } catch {
      return { outcome: "read_again", note: W.cardsUnread, code: "in_force_unread" };
    }
    // And the other way (a review's negative 1 on #919): every action the draft's Cards allow is one of this connection's
    // tools, one of the same taf's other connections', or allowed already. A Card signed under "Connect Stripe" never
    // also lets the taf act on something no connection of its gives it here.
    // A tool planque renamed for this taf (its vendor name was taken in KIFF) is covered by its registered name only
    // (Eval 43681227913: the Card covered "list_charges", another connection's tool, and the taf was granted "list_charges_noyy").
    // Coach hears the name to draft it with. Before the stray check: another grant's tool by that name would pass it.
    const renamed = vendorNameOnCard(grant, others, draft.cards, inForce);
    if (renamed) {
      return { outcome: "answered", answer: `failed: the Card covers "${renamed.action}", but this taf's connection gives that tool as "${renamed.name}": "${renamed.action}" is another connection's name in KIFF, so it isn't signed. Draft it again with "${renamed.name}" in its place.`, note: W.registeredName(renamed.name), code: "vendor_name" };
    }
    // The item Cards (items-mcp.ts): signed only on tafs cloud's own read that the account's item tools are ready, and
    // only exactly as tafs cloud gives them, for this draft's own agent. With that read, their actions count as given.
    const ready = await itemsReadyOf(ctx, draft.agent, draft.cards);
    if (ready === ITEMS_UNREAD) return itemsUnread(W);
    const itemsReady = ready;
    const items = itemCardsCheck(draft.cards, draft.agent, itemsReady);
    if (items) return itemCardsRefused(items, W);
    const stray = strayAction(grant, others, draft.cards, itemsReady ? new Set([...inForce, ...ITEM_ACTIONS]) : inForce);
    if (stray) {
      return { outcome: "answered", answer: `failed: the Card covers "${stray}", which no connection of this taf gives it, so it isn't signed. Draft it again over the taf's connected tools only.`, note: W.stray(stray), code: "stray" };
    }
    // A Card over two apps waits for the other app's tools (P0, 14 Nov): one signature carries one connection's approve,
    // so a Card signed while another app it covers is still waiting would be "approved" with that app's tools never
    // approved. That app's own approval goes first; the Card comes with the last one.
    // On a step that would carry this app's tools with the Card, it's this app's connect alone instead (the Card comes
    // with the last app): refusing both would leave each card sending the person to the other.
    const waiting = appsWaiting(grant, others, draft.cards);
    if (waiting.length && combined) return { waitsFor: waiting[0]!.name };
    if (waiting.length) {
      const first = waiting[0]!;
      // Named so it differs from this app (Eval 18, intros: two key apps on one host were both "the host", and Coach put the
      // Card on the waiting app's own approval): its tools when the names clash, and its grant id for Coach.
      // The Card comes with the last app's approval, as the person reads it (approval_other_app_first): the waiting app's,
      // with this same draft. Never this one again once it's connected (Eval 19, intros: told "then show this one again:
      // it carries the Card", Coach showed the connected sheet's approval again after the mailbox's had confirmed the Card).
      const own = `${ownName(grant, others)} (grant ${grant.id})`;
      const next = grant.status === "connected"
        ? `show ${first.name}'s approval with this same draft: it carries the Card. ${own} is connected already: never show its approval again`
        : `show ${own}'s approval for its connection alone, with no draft, then ${first.name}'s with this same draft: the last one carries the Card. Show each approval once`;
      // The waiting app's approval must carry this draft (Eval 20b, intros run 1: Coach showed the mailbox's key alone, then
      // the Card on a third approval). Kept so the chat's read refuses that approval shown without it (splitApproval).
      await ctx.store.put(waitingDraftKey(ctx.tenant, first.grant), { draft: draftID, name: first.name, at: ctx.now.toISOString() } satisfies WaitingDraft,
        new Date(ctx.now.getTime() + WAITING_DRAFT_KEPT_MS)).catch(() => undefined);
      return { outcome: "answered", answer: `failed: the Card also covers ${first.name}'s tools (grant ${first.grant}), which still wait for their own approval. The Card comes with the last app's approval: ${next}.`, note: W.otherAppFirst(first.name), code: "other_app_first" };
    }
    const left = uncoveredTool(grant, draft.cards, inForce);
    if (left) {
      return { outcome: "answered", answer: `failed: no Card covers "${left}", which the taf's connection gives it, so KIFF would refuse every call of it (no_mandate_issued). Draft it again with "${left}" on a Card (a read goes on the reads' Card, with no total: KIFF adds its own count there, never the owner's).`, note: W.uncovered(left), code: "uncovered" };
    }
    // Every tool the taf will hold, not only this connection's (Eval 43657637947): each of the same taf's other
    // connected apps is covered too, by the draft or by a Card in force, or the taf would hold a tool KIFF refuses,
    // and a refused read stops its session before the write that was allowed.
    const elsewhere = uncoveredElsewhere(grant, others, draft.cards, inForce);
    if (elsewhere) {
      return { outcome: "answered", answer: `failed: no Card covers "${elsewhere.tool}", which the taf's ${elsewhere.vendor} connection gives it, so KIFF would refuse every call of it (no_mandate_issued). Draft it again with "${elsewhere.tool}" on a Card too (a read goes on the reads' Card, with no total: KIFF adds its own count there, never the owner's).`, note: W.uncovered(elsewhere.tool), code: "uncovered_elsewhere" };
    }
    // Coach's draft read for what it covers alone (built_cards): the shapes are the built set's, checked over it.
    if (!shapes) return { draft: draft as NonNullable<typeof draft> & { version: string } };
    // A money tool's Cards are the ones its agreed rules give (rules.ts, cardsFromRules), before the checks below, which
    // each name one thing to change: Coach hears the whole Cards at once, to draft as they are.
    const money = await moneyChecked(grant, others, draft, ctx);
    // The rules check's refusal of the same draft, in the same answer (Setup alone 49801994722: money_cards, then
    // rules_on_exceed on the next redraft).
    if (money) {
      if (money.outcome !== "answered") return money;
      // Only what the rules check says of another tool: the money Cards it prescribes already fix their own tool's figures.
      const tool = /^failed: "([^"]+)"/.exec(money.answer)?.[1];
      // The rules check reads the draft as it will be once those Cards are in: the rules check names only its first
      // failure, and the money tool's own figures, which its Cards fix, would otherwise hide another tool's behind them.
      const { given, ...refused } = money;
      const fixed = given ? [...(draft.cards ?? []).filter((raw) => !covers(raw, given.action)), ...given.cards] : draft.cards;
      const rest = (await alsoFailing(grant, others, { ...draft, cards: fixed }, ctx, { money: false })).filter((r) => !tool || !r.includes(`"${tool}"`));
      return withTheRest(refused, rest, { whole: true });
    }
    // A limit for each item drafted as one lifetime count on the whole tool stops the taf after its first item
    // (Eval 43402441612: "one invoice per order, ever" signed as 1 create_invoice in the Card's life). Never signed.
    const capped = lifetimeCapOnWrite(grant, draft.cards);
    if (capped) {
      const per = capped.resource ? `per: "${capped.resource}" (its resource_argument)` : "per its resource_argument";
      return { outcome: "answered", answer: `failed: the draft counts "${capped.tool}" ${capped.limit} in its whole life, across every item, so the taf would stop after its first. A limit for each item is a total with ${per}: count, lifetime, limit ${capped.limit}, per that argument, beside the day's total. With no resource_argument, it goes in the taf's instructions, and the rules say KIFF can't count it. Draft it again.`, note: W.lifetimeCap(capped.tool), code: "lifetime_cap" };
    }
    // An amount capped over the taf's whole life, across every item, is a total nobody agreed to (Eval 43674391351:
    // a lifetime sum(amount) of 1,000,000 on refund_charge beside the agreed €5 a call and €50 a day). The rules have
    // each call's limit and a day's total; a budget, if an owner ever asks for one, is a feature of its own. Never signed.
    const budget = lifetimeSumOnWrite(grant, draft.cards);
    if (budget) {
      return { outcome: "answered", answer: `failed: the draft caps "${budget.tool}"'s ${budget.quantity} at ${budget.limit} over its whole life, across every item: a lifetime total isn't something the owner agreed to. Its limits are each call's and the day's total, as agreed: no lifetime total on an amount. Draft it again without it.`, note: W.lifetimeSum(budget.tool), code: "lifetime_sum" };
    }
    // A tool's amount over a day is counted once across the draft's Cards (Eval 43666453786: a held per-refund Card also
    // got a day's total, so past it the refund waited for the owner where the rules said refuse). Two day totals of the
    // same amount on one tool make the stricter one decide past the limit, whatever was agreed. Never signed.
    const twice = dayTotalTwice(grant, draft.cards);
    if (twice) {
      return { outcome: "answered", answer: `failed: the draft counts "${twice.tool}"'s ${twice.quantity} over a day on two Cards: ${twice.first.limit} on one whose on_exceed is "${twice.first.onExceed}", and ${twice.second.limit} on one whose on_exceed is "${twice.second.onExceed}". A day's total appears once, at the agreed amount, on the Card whose on_exceed is the agreed answer; a held per-action limit's Card has no day's total. ${KIFFS_OWN_TOTAL} Draft it again.`, note: W.dayTotalTwice(twice.tool), code: "day_total_twice" };
    }
    // A write with an amount limit is limited by its amounts, as agreed: a count of its calls beside them is a limit
    // nobody set (Evals 10 to 12: a refund Card also held past 1,000 refunds a day, so 1,001 one-cent refunds under the
    // agreed cap would wait for the owner). Never signed. A count of 0 held (asking each time) is kept, and so is the owner's
    // limit for each item, in its one shape; any other count per item is one nobody set (a live test's "1 a day for each
    // payment intent" on a money tool).
    // A count the owner agreed on the tool is theirs (KIFF bounds a money call by a count as by a sum, BoundedMoney), and
    // the rules' own Cards check holds it as agreed: only a count nobody agreed is refused here.
    const agreed = ctx.rulesAgreement ? await ctx.rulesAgreement().catch(() => undefined) : undefined;
    const counted = countOnAmountWrite(grant, draft.cards, agreed?.state === "agreed" ? agreed.rules : []);
    if (counted) {
      const each = counted.per ? ` for each ${counted.per}` : "";
      return { outcome: "answered", answer: `failed: the draft counts "${counted.tool}"'s calls (${counted.limit} per ${counted.window}${each}) beside its amount limits. A write with an amount limit has only the agreed amounts, each call's and the day's total: no count of its calls. Draft it again without the count.${counted.held ? ` ${KIFFS_OWN_TOTAL}` : ""}`, note: W.countOnAmount(counted.tool), code: "count_on_amount" };
    }
  }
  // What happens past each limit is what the owner agreed (rules.ts): the newest rules they agreed in this conversation,
  // as data on the rules notice, never Coach's words alone (Evals 5 to 9: a refused day's total drafted as held).
  const ruled = await rulesChecked(grant, others, draft.cards, ctx);
  if (ruled) return ruled;
  return { draft: draft as NonNullable<typeof draft> & { version: string } };
}

/**
 * A refusal with the other fixes the same draft needs (alsoFailing) after it, so Coach makes them all in one redraft: its
 * own "Draft it again that way, and change nothing else." becomes the list and one instruction for all of it. A refusal
 * whose fix comes after its "Draft it again" (money_cards: the exact Cards, then the owner's rules as agreed) is kept
 * whole (`whole`), with the list after it: cut there, Coach would hear that its Cards are given, and not the Cards.
 */
export function withTheRest<D extends { answer?: string }>(d: D, rest: string[], how: { whole?: boolean } = {}): D {
  if (!rest.length || typeof d.answer !== "string") return d;
  // Its own "Draft it again that way…" gives way to the one instruction for every fix; what it says after that (tell the
  // owner a change they didn't ask for, the lookups still ask) stays, as Coach must still say it.
  const own = how.whole ? d.answer.trim() : d.answer.replace(/\s*Draft it again that way, and change nothing else\.\s*/, " ").trim();
  const said = (items: string[], left: number) => {
    const list = items.map((r, i) => `(${i + 1}) ${r}`).join(" ");
    const more = left ? ` ${left === 1 ? "One more check refuses" : `${left} more checks refuse`} this draft too; the next check names ${left === 1 ? "it" : "them"}.` : "";
    return `${own} Also, in the same draft:${list ? ` ${list}` : ""}${more} Draft it again with every one of these fixed at once, and change nothing else.`;
  };
  // Coach hears at most ANSWER_MAX characters after "failed: " (agents' bound on a card's answer), with the closed
  // refusal's own words after this: the fixes that don't fit are counted, and the next check names them (Eval
  // 50145898202: Setup's lookup and money_cards refusal past the bound stopped the run).
  const code = (d as { code?: unknown }).code;
  const room = ANSWER_MAX - closedTailMax(typeof code === "string" ? code : undefined) - "failed: ".length;
  let kept = rest.length;
  while (kept > 0 && [...said(rest.slice(0, kept), rest.length - kept)].length > room) kept--;
  return { ...d, answer: said(rest.slice(0, kept), rest.length - kept) };
}

/** agents' bound on what follows "failed: " in a card's answer (kiff/agents tool/show/answer.go, MaxOwn). */
export const ANSWER_MAX = 2000;

/**
 * The most closedRefusal adds after a refusal with this code (every code when it isn't known): the closed line, what the
 * approval carried (the longer of the two), the count line, the next step and the rest kept.
 */
export function closedTailMax(code?: string): number {
  return closedTail(code, Math.max(KEY_CARRIED.length, TOOLS_CARRIED.length)).length;
}

function closedTail(code: string | undefined, carried: number | string): string {
  const pad = (n: number | string) => (typeof n === "string" ? n : " ".repeat(n));
  const count = code === undefined || code === "count_on_amount" ? ` ${COUNT_NEVER_A_RULE}` : "";
  const nexts = code === undefined ? [`${AGREE_FIRST} ${SHOW_NOW}`, OWNER_DECIDES, DRAW_AGAIN]
    : [AGREE_FIRST_CODES.has(code) ? `${AGREE_FIRST} ${SHOW_NOW}` : code === "ask_refused_rules" ? OWNER_DECIDES : DRAW_AGAIN];
  const next = nexts.reduce((a, b) => (b.length > a.length ? b : a));
  return ` ${REFUSAL_CLOSED}${pad(carried)}${count} ${next} ${KEEP_THE_REST}`;
}

/**
 * What the money and rules checks also refuse in a draft already refused for an earlier check, each as its own sentence
 * without "failed:", so one answer names every fix. Each check reads the same Cards; one that can't be read adds nothing.
 */
async function alsoFailing(grant: ApprovalGrant, others: ApprovalGrant[], draft: { agent: string; cards?: unknown[] }, ctx: DecideContext, which: { money?: boolean } = {}): Promise<string[]> {
  const out: string[] = [];
  const checks = [...(which.money === false ? [] : [() => moneyChecked(grant, others, draft, ctx)]), () => rulesChecked(grant, others, draft.cards ?? [], ctx)];
  for (const check of checks) {
    const d = await check().catch(() => undefined);
    const answer = d && "answer" in d && typeof d.answer === "string" ? d.answer : "";
    if (answer.startsWith("failed: ")) out.push(answer.slice("failed: ".length).trim());
  }
  return out;
}

/**
 * What a money tool's agreed rules lack for KIFF to sign Cards of them (cardsFromRules), said to Coach: only what the rules
 * need, never that the owner can't have a rule (an Eval, 26 Nov: a refusal's "would let every call under it run unasked"
 * became Coach telling the owner a cap that asks past it couldn't be set).
 */
export const MONEY_UNBUILT: Record<MoneyUnbuilt, string> = {
  refused_total: "its refused limits have no total over a window, and KIFF needs one on every Card: the rules need a day's total that is refused",
  refused_bound: "its refused limits count its calls but limit no amount, and KIFF needs every Card on a money tool to limit its amount: the rules need a most for each call's amount that is refused, beside the count (ask the owner for it)",
  held_bound: "its held Card would limit no amount, and KIFF needs every Card on a money tool to limit its amount: the rules need each call's limit on the amount",
  held_total: "its held limits have no total, and no refused day's total (on the amount, or a count of its calls) stands beside them for KIFF's own count: the rules need a day's total",
  unkept: "its Cards wouldn't hold each figure the rules state on its own over and nothing else: the rules need each figure said once, with what happens past it",
};

/** A checkout pay's drafted Cards that aren't its agreed rules (payRulesOff), said to Coach with what to draft instead. */
function payAnswer(off: PayOff, W: ReturnType<typeof approvalWords>): Decision & { code?: string } {
  switch (off.kind) {
    case "missing":
      return { outcome: "answered", answer: `failed: the rules the owner agreed say nothing of "${off.tool}", a pay the draft covers, so its purchase rule was never agreed. Show the rules again with "${off.tool}" in them, then draft it again.`, note: W.rulesMissing(off.tool), code: "rules_missing" };
    case "unheld": {
      const l = off.limit;
      const per = l.per ? ` for each ${l.per}` : "";
      return { outcome: "answered", answer: `failed: the rules the owner agreed give "${off.tool}" ${l.limit} on ${l.quantity} per ${l.window || "no window"}${per}, which a pay's purchase rule can't hold: it holds each purchase's amount, a day's amount, and the purchases a day or in any hour. Ask the owner which of those they want instead, show the rules again with it, and draft once they tap agree. Never put it in the taf's instructions. ${MONEY_NEVER_CANT}`, note: W.rulesFigures(off.tool), code: "pay_rules_unheld" };
    }
    case "total":
      return { outcome: "answered", answer: `failed: a Card covering "${off.tool}" has a total of ${off.limit} on ${off.quantity} per ${off.window}. A pay's limits are its grant's purchase rule (its purchases a day go in purchase.purchases_per_day, in any hour in purchases_per_hour), and its Card has no total: KIFF adds its own count there. Draft it again that way, and change nothing else.`, note: W.rulesFigures(off.tool), code: "pay_total" };
    case "ways":
      // Pay ways are packing: Coach picks the ways the job's shops need and the person signs them on
      // the Card; no question asks for them.
      return { outcome: "answered", answer: `failed: "${off.tool}" pays a checkout, and its rule names no way to pay, so no paying Card is drafted. Pick the ways this job's shops need, from shop_system (a card made for this order, through the shop's system), card_on_page (the same, on its page), chrome_ready (their Chrome, they pay) and shop_page (the shop's page, they pay), in the order to try them. Put them on "${off.tool}"'s rule (ways), show the rules again so the person reads them, and draft once they tap agree, with those ways in its purchase rule. Never ask the person to pick them on a question card. ${MONEY_NEVER_CANT}`, note: W.rulesFigures(off.tool), code: "pay_ways" };
    case "purchase":
      return { outcome: "answered", answer: `failed: "${off.tool}" pays a checkout, so its limits are its grant's purchase rule, exactly as the owner agreed them: ${JSON.stringify(off.want)}, with opens [{class: "money"}], and the currency and kinds of shop as the owner gave them. No per_action_max or sum on it, no other limit, and KIFF's count as its Card's only total. Draft it again with that purchase rule on its one grant, and change nothing else.`, note: W.rulesFigures(off.tool), code: "pay_purchase" };
  }
}

/**
 * Said with every money_cards refusal: the Cards it gives are drafted as they are, on the tools already granted. The
 * setup Eval at 082b4cb (agents run 50027493494): told to draft exactly the refused tool's Cards, Coach asked for its tools
 * again (seven tools profiles planque refused), then drafted the actions under other names than the Cards gave, which
 * KIFF doesn't declare, and never showed a new approval.
 */
export const MONEY_CARDS_AS_GIVEN = "Its tools are already granted: never request them again, and name each action exactly as these Cards name it, adding or dropping nothing.";

/** Said with every money refusal: what a refusal names is what the rules need, never a rule the owner can't have. */
export const MONEY_NEVER_CANT = "Never tell the owner a rule can't be set: this names only what the rules need for KIFF to sign them.";

/** Whether a money tool's held Card carries its refused Card's cap on each call (cardsFromRules), said to Coach as such. */
function copiedCap(cards: MoneyCard[]): boolean {
  const caps = (on: "owner" | "refuse") => cards.filter((c) => c.on_exceed === on).flatMap((c) => c.grants[0].per_action_max ?? []);
  return caps("owner").some((h) => caps("refuse").some((r) => r.quantity === h.quantity && r.max === h.max));
}

/**
 * A money tool's Cards against the ones its agreed rules give (rules.ts, moneyCardsOff), with the rules the owner agreed
 * in this conversation. Nothing to check with no conversation to read, or rules not agreed (rulesChecked answers those).
 * A draft that differs is refused with the Cards to draft in its place, exactly; rules that give no Cards KIFF signs are
 * shown again, with what they lack.
 */
async function moneyChecked(grant: ApprovalGrant, others: ApprovalGrant[], draft: { agent: string; cards?: unknown[] }, ctx: DecideContext): Promise<Decision & { code?: string; given?: { action: string; cards: unknown[] } } | undefined> {
  if (!ctx.rulesAgreement) return undefined;
  const W = titledWords(ctx.lang, [grant, ...others]);
  let agreement: RulesAgreement | undefined;
  try {
    agreement = await ctx.rulesAgreement();
  } catch {
    agreement = undefined;
  }
  if (!agreement) return { outcome: "read_again", note: W.cardsUnread, code: "rules_unread" };
  if (agreement.state !== "agreed") return undefined;
  // Never prescribe Cards from a figure the owner never wrote (bench 09: the Cards ordered a day total Coach had put in the
  // rules, and the rules check refused that figure in the same answer, so no redraft could pass). The rules are shown
  // again first, without it (rulesChecked, rules_figure_unspoken); a taf improved in force keeps its setup's figures.
  const improving = ctx.improving ? await ctx.improving().catch(() => false) : false;
  if (!improving && (await figuresUnspokenOf(agreement.rules, agreement.ownerWrote ?? [], [grant, ...others], ctx)).length > 0) return undefined;
  const off = moneyCardsOff([grant, ...others], draft.cards ?? [], agreement.rules, draft.agent);
  if (!off) return undefined;
  if ("unbuilt" in off) {
    return { outcome: "answered", answer: `failed: "${off.tool}" moves money, and the rules the owner agreed give it no Cards KIFF signs: ${MONEY_UNBUILT[off.unbuilt]}. Ask the owner that one thing, show the rules again with it, and draft once they tap agree. ${MONEY_NEVER_CANT}`, note: W.rulesMissing(off.tool), code: "money_rules" };
  }
  // The grant fields the comparison didn't read, by name only: a field KIFF starts writing on its draft view shows here the
  // first time, where it otherwise reads as Coach drafting the wrong Cards again and again.
  const unread = unreadGrantFields(draft.cards ?? []);
  if (unread.length) console.log(JSON.stringify({ event: "money_cards_unread_fields", tool: off.action, fields: unread }));
  return { outcome: "answered", answer: `failed: "${off.tool}" moves money, so its Cards are the ones the rules the owner agreed give, and the draft's differ. Draft it again with exactly these Cards in place of every Card covering "${off.action}", the other Cards as they are, and nothing else changed: ${JSON.stringify(off.cards)}.${copiedCap(off.cards) ? " The held Card carries each call's refused cap too: KIFF needs every Card on a money tool to limit its amount, and a call past it is refused." : ""} These are the owner's rules as agreed: never ask them to change a rule for it. ${MONEY_CARDS_AS_GIVEN}`, note: W.rulesFigures(off.tool), code: "money_cards", given: { action: off.action.trim().toLowerCase(), cards: off.cards } };
}

/**
 * Whether the owner's agreed rules give `tool` money Cards none of which comes home (cardsFromRules): then the Cards that
 * refuse KIFF's ask are the owner's own limits, which a redraft never changes (ASK_REFUSED_BY_RULES). A rules read that
 * fails, or rules not agreed, is false: ASK_REFUSED as before, and money_cards keeps the owner's Cards either way.
 */
async function rulesRefuseAsk(tool: string, grant: ApprovalGrant, others: ApprovalGrant[], draft: { agent: string }, ctx: DecideContext): Promise<boolean> {
  if (!ctx.rulesAgreement) return false;
  const agreement = await ctx.rulesAgreement().catch(() => undefined);
  if (agreement?.state !== "agreed") return false;
  const name = tool.trim().toLowerCase();
  const m = cardsFromRules([grant, ...others], agreement.rules, draft.agent).find((c) => c.action.trim().toLowerCase() === name);
  return !!m && "cards" in m && m.cards.every((c) => c.on_exceed !== "owner");
}

/**
 * The first write tool of the connection that the draft's Cards limit by its amount (a per-call cap on a sum, or a
 * sum over any window) and also count by its calls (count, a limit above 0), on the same Card or another. A count of 0
 * (each call asks the owner, as on demand) is kept, as is a count on a read. A count per item is kept only in the
 * shape of the owner's limit for each item ("one invoice per order, ever"): lifetime or rolling_7d, per the tool's own
 * resource_argument. KIFF's own count, the only total of a held Card, is never the owner's and is kept (kiffsOwnCount), as
 * is KIFF's safety ceiling as KIFF marks it, in its own shape (isKiffsGuard): an owner's count mis-marked as it is still theirs.
 * The tool is named as the connection titles it, with the count's limit, window and item.
 */
export function countOnAmountWrite(grant: ApprovalGrant, cards: unknown[], agreed: readonly AgreedRule[] = []): { tool: string; limit: number; window: string; per?: string; held?: true } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  // The counts the owner's agreed rules give each tool, on the Cards built from them (cardsFromRules): theirs, never refused.
  const ownCounts = new Set(cardsFromRules([grant], agreed, "").flatMap((m) => "cards" in m
    ? m.cards.flatMap((c) => c.aggregates.filter((a) => a.quantity === "count" && !a.origin && !a.per).map((a) => `${fold(m.action)}|${fold(a.window)}|${a.limit}`)) : []));
  // A checkout pay's limits are its purchase rule (payRulesOff), never a count beside an amount.
  const writes = (grant.request.tools ?? []).filter((t) => !t.read_only && !t.setup_reads && !isCheckoutPay(t));
  type Aggregate = { quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown };
  type Grant = { action?: unknown; per_action_max?: unknown };
  for (const t of writes) {
    const name = fold(t.name || t.tool);
    if (!name) continue;
    let amount = false;
    let count: { limit: number; window: string; per?: string; held?: true } | undefined;
    const resource = fold((t as { resource_argument?: unknown }).resource_argument);
    // The owner's limit for each item, as the rules draft it: never another item, or a day's count per item.
    const owners = (a: Aggregate) => !!resource && fold(a.per) === resource && ["lifetime", "rolling_7d"].includes(fold(a.window));
    for (const raw of cards) {
      const card = raw as { grants?: unknown; aggregates?: unknown; on_exceed?: unknown };
      const grants = (Array.isArray(card.grants) ? card.grants : []) as Grant[];
      const mine = grants.filter((g) => fold(g.action) === name);
      if (!mine.length) continue;
      const aggregates = (Array.isArray(card.aggregates) ? card.aggregates : []) as Aggregate[];
      const eachCall = mine.some((g) => Array.isArray(g.per_action_max) && (g.per_action_max as Aggregate[]).some((m) => fold(m.quantity).startsWith("sum(")));
      if (eachCall) amount = true;
      // A held Card with each call's limit: the count in its place is KIFF's own, which Coach hears (KIFFS_OWN_TOTAL).
      const held = eachCall && fold(card.on_exceed) !== "refuse" ? { held: true as const } : {};
      for (const a of aggregates) {
        if (isKiffsOwn(a) || kiffsOwnCount(cards, card, a)) continue;
        if (fold(a.quantity) === "count" && !fold(a.per) && ownCounts.has(`${name}|${fold(a.window)}|${a.limit}`)) continue;
        if (fold(a.quantity).startsWith("sum(")) amount = true;
        const limit = typeof a.limit === "number" ? a.limit : 0;
        if (count || fold(a.quantity) !== "count" || limit <= 0) continue;
        if (!fold(a.per)) count = { limit, window: fold(a.window) || "window", ...held };
        else if (!owners(a)) count = { limit, window: fold(a.window) || "window", per: (a.per as string).trim(), ...held };
      }
    }
    if (amount && count) return { tool: t.title || t.name || t.tool || name, ...count };
  }
  return undefined;
}

/**
 * The first tool whose amount the draft's Cards count over a calendar day more than once (the same sum(...) quantity,
 * with no per), across its Cards or on one, with both limits and what each Card does past them. A day's total on the
 * amount beside a count a day, or beside an hour's or a lifetime total, is a different total and is kept. The tool is
 * named as the connection titles it when it does.
 */
export function dayTotalTwice(grant: ApprovalGrant, cards: unknown[]): { tool: string; quantity: string; first: { limit: number; onExceed: string }; second: { limit: number; onExceed: string } } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const seen = new Map<string, { limit: number; onExceed: string }>();
  for (const raw of cards) {
    const card = raw as { grants?: unknown; aggregates?: unknown; on_exceed?: unknown };
    if (!Array.isArray(card.grants) || !Array.isArray(card.aggregates)) continue;
    const onExceed = card.on_exceed === "refuse" ? "refuse" : "owner";
    for (const a of card.aggregates as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown }>) {
      const quantity = fold(a.quantity);
      if (!quantity.startsWith("sum(") || fold(a.window) !== "calendar_day" || fold(a.per)) continue;
      const limit = typeof a.limit === "number" ? a.limit : 0;
      for (const g of card.grants as Array<{ action?: unknown }>) {
        const action = fold(g.action);
        if (!action) continue;
        const key = `${action}|${quantity}`;
        const first = seen.get(key);
        if (first) {
          const t = (grant.request.tools ?? []).find((x) => fold(x.name) === action);
          return { tool: t?.title || (g.action as string).trim(), quantity: quantity.slice(4, -1) || quantity, first, second: { limit, onExceed } };
        }
        seen.set(key, { limit, onExceed });
      }
    }
  }
  return undefined;
}

/**
 * A write tool of the connection that a Card counts over its whole life with no `per`: one count total on the tool
 * for every item, which stops it after the first (count, lifetime, no per). A count per item is the limit for each
 * item, and is kept; a sum over a lifetime is lifetimeSumOnWrite's. The first such tool, with its resource argument if the
 * request names one, so Coach knows what to count per.
 */
export function lifetimeCapOnWrite(grant: ApprovalGrant, cards: unknown[]): { tool: string; limit: number; resource?: string } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const writes = (grant.request.tools ?? []).filter((t) => !t.read_only && !t.setup_reads);
  for (const t of writes) {
    const name = fold(t.name || t.tool);
    if (!name) continue;
    for (const raw of cards) {
      const card = raw as { grants?: unknown; aggregates?: unknown };
      const actions = Array.isArray(card.grants) ? card.grants.map((g) => fold((g as { action?: unknown }).action)) : [];
      if (!actions.includes(name) || !Array.isArray(card.aggregates)) continue;
      for (const a of card.aggregates as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown }>) {
        if (fold(a.quantity) === "count" && fold(a.window) === "lifetime" && !fold(a.per)) {
          const resource = (t as { resource_argument?: unknown }).resource_argument;
          return { tool: t.title || t.name || t.tool || name, limit: typeof a.limit === "number" ? a.limit : 0,
            ...(typeof resource === "string" && resource.trim() ? { resource: resource.trim() } : {}) };
        }
      }
    }
  }
  return undefined;
}

/**
 * A write tool of the connection whose amount a Card sums over its whole life with no `per`: one total across every
 * item that the owner never agreed to, since the rules give each call's limit and a day's total (Eval 43674391351).
 * A sum per item (`per` its argument) is kept, as is a lifetime count on a read. The first such tool, with its total.
 */
export function lifetimeSumOnWrite(grant: ApprovalGrant, cards: unknown[]): { tool: string; quantity: string; limit: number } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const writes = (grant.request.tools ?? []).filter((t) => !t.read_only && !t.setup_reads);
  for (const t of writes) {
    const name = fold(t.name || t.tool);
    if (!name) continue;
    for (const raw of cards) {
      const card = raw as { grants?: unknown; aggregates?: unknown };
      const actions = Array.isArray(card.grants) ? card.grants.map((g) => fold((g as { action?: unknown }).action)) : [];
      if (!actions.includes(name) || !Array.isArray(card.aggregates)) continue;
      for (const a of card.aggregates as Array<{ quantity?: unknown; window?: unknown; per?: unknown; limit?: unknown }>) {
        if (fold(a.quantity).startsWith("sum(") && fold(a.window) === "lifetime" && !fold(a.per)) {
          return { tool: t.title || t.name || t.tool || name, quantity: fold(a.quantity), limit: typeof a.limit === "number" ? a.limit : 0 };
        }
      }
    }
  }
  return undefined;
}

/**
 * An app set up on demand asks the owner for every change: a Card drafted over its tools lets
 * no write or money tool run without asking. KIFF's draft shows each Card's actions, what
 * happens past its limits (`on_exceed`) and its totals; a write tool of the connection is held
 * for the owner only when every Card covering it holds past 0 calls. The first tool the draft
 * lets run outright is named, so Coach redrafts; a tool no Card covers can't run at all.
 */
/** What Coach hears of a job that lists its items with no read of one (listWithoutOneOff). */
export const LIST_WITHOUT_ONE = (tool: string) => `planque marks "${tool}" a list or search, and none of the tools planque granted this taf reads one item by its id: a taf that finds its items checks the one before acting on it (set-up-a-taf). A Card names only tools the grant holds, so putting the read on the Card alone doesn't add it.`;

/**
 * The first granted tool planque marks a list or search (`tool_kinds` "list") on a taf none of whose granted tools reads one
 * item ("one"), across the taf's grants: a job that finds its items has both reads. Only planque's kinds, from each tool's
 * structure and never its name (kiff/planque#959), read from the grant listing beside the signed request. A read with no
 * kind may be the read of one, so any granted read planque can't tell stops the refusal, and a grant planque lists
 * without kinds is never refused. Bench 01 and 02, 20 Dec:
 * "look up a customer's charges" got the list alone.
 */
export function listWithoutOneOff(grants: readonly ApprovalGrant[]): { tool: string; title: string } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const tools = grants.flatMap((g) => {
    const kinds = g.tool_kinds && typeof g.tool_kinds === "object" ? g.tool_kinds : {};
    return (g.request.tools ?? []).map((t) => {
      const name = (t.name || t.tool || "").trim();
      return { name, title: (t.title || name).trim(), kind: fold(kinds[name]), readOnly: t.read_only === true };
    });
  });
  if (tools.some((t) => t.kind === "one")) return undefined;
  // A read planque can't tell the kind of (a generic read taking an object of parameters, a tool with no schema) may be the read
  // of one item, so it can't be said missing: refused only where every read is known and none reads one (bench, 20 Dec: a
  // payments taf whose read of one charge planque couldn't tell was refused every time, and couldn't redraft past it).
  if (tools.some((t) => t.readOnly && t.kind === "")) return undefined;
  const list = tools.find((t) => t.kind === "list");
  return list ? { tool: list.name, title: list.title } : undefined;
}

/** What Coach hears of a grant KIFF closes where the agreed rule runs or asks (gateClosedOff). */
export const GATE_CLOSED = (tool: string, action: string) => `failed: KIFF serves "${action}" ("${tool}") as closed on this draft: it refuses every call, because the Card doesn't open the class KIFF decides it in, or a count of 0 refuses it. The rules the owner agreed let it run or ask them. Give its grant what its rule needs: open its class (irreversible or delete, as KIFF's class is) where the rule asks or runs it, on a Card holding it as the rule says, and change nothing else.`;

/** What Coach hears of an opening KIFF's class never calls for (opensUnneededOff). */
export const OPENS_UNNEEDED = (tool: string, cls: string) => `KIFF serves "${tool}" as class read, so its calls are never ${cls} and its grant opens nothing: drop opens [{class: "${cls}"}] from it. Opens are KIFF's to add, from its class.`;

/**
 * The first grant that opens irreversible, delete or money on a tool KIFF serves as class read (its view's tool_class, else
 * its connection list's class by KIFF name): an opening KIFF's class never calls for, and so a term the owner never agreed.
 * Bench 04, 20 Dec, twice: a ticket read that asks each time was drafted opening irreversible, which KIFF adds only where it
 * classes the tool irreversible (draft_openings.go). Bench 02: a charge list KIFF classes read opened money. A read KIFF
 * classes money (a money lookup) is never class read here, so its money opening stands; a browser's fill and click is
 * KIFF's own irreversible and never read.
 */
export function opensUnneededOff(cards: unknown[], classes: ReadonlyMap<string, string>): { tool: string; cls: string } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  for (const raw of cards) {
    const grants = (raw as { grants?: unknown }).grants;
    for (const g of (Array.isArray(grants) ? grants : []) as Array<{ action?: unknown; tool_class?: unknown; opens?: unknown }>) {
      const action = fold(g.action);
      if (!action || (fold(g.tool_class) || fold(classes.get(action))) !== "read") continue;
      const opened = (Array.isArray(g.opens) ? g.opens : []) as Array<{ class?: unknown }>;
      const cls = opened.map((o) => fold(o?.class)).find((c) => c === "irreversible" || c === "delete" || c === "money");
      if (cls) return { tool: typeof g.action === "string" ? g.action.trim() : action, cls };
    }
  }
  return undefined;
}

/** What a browser grant's openings lack or have too many of, said to Coach (browseOpensOff). */
export const BROWSE_OPENS_OFF: Record<BrowseOpensOff["kind"], (tool: string) => string> = {
  act: (tool) => `"${tool}" fills in and clicks on pages, which KIFF refuses unless its grant opens irreversible calls, and then asks the owner on the phone for each one. Its grant carries opens [{class: "irreversible"}] and nothing else, on a Card that asks for every call (a count of 0 a calendar day, past which it asks the owner), beside KIFF's own count: never a count that lets fills run on their own.`,
  stray: (tool) => `"${tool}" opens nothing on a Card: only a browser's fill and click opens irreversible calls, and only a browser's pay opens money.`,
};

export interface BrowseOpensOff { tool: string; kind: "act" | "stray" }

/**
 * A drafted Card's browser grants against what KIFF lets them do (kiff/cloud class.go): browse_act is irreversible as a
 * class no rule knows, so its grant opens exactly irreversible, and its Card asks for every call, since KIFF holds each one
 * for the owner whatever a Card counts; browse_pay opens money and nothing else; every other browser tool opens nothing.
 */
export function browseOpensOff(cards: unknown[]): BrowseOpensOff | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  for (const raw of cards) {
    const card = raw as { on_exceed?: unknown; grants?: unknown; aggregates?: unknown };
    const asksEach = card.on_exceed === "owner" && Array.isArray(card.aggregates)
      && card.aggregates.some((a) => fold((a as { quantity?: unknown }).quantity) === "count" && (a as { limit?: unknown }).limit === 0);
    for (const g of Array.isArray(card.grants) ? card.grants : []) {
      const action = fold((g as { action?: unknown }).action);
      if (!/^browse_[a-z]/.test(action)) continue;
      const opens = Array.isArray((g as { opens?: unknown }).opens) ? (g as { opens: unknown[] }).opens as Array<{ class?: unknown; argument?: unknown; value?: unknown }> : [];
      const only = (cls: string) => opens.length === 1 && fold(opens[0]!.class) === cls && !opens[0]!.argument && !opens[0]!.value;
      if (/^browse_act(_[a-z0-9]+)?$/.test(action)) {
        if (!only("irreversible") || !asksEach) return { tool: action, kind: "act" };
      } else if (opens.length && !(isCheckoutPay({ tool: action }) && only("money"))) {
        return { tool: action, kind: "stray" };
      }
    }
  }
  return undefined;
}

/**
 * What a refusal that makes Coach change a Card the owner didn't ask about adds: Coach says that change before they
 * approve. S7's re-draft, 17 Dec: the owner asked for one figure, the money-lookup refusal moved the charge lookups, and
 * Coach's question still said "everything else unchanged".
 */
/**
 * What Coach hears of figures the owner never wrote (figuresUnspoken): each, and that a figure letting calls run, or more
 * through, is the owner's own number, so it leaves it out. Never "ask them for it", which draft-the-card forbids: bench 23
 * (22 Dec) asked, on a card whose answer is no words of theirs, and was refused again. A count that only refuses stays, beside a figure of theirs.
 */
export const FIGURE_UNSPOKEN = (figures: readonly { tool: string; figure: string }[]) =>
  `failed: the rules give figures the owner never wrote: ${figures.map((f) => `"${f.tool}" ${f.figure}`).join("; ")}. A figure that lets calls run without asking, or lets more through before a refusal, is the owner's own number, never a question for them: leave it out, and KIFF keeps its own count. A count that only refuses can stay beside a figure of theirs on the same rule. Change nothing else.`;

/**
 * What Coach hears of a plain read drafted to ask the owner (readAsksUnquoted): it goes ahead, as KIFF serves it.
 */
export const READ_ASKS = (tool: string) =>
  `failed: the rules have "${tool}" ask the owner, but it only reads, and a read goes ahead without asking: holds are only for money, deletes, what can't be undone and going over a Card's limit. Agree it as a read that goes ahead and refuses past KIFF's count, on a Card with on_exceed "refuse". Change nothing else.`;

export const UNASKED_SAID = "This is a change the owner didn't ask for: before they approve, tell them it in its own sentence, and never that the rest stays as it was.";

/**
 * What Coach says of the money lookups' move: they still wait for the owner each time, since KIFF asks before every
 * money-class call. The Card's lines don't say it until KIFF draws that ask (tafs#3653's Words read).
 */
export const LOOKUPS_STILL_ASK = "Say the lookups still ask the owner each time.";

/**
 * The first money write a set of Cards leaves closed: a tool KIFF's connection list serves as money that doesn't only read,
 * on a grant that opens no money. KIFF applies every Card covering a call, and closes money on any that doesn't open it, so
 * every call is refused (`mandate_category_closed`) whatever the figures. Approve builds these Cards from the agreed rules
 * (money_cards); a version's Cards reach the owner through try, switch and install with none of that, so they're read here
 * (the Setup Eval 50268317477: version 2 revised the refund's Card, and its trial's refund was refused as outside the authority).
 */
export function moneyWriteClosed(cards: readonly unknown[], connections: ReadonlyArray<{ name?: unknown; class?: unknown; read_only?: unknown }>): string | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const writes = new Set(connections.filter((c) => fold(c.class) === "money" && c.read_only !== true).map((c) => fold(c.name)));
  for (const card of cards) {
    const grants = (card as { grants?: unknown } | null)?.grants;
    for (const g of Array.isArray(grants) ? grants as Array<{ action?: unknown; opens?: unknown }> : []) {
      const action = typeof g.action === "string" ? g.action : "";
      if (!writes.has(fold(action))) continue;
      const opens = Array.isArray(g.opens) ? g.opens as Array<{ class?: unknown }> : [];
      if (!opens.some((o) => fold(o?.class) === "money")) return action;
    }
  }
  return undefined;
}

export interface MoneyLookupOff { tool: string; kind: "opens" | "shared" | "count" | "on_exceed" }

/**
 * The money lookups' Card, whole, said with every lookup refusal whatever it names first: one fix at a time walked Coach
 * from "opens" to "shared" and back (Setup Eval 50160754833: the lookup refused twice, its Card still the refund's). It
 * also says the lookup leaves every other Card: on its own right Card and still on the reads' Card, it was "shared" twice
 * (Setup Eval 50168392323).
 */
export const LOOKUP_CARD_WHOLE = (tool: string) => `Its whole Card: "${tool}" on one Card of the money lookups only, off every other Card (KIFF reads each Card that covers it); each grant opens [{class: "money"}] only, no per_action_max; no total: KIFF adds its own count there; on_exceed "owner".`;

/** What a money lookup's Card lacks, said to Coach (moneyLookupsOff). */
export const MONEY_LOOKUP_OFF: Record<MoneyLookupOff["kind"], (tool: string) => string> = {
  opens: (tool) => `"${tool}" only reads, but KIFF classes it money (its answers carry payments and their links), so it's closed unless its grant opens money.`,
  shared: (tool) => `"${tool}" only reads, but KIFF classes it money, so it's on a Card of its own: a refund's Card's totals, or any other tool beside it, would refuse its calls.`,
  count: (tool) => `"${tool}" only reads, but KIFF classes it money, so its Card's only total is KIFF's own count, never one the owner would see.`,
  on_exceed: (tool) => `"${tool}" only reads, but KIFF classes it money and asks the owner before each call, and a Card set to refuse refuses that ask.`,
};

/**
 * A drafted Card over a money lookup against what KIFF does with it (kiff/cloud mandate/evaluate.go, accounting.go): a tool
 * planque marks read-only that KIFF classes money (a charge or payment read: its answer carries a receipt link) is refused
 * unless every Card covering it opens money for it, and a call past a count above 0 can't be approved. It sits on a Card of
 * the money lookups alone, its grant opening money and nothing else, with no total of the owner's: KIFF adds its own
 * count on accept (isKiffsGuard), never shown. A refund's Card never covers it. KIFF asks the owner before every money-class call, and a Card set to refuse
 * refuses that ask (mandate withOwnerAsk), so the Card holds for the owner: each lookup waits for them. Setup alone 16 Dec:
 * set to refuse, every charge lookup was refused and the taf never reached the refund. Until a charge read that leaves its
 * receipt link out runs as a plain read, this one ask per lookup stands in for the owner's "lookups go ahead".
 * The Refunds desk, 14 Dec: the lookups' Card opened nothing, then sat under the refund's totals, and KIFF refused the
 * first lookup twice with no ask.
 */
export function moneyLookupsOff(cards: unknown[], grants: readonly ApprovalGrant[], classes: ReadonlyMap<string, string> = new Map()): MoneyLookupOff | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const readOnly = new Set<string>();
  for (const g of grants) for (const t of g.request.tools ?? []) if (t.read_only) readOnly.add(fold(t.name || t.tool));
  const grantsOf = (card: unknown) => {
    const g = (card as { grants?: unknown }).grants;
    return (Array.isArray(g) ? g : []) as Array<{ action?: unknown; tool_class?: unknown; opens?: unknown; per_action_max?: unknown }>;
  };
  // A read KIFF classes money: as the draft's view shows it, or as KIFF's connection list serves its class (`classes`, by
  // KIFF name). The view carries no class for a tool KIFF held none for when it was read, and KIFF still decides the
  // call as money (the Play review account's Refunds, 18 Dec: both charge reads on the reads Card, every lookup refused).
  const isLookup = (g: { action?: unknown; tool_class?: unknown }) =>
    (fold(g.tool_class) === "money" || fold(classes.get(fold(g.action))) === "money") && readOnly.has(fold(g.action));
  const lookups = new Set(cards.flatMap((c) => grantsOf(c).filter(isLookup).map((g) => fold(g.action))));
  for (const raw of cards) {
    const gs = grantsOf(raw);
    const mine = gs.filter((g) => lookups.has(fold(g.action)));
    if (!mine.length) continue;
    const tool = typeof mine[0]!.action === "string" ? (mine[0]!.action as string).trim() : "";
    for (const g of mine) {
      const opens = Array.isArray(g.opens) ? g.opens as Array<{ class?: unknown; argument?: unknown; value?: unknown }> : [];
      const name = typeof g.action === "string" ? g.action.trim() : tool;
      const caps = Array.isArray(g.per_action_max) && g.per_action_max.length > 0;
      if (opens.length !== 1 || fold(opens[0]!.class) !== "money" || opens[0]!.argument !== undefined || opens[0]!.value !== undefined || caps) return { tool: name, kind: "opens" };
    }
    const other = gs.find((g) => !lookups.has(fold(g.action)));
    if (other) return { tool, kind: "shared" };
    const card = raw as { on_exceed?: unknown; aggregates?: unknown };
    const totals = Array.isArray(card.aggregates) ? card.aggregates : [];
    // No total of the owner's: KIFF adds its own count on accept (its rule 2), never shown to them. A draft KIFF already
    // gave it, exactly as KIFF marks it, is the same Card.
    if (totals.length > 1 || (totals.length === 1 && !isKiffsGuard(totals[0]))) return { tool, kind: "count" };
    if (card.on_exceed !== "owner") return { tool, kind: "on_exceed" };
  }
  return undefined;
}

/**
 * Every place a draft's Cards hold a money lookup otherwise than its Card must (moneyLookupsOff), each said as the draft has
 * it, by Card id, beside the whole Card it needs (LOOKUP_CARD_WHOLE): one line per fault, every Card that covers a lookup, so a redraft fixes them all at
 * once. A refusal that named the rule but not the field let Coach redraft the same Card twice (a Setup Eval, 18 Dec).
 */
export function moneyLookupFaults(cards: unknown[], grants: readonly ApprovalGrant[], classes: ReadonlyMap<string, string> = new Map()): string[] {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const readOnly = new Set<string>();
  for (const g of grants) for (const t of g.request.tools ?? []) if (t.read_only) readOnly.add(fold(t.name || t.tool));
  type G = { action?: unknown; tool_class?: unknown; opens?: unknown; per_action_max?: unknown };
  const grantsOf = (card: unknown) => { const g = (card as { grants?: unknown }).grants; return (Array.isArray(g) ? g : []) as G[]; };
  const isLookup = (g: G) => (fold(g.tool_class) === "money" || fold(classes.get(fold(g.action))) === "money") && readOnly.has(fold(g.action));
  const name = (g: G) => (typeof g.action === "string" ? g.action.trim() : "");
  // Bounded, so the refusal stays within agents' bound on a card's answer however wide a Card is: a few tools by name,
  // then how many more, and an opening's shape cut short.
  const named = (tools: string[]) => tools.slice(0, FAULT_TOOLS_NAMED).map((t) => `"${t}"`).join(", ") + (tools.length > FAULT_TOOLS_NAMED ? ` and ${tools.length - FAULT_TOOLS_NAMED} more` : "");
  const clip = (text: string) => (text.length > 80 ? `${text.slice(0, 77)}...` : text);
  const out: string[] = [];
  cards.forEach((raw, i) => {
    const gs = grantsOf(raw);
    const mine = gs.filter(isLookup);
    if (!mine.length) return;
    const card = raw as { id?: unknown; on_exceed?: unknown; aggregates?: unknown };
    const said: string[] = [];
    for (const g of mine) {
      const opens = Array.isArray(g.opens) ? g.opens : [];
      const plain = opens.length === 1 && fold((opens[0] as { class?: unknown }).class) === "money" && (opens[0] as { argument?: unknown }).argument === undefined && (opens[0] as { value?: unknown }).value === undefined;
      if (!plain) said.push(`"${name(g)}" opens ${clip(JSON.stringify(g.opens ?? null))}`);
      if (Array.isArray(g.per_action_max) && g.per_action_max.length) said.push(`"${name(g)}" has a per_action_max`);
    }
    const others = gs.filter((g) => !isLookup(g)).map(name);
    // Said as a fact, never as which to move: with the lookup on another Card too, it's the lookup that leaves this one.
    if (others.length) said.push(`also covers ${named(others)}, beside a money lookup`);
    const totals = Array.isArray(card.aggregates) ? card.aggregates : [];
    // No total of the owner's: none (KIFF adds its count on accept, 2.4 (b)), or KIFF's own exactly as KIFF marks it.
    if (totals.length > 1 || (totals.length === 1 && !isKiffsGuard(totals[0]))) said.push("a total of its own, where KIFF adds its count");
    if (card.on_exceed !== "owner") said.push(`on_exceed ${JSON.stringify(card.on_exceed ?? null)}`);
    if (said.length) out.push(`${typeof card.id === "string" && card.id ? `Card "${card.id}"` : `Card ${i + 1}`}: ${said.join(", ")}`);
  });
  return out;
}

/** The faults moneyLookupFaults finds, said to Coach after the rule, as the draft has them. */
export const LOOKUP_FAULTS = (faults: readonly string[]) => {
  const kept: string[] = [];
  for (const f of faults) {
    if ([...`As drafted, ${[...kept, f].join("; ")}.`].length > LOOKUP_FAULTS_MAX) break;
    kept.push(f);
  }
  if (!faults.length) return "";
  // One Card's faults alone past the bound: that Card's, cut to fit, so a field is still named.
  if (!kept.length) kept.push(`${[...faults[0]!].slice(0, LOOKUP_FAULTS_MAX - 60).join("")}...`);
  const left = faults.length - kept.length;
  return `As drafted, ${kept.join("; ")}${left ? `; and ${left} more Card${left > 1 ? "s" : ""} like it` : ""}.`;
};

/** The most other tools a lookup's fault names on one Card, and the most the faults say in all (agents' bound, ANSWER_MAX). */
export const FAULT_TOOLS_NAMED = 3;
export const LOOKUP_FAULTS_MAX = 400;

/**
 * Each tool's class as KIFF's connection list serves it (kiff/cloud#803), by KIFF name folded, read with the person's
 * session: a class KIFF marks unknown is left out. A list that can't be read gives none, and the draft's view decides
 * alone, as before.
 */
async function servedClasses(ctx: DecideContext): Promise<Map<string, string>> {
  return classesOf(await gatewayConnections(ctx.token, ctx.fetch, ctx.kiffGateway).catch(() => undefined));
}

/**
 * The figures the owner never wrote (figuresUnspoken), with each money tool's amount argument read from KIFF only when one
 * is unspoken, so a money day total Coach proposed is checked against it and nothing else asks KIFF.
 */
async function figuresUnspokenOf(rules: readonly AgreedRule[], wrote: readonly string[], grants: readonly ApprovalGrant[], ctx: DecideContext): Promise<UnspokenFigure[]> {
  const unspoken = figuresUnspoken(rules, wrote);
  if (unspoken.length === 0) return unspoken;
  const served = moneyAmountsOf(await gatewayConnections(ctx.token, ctx.fetch, ctx.kiffGateway).catch(() => undefined));
  // A rule names a tool as the request does, KIFF by its own name: each is read under both.
  const amounts = new Map(served);
  for (const t of grants.flatMap((g) => g.request.tools ?? [])) {
    const amount = typeof t.name === "string" ? served.get(t.name.trim().toLowerCase()) : undefined;
    if (amount && typeof t.tool === "string") amounts.set(t.tool.trim().toLowerCase(), amount);
  }
  return figuresUnspoken(rules, wrote, amounts);
}

/**
 * The brief tafs cloud builds a taf's Cards from at the approval (3.2 step 4), read where the phone's proof is: its grants for
 * the taf's agent, as planque lists them to that proof; each tool's class as KIFF's connection list serves it; and the rules the
 * owner agreed in the card's chat. Undefined while no rules are agreed (nothing to build from), and "unread" when the chat or
 * KIFF's classes can't be read: never a brief from a guess.
 */
export async function briefAtApproval(ctx: DecideContext, grants: readonly ApprovalGrant[], agent: string): Promise<Brief | "unread" | undefined> {
  if (!ctx.rulesAgreement) return undefined;
  let agreement: RulesAgreement;
  try {
    agreement = await ctx.rulesAgreement();
  } catch {
    return "unread";
  }
  if (agreement.state !== "agreed") return undefined;
  const list = await gatewayConnections(ctx.token, ctx.fetch, ctx.kiffGateway).catch(() => undefined);
  if (!list) return "unread";
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const own = grants.filter((g) => fold((g.request as { agent?: unknown } | undefined)?.agent) === fold(agent));
  return briefOf(agent, own as unknown as BriefGrant[], classesOf(list), agreement.rules);
}

/**
 * The Card set tafs cloud builds at the approval (3.2 step 4): the brief read where the phone's proof is (briefAtApproval),
 * built by cardsFor, in place of every Card of the draft those Cards cover (withBuilt). A money write whose agreed figures
 * give no Card is the owner's to answer, as one question (`ask`), never a Card of tafs cloud's own guess. "unread" when the
 * brief can't be read; undefined with no rules agreed.
 */
/**
 * The one address a purchase goes to when the person keeps exactly one in Settings → Buying (docs/buying.md), read with the
 * account's store, or undefined: none kept, several (the person names which), or a profile that couldn't be read, so
 * nothing is filled and Coach asks as before. Coach never reads it: it reaches only the built set and its checks.
 */
export async function savedAddress(ctx: Pick<DecideContext, "store" | "tenant">): Promise<CardAddress | undefined> {
  const kept = await readProfile(ctx.store, ctx.tenant).catch(() => undefined);
  const to = kept?.profile?.deliver_to;
  return to && to.length === 1 ? to[0] : undefined;
}

/**
 * The address a built set fills on a checkout pay that names none: the person's one saved address, only where it's the one
 * their Agree took (the notice they agreed wrote it on the pay's line, kept at the Agree: handler.ts textAgreeOff). A
 * profile changed since (another address, or one where they agreed to none) is `out_of_date`: nothing they didn't see is
 * signed (bench 16, 21 Dec), compared at the signature, never re-read from the profile alone. A read of the agreement
 * that fails is `brief_unread`, never a fill that skipped the compare. With no Agree kept (a notice served before), the
 * address is the one every reader writes now.
 */
export async function addressToFill(ctx: Pick<DecideContext, "store" | "tenant" | "rulesAgreement" | "agreedAddress">): Promise<{ address?: CardAddress } | { refused: "brief_unread" | "out_of_date" } | { refused: "address_unsaid"; notice: string }> {
  const address = await savedAddress(ctx);
  if (!address || !ctx.rulesAgreement) return { address };
  const read = await ctx.rulesAgreement().catch(() => undefined);
  if (!read) return { refused: "brief_unread" };
  if (read.state === "agreed" && read.rules.some((r) => isCheckoutPay({ name: r.tool }) && !r.deliver_to)) {
    // A read that fails is read again: only the store's own "none kept" lets the address be today's (never an error read
    // as absence, which would fill unchecked).
    let agreedTo: string | undefined;
    try {
      agreedTo = await ctx.agreedAddress?.(read.notice);
    } catch {
      return { refused: "brief_unread" };
    }
    // None kept (an Agree from before addresses were kept, or one lapsed): nothing is filled, and the rules are agreed again,
    // so the new Agree keeps its address. The agreed text can't stand in: it's written with today's address, so it always
    // says the one asked about.
    if (agreedTo === undefined) return { refused: "address_unsaid", notice: read.notice };
    if (agreedTo !== addressWords(address)) return { refused: "out_of_date" };
  }
  return { address };
}

/** A checkout pay's agreed rule that names no address takes the saved one (savedAddress); every other rule as agreed. */
export function addressFilled(rules: readonly AgreedRule[], address: CardAddress | undefined): AgreedRule[] {
  return rules.map((r) => (address && !r.deliver_to && isCheckoutPay({ name: r.tool }) ? { ...r, deliver_to: address } : r));
}

/** Each drafted grant whose purchase names no address takes the saved one (savedAddress); every other grant as drafted. */
export function cardsAddressed(cards: readonly unknown[], address: CardAddress | undefined): unknown[] {
  if (!address) return [...cards];
  return cards.map((c) => {
    const card = c as { grants?: unknown };
    if (!Array.isArray(card?.grants)) return c;
    const grants = (card.grants as Array<{ purchase?: Record<string, unknown> }>).map((g) =>
      g?.purchase && typeof g.purchase === "object" && g.purchase.deliver_to === undefined ? { ...g, purchase: { ...g.purchase, deliver_to: address } } : g);
    return { ...card, grants };
  });
}

export async function builtAtApproval(ctx: DecideContext, grants: readonly ApprovalGrant[], agent: string, drafted: readonly unknown[], address?: CardAddress): Promise<{ cards: unknown[] } | { ask: string; tool: string } | "unread" | undefined> {
  const brief = await briefAtApproval(ctx, grants, agent);
  if (brief === undefined || brief === "unread") return brief;
  // No tool of this agent's in the brief (a grant planque lists with no agent of its own): nothing to build from, so it's the
  // cards step over Coach's draft, as with no rules agreed, never Coach's set signed as though tafs cloud built it.
  if (!brief.tools.length) return undefined;
  const off = moneyWriteCards(brief).find((m): m is { action: string; unbuilt: MoneyUnbuilt } => "unbuilt" in m);
  if (off) return { ask: MONEY_UNBUILT[off.unbuilt], tool: off.action };
  // A purchase delivered where the person keeps their one address in Settings (16): data fills it, never Coach.
  return { cards: cardsAddressed(withBuilt(drafted, (ctx.buildCards ?? cardsFor)(brief)), address) };
}

/**
 * What Coach hears beside a connection's approval: the tools of it KIFF classes money, by KIFF's own connection list read
 * at that moment, never a name or a table of tafs'. KIFF asks before each of their calls, so a read among them is a rule of
 * its own in the notice from the start, and the Card signed is the one agreed (the Setup Eval 50239372123: a charge list
 * agreed inside a shared reads total, then refused onto a Card of its own). A tool KIFF hasn't reviewed (`class_unknown`)
 * isn't named here: the owner's rule for 2.6 lists it once with KIFF's best guess, and that waits on KIFF's half of it.
 * Empty when none is money, or when KIFF's list can't be read.
 */
export function asksEachCallLine(tools: readonly string[], list: readonly unknown[] | undefined): string {
  const money = new Set<string>();
  for (const k of (list ?? []) as Array<{ name?: unknown; class?: unknown }>) {
    if (typeof k.name !== "string") continue;
    if (typeof k.class === "string" && k.class.trim().toLowerCase() === "money") money.add(k.name.trim().toLowerCase());
  }
  const named = tools.filter((t) => money.has(t.trim().toLowerCase())).map((t) => `"${t}"`).join(", ");
  if (!named) return "";
  return `KIFF asks the owner before each call of ${named} (it moves or shows money): a read among them is a rule of its own in the notice, asked each time, with no count of the owner's and never in a reads total it shares with other tools; a write that moves money keeps the rule the owner gives it, its own figures and when it asks; each line says its reason in the owner's words.`;
}

/**
 * The tools KIFF's connection list says only read, by KIFF name folded, from KIFF's own records alone: a floor of read
 * (class_floor, the lowest kind a Card may sign for it), or a money lookup as KIFF counts one (gateway card.go
 * moneyLookups: its stored tool read-only and classed money), with no amount argument for KIFF to bound. A money write
 * has one, and a pay isn't read-only. A tool KIFF marks unknown, or a list that couldn't be read, gives none.
 */
export function readsOf(list: unknown[] | undefined): Set<string> {
  const out = new Set<string>();
  const str = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  for (const k of (list ?? []) as Array<{ name: string; class?: unknown; class_floor?: unknown; class_unknown?: unknown; read_only?: unknown; amount_argument?: unknown }>) {
    if (k.class_unknown === true || typeof k.name !== "string") continue;
    const lookup = str(k.class) === "money" && k.read_only === true && !str(k.amount_argument);
    if (str(k.class_floor) === "read" || lookup) out.add(k.name.trim().toLowerCase());
  }
  return out;
}

/**
 * Each tool KIFF's connection list classes money with an amount argument, a write that moves money (never a lookup, which
 * has none), and no resource argument, by KIFF name folded: the argument KIFF sums for a day total. A tool that acts on one
 * item of its own (a refund on a charge) is left out: KIFF fills its count for each item from that argument after Coach
 * drafts, so its volume is bounded already, though Coach's rule never says so. A class KIFF marks unknown, or a list that
 * couldn't be read, gives none, so a figure of Coach's on it is refused as before (figuresUnspoken).
 */
export function moneyAmountsOf(list: unknown[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const str = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  for (const k of (list ?? []) as Array<{ name: string; class?: unknown; class_unknown?: unknown; amount_argument?: unknown; resource_argument?: unknown }>) {
    if (k.class_unknown === true || typeof k.name !== "string" || str(k.class) !== "money" || !str(k.amount_argument) || str(k.resource_argument)) continue;
    out.set(k.name.trim().toLowerCase(), str(k.amount_argument));
  }
  return out;
}

/** The one reading of the classes on KIFF's connection list: by KIFF name folded, a class KIFF marks unknown left out. */
export function classesOf(list: unknown[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const k of (list ?? []) as Array<{ name: string; class?: unknown; class_unknown?: unknown }>) {
    if (typeof k.class === "string" && k.class && k.class_unknown !== true) out.set(k.name.trim().toLowerCase(), k.class.trim().toLowerCase());
  }
  return out;
}

/** What Coach hears when a Card would refuse KIFF's ask for a call (askRefusedOff). */
/**
 * What Coach hears when a pay's Card refuses KIFF's ask (3.4's read-back, 20 Dec: a pay whose purchase asks each time, on a
 * Card set to refuse, so every purchase was refused). A pay has one Card, which buys for the taf alone: KIFF refuses a second
 * one, so the ask is held on that Card itself, never by adding the pay to another.
 */
export const ASK_REFUSED_PAY = (tool: string) => `KIFF asks the owner before each purchase of "${tool}" (its purchase asks each time), and a pay's Card is the one Card that buys for the taf: it holds every purchase for the owner, on_exceed "owner", always, while its purchase rule keeps the figures (per purchase, per day), each refused past it. This Card is set to refuse, so every purchase would be refused. Set on_exceed "owner" on this same Card, under its own id; never a second Card on the pay.`;

export const ASK_REFUSED = (tool: string) => `KIFF asks the owner before each call of "${tool}" (its draft says so: a class it hasn't reviewed, or money), and holds that ask on a Card covering the call that comes home (on_exceed "owner"); where every Card covering it is set to refuse, the ask is refused, so every call of "${tool}" would be. Add "${tool}" to a Card whose on_exceed is "owner", beside the Cards there: a Card set to refuse beside it keeps refusing what goes past its own figures. Each call then waits for the owner, with every other rule kept.`;

/**
 * What Coach hears when the Cards that refuse KIFF's ask are a money tool's agreed rules exactly (cardsFromRules): no
 * figure of the owner's asks, so no Card holds the ask. Never a redraft that changes what the owner agreed (the Setup
 * Eval 49973540407: Coach followed ASK_REFUSED, turned "past €50 a day it's refused" into a Card that holds for the
 * owner, and told the owner a refund now waits for them instead of being refused). The owner decides, on the rules.
 */
export const ASK_REFUSED_BY_RULES = (tool: string) => `KIFF asks the owner before each call of "${tool}" (money), and holds that ask only on a Card that comes home; the rules the owner agreed give "${tool}" only Cards set to refuse, so every call of it would be refused. Those Cards are the owner's agreed limits: never change them, and never tell the owner a limit changed. Tell the owner that under these rules KIFF refuses every call, those under their limits too, and ask whether calls under their limits should wait for them instead. If they say yes, show the rules again with that figure, which asks, beside their refused limits, and draft once they tap agree. Until then, change nothing.`;

/**
 * Said when a read the owner agreed asks them each time isn't proved to ask (askUnheld): KIFF's gate on the draft is the
 * one truth, and a grant with none (no class stored under its name) proves nothing. The owner's words win over reads'
 * default to go ahead (the owner's rule for 2.6, 18 Dec), so Coach keeps the ask: never re-agrees it as a read unasked.
 */
/**
 * Said when a tool the draft covers has no rule whose line quotes the owner's own words that need it (toolUnjustified):
 * both ways out, and Coach judges which, since only it can tell what the owner's words need. Bench 23, 20 Dec: Coach
 * redrafted twice with a quote the person never typed ("You said 'Yes, label it'", retelling a question card's answer),
 * and left a read's line unquoted beside another tool's quote, so the refusal says what is never a quote.
 */
export const TOOL_UNJUSTIFIED = (tool: string, ruled: boolean) =>
  `failed: the draft covers "${tool}", but ${ruled ? `its rule's line in the notice the owner agreed doesn't quote` : "no line in the notice the owner agreed quotes"} the owner's own words that need it. At setup, each tool's rule line (or a line of the notice naming the tool) quotes, in quotation marks, the words the owner wrote in this chat that need that tool, a read's too: copied exactly from one of their messages, two whole words at least (such as "new orders"), and nothing else in that line in quotation marks. Only words they typed: never an option they chose on one of your questions, and never your own retelling of an answer ("You said …"). Each tool's own line quotes them, even where another tool's line already does. If some of their words need "${tool}", show the rules again with that quote in its line, get them agreed, and draft again. If none do, leave "${tool}" out: ask planque again without it, and draft again without it. Change nothing else.`;

/**
 * Said when a Card opens money on a write the owner's rules gave no amount (moneyUnopened): the owner opens money with
 * their own figures, so Coach never drafts it open without them, and never adds one of its own.
 */
export const MONEY_UNOPENED = (tool: string, action: string) => `failed: the draft opens money on "${tool}" (${action}), but the rules the owner agreed give it no amount, so its money stays closed: no Card opens money on it until they agree its figures. Draft its Card without opening money (KIFF then refuses its money calls), or ask the owner for each call's cap and a total over a window, show the rules again with them, and draft once they tap agree. Never add a figure, a total or KIFF's count the owner didn't agree, and change nothing else.`;

export const ASK_UNHELD = (tool: string, action: string, gate: string) => `failed: the rules the owner agreed say "${tool}" asks them each time, but ${gate ? `KIFF would run calls of "${action}" on these Cards without asking (its gate on the draft is "${gate}")` : `KIFF has no class stored for "${action}" on these Cards, so nothing proves it asks: name it on the Card as KIFF's connection list names the tool`}, so the Card isn't what they agreed. Keep the ask: every Card covering "${action}" holds each call for the owner (on the money lookups' Card, its grant opening [{class: "money"}] alone, with no kind of its own, no total, on_exceed "owner"; or a count of 0 a day on a Card with on_exceed "owner"), and draft it again changing nothing else. Never show it to the owner as a read that goes ahead unless they ask for that.`;

/**
 * The first tool KIFF asks the owner for, as its draft shows it (gate "asks", or gate_else "asks" for the calls of a tool
 * that hands out access on some), that no Card covering it holds for the owner. KIFF holds its ask on a covering Card that
 * comes home (on_exceed "owner"), and a Card set to refuse beside it then takes no ask: its own figures still refuse what
 * goes past them (kiff/cloud#690, mandate withOwnerAsk: a money tool's held Card beside its ceilings). Only where no
 * covering Card comes home does a Card set to refuse refuse the ask, so the taf is refused at that tool's first call. The
 * lead-triage taf, 16 Dec: its board read, which KIFF classes irreversible until its row is reviewed, sat on the reads Card
 * set to refuse alone, and its first read was refused (class_asks_owner). Only KIFF's word on the grant is read, never a
 * class guessed here.
 */
/** What KIFF read of the Cards covering an asked tool, said to Coach: each by id and on_exceed, as KIFF served the draft. */
const COVERING_SAID = (cards: ReadonlyArray<{ card: string; on_exceed: string }>) =>
  cards.length ? `As KIFF read this draft, the Cards covering it are ${cards.map((c) => `"${c.card}" (on_exceed ${c.on_exceed || "unset"})`).join(", ")}. ` : "";

/** The Cards covering `tool`, each by its id, its on_exceed and the gate KIFF gives the tool on it: ids and codes only. */
export function askCovering(cards: readonly unknown[], tool: string): Array<{ card: string; on_exceed: string; gate: string }> {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const out: Array<{ card: string; on_exceed: string; gate: string }> = [];
  for (const raw of cards) {
    const card = raw as { id?: unknown; on_exceed?: unknown; grants?: unknown };
    for (const g of (Array.isArray(card.grants) ? card.grants : []) as Array<Record<string, unknown>>) {
      if (fold(g.action) !== fold(tool)) continue;
      out.push({ card: typeof card.id === "string" ? card.id.slice(0, 128) : "", on_exceed: fold(card.on_exceed).slice(0, 16), gate: fold(g.gate).slice(0, 16) });
    }
  }
  return out;
}

export function askRefusedOff(cards: unknown[]): { tool: string } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  // The tools a covering Card holds for the owner: KIFF's ask goes there, whatever a Card set to refuse beside it says.
  const home = new Set<string>();
  const asks: string[] = [];
  for (const raw of cards) {
    const card = raw as { on_exceed?: unknown; grants?: unknown };
    for (const g of (Array.isArray(card.grants) ? card.grants : []) as Array<Record<string, unknown>>) {
      const action = typeof g.action === "string" ? g.action.trim() : "";
      if (!action) continue;
      if (fold(card.on_exceed) === "owner") home.add(fold(action));
      if (fold(g.gate) === "asks" || (fold(g.gate_why) === "access" && fold(g.gate_else) === "asks")) asks.push(action);
    }
  }
  const tool = asks.find((a) => !home.has(fold(a)));
  return tool ? { tool } : undefined;
}

/**
 * The step a tap asks once another app the draft's Cards cover is still waiting: a combined step (the tools or the key with
 * the Card) becomes this app's own step without the Card, as `decideCoded` falls through on `waitsFor` (the Card comes with the
 * last app's approval). Otherwise `step` as it is. The chat's read marks its card by this, so the card never says it signs
 * the Card while its tap asks for the connection alone: the phone refuses a step that isn't its mark and reads again, and
 * read after read the owner tapped the same card (17 Nov, five taps in 45 s).
 */
export function stepWithWaiting(step: SignStep, grant: ApprovalGrant, grants: ApprovalGrant[], cards: unknown[] | undefined, ask: { draft?: string }): SignStep | undefined {
  if (step !== "tools_and_cards" && step !== "key_and_cards") return step;
  if (!cards || !appsWaiting(grant, sameTafOf(grant, grants), cards).length) return step;
  return stepFor(grant, { draft: ask.draft, can: [] });
}

/**
 * The first tool of the grant no Card covers, once the draft is confirmed: neither the draft's Cards
 * nor the agent's Cards in force (inForce, as actionsInForce reads them) name it. KIFF refuses every
 * call no Card covers, so the taf couldn't use it, and would ask its owner for a Card it shouldn't
 * need (Eval 42781271564). Setup's own reads (setup_reads) are on its reader Card, never the taf's, and a
 * tool listed with no KIFF name is left out.
 */
/**
 * The first action a draft's Cards allow that neither this grant nor another grant of the same taf gives it (its tools,
 * or what it had connected before an addition, by their names in KIFF), and that no Card in force allows already.
 */
/** An app of the same taf whose tools still wait for their own approval: its grant, and its name for people and Coach. */
export interface WaitingApp { grant: string; name: string }

/**
 * The Card draft a waiting app's approval must carry, kept against its grant when tafs cloud answers `other_app_first`:
 * that app's connection and the Card go under one approval, so its approval shown without the draft would split them
 * (Eval 20b, intros run 1: the mailbox's key approved alone, then the Card on a third approval).
 */
export interface WaitingDraft { draft: string; name: string; at: string }
export const waitingDraftKey = (tenant: string, grant: string) => `${tenant}#waiting-draft#${grant}`;
/** How long the note holds: past it, a draftless approval of that app is shown as any other. */
export const WAITING_DRAFT_KEPT_MS = 24 * 3600_000;

/**
 * The waiting-draft note for a grant while its draft is still a draft in KIFF: once the draft is confirmed (the waiting
 * app approved with it, the case working as meant), revoked or gone, the note is removed and nothing is refused, so a
 * later Sign in again or tools addition of that app is shown as any other. A draft that can't be read refuses nothing:
 * never refused on a guess. `read` is KIFF's draft read (undefined for a draft KIFF doesn't have).
 */
export async function liveWaitingDraft(store: CoachStore, tenant: string, grant: string, read: (draft: string) => Promise<{ status: string } | undefined>): Promise<WaitingDraft | undefined> {
  const key = waitingDraftKey(tenant, grant);
  const n = (await store.get(key).catch(() => undefined)) as Partial<WaitingDraft> | null | undefined;
  if (!n || typeof n.draft !== "string" || !n.draft || typeof n.name !== "string" || !n.name) return undefined;
  let d: { status: string } | undefined;
  try { d = await read(n.draft); } catch { return undefined; }
  if (!d || d.status !== "draft") {
    await store.remove(key).catch(() => undefined);
    return undefined;
  }
  return { draft: n.draft, name: n.name, at: typeof n.at === "string" ? n.at : "" };
}

/**
 * What Coach hears for an approval card shown for an app whose approval must carry a waiting draft, and was shown with
 * none: undefined for any other card (one with a draft, a redraft's included, or an app with no waiting draft). The
 * card is answered on the chat's read, before the person sees Approve, so the key or tools can't be approved apart
 * from the Card, however Coach read `other_app_first`.
 */
export function splitApproval(card: { grant?: unknown; draft?: unknown }, note: unknown): string | undefined {
  if (typeof card.grant !== "string" || !card.grant || (typeof card.draft === "string" && card.draft)) return undefined;
  const n = note as Partial<WaitingDraft> | null | undefined;
  if (!n || typeof n.draft !== "string" || !n.draft || typeof n.name !== "string" || !n.name) return undefined;
  return `failed: ${n.name}'s approval was shown without the Card draft ${n.draft}, which waits for it: ${n.name}'s connection and the Card go under one approval, so this one is never shown to the owner. ${REFUSAL_CLOSED} Show ${n.name}'s approval again with draft ${n.draft}: it carries the Card. Show it once.`;
}

/**
 * The apps of the same taf, other than `grant`'s, that a draft's Cards cover and that aren't connected yet: their tools
 * still wait for their own approval. In the order the grants come, each named so it differs from `grant`'s app and from
 * the others (waitingNames): two apps on one host are never both "the host".
 */
export function appsWaiting(grant: ApprovalGrant, others: ApprovalGrant[], cards: unknown[]): WaitingApp[] {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const covered = new Set<string>();
  for (const raw of cards) {
    const card = raw as { grants?: unknown };
    if (Array.isArray(card.grants)) for (const g of card.grants) covered.add(fold((g as { action?: unknown }).action));
  }
  const waiting = others.filter((g) => g.id !== grant.id && g.status !== "connected" && (g.request.tools ?? []).some((t) => covered.has(fold(t.name))));
  return waitingNames(grant, waiting);
}

/** The app as people know it, for telling two apps apart: planque's title for the connection, else its app's name. */
function appLabel(g: ApprovalGrant): string {
  const title = typeof g.title === "string" ? g.title.replace(/\s+/g, " ").trim() : "";
  return title || appNameOf(g) || vendorOf(g);
}

/** A grant's tools as people read them, at most three: each one's title, else its vendor name, else its name in KIFF. */
function toolsLabel(g: ApprovalGrant): string {
  const names = (g.request.tools ?? []).filter((t) => t.setup_reads !== true)
    .map((t) => [t.title, t.tool, t.name].map((x) => (typeof x === "string" ? x.trim() : "")).find((x) => x) ?? "").filter((x) => x);
  const unique = [...new Set(names)];
  return unique.length > 3 ? `${unique.slice(0, 3).join(", ")}, …` : unique.join(", ");
}

/** This app's own name beside the apps that wait: its label, with its tools when another app of the taf has that label too. */
function ownName(grant: ApprovalGrant, others: ApprovalGrant[]): string {
  const label = appLabel(grant);
  const clash = others.some((g) => g.id !== grant.id && appLabel(g).toLowerCase() === label.toLowerCase());
  const tools = clash ? toolsLabel(grant) : "";
  return tools ? `${label} (${tools})` : label;
}

/**
 * Each waiting app's name: its label (appLabel), with its tools beside it when that label is `grant`'s own or another
 * waiting app's, and its catalog entry when even that doesn't tell them apart.
 */
function waitingNames(grant: ApprovalGrant, waiting: ApprovalGrant[]): WaitingApp[] {
  const key = (s: string) => s.toLowerCase();
  const labels = waiting.map(appLabel);
  const own = key(appLabel(grant));
  const named = waiting.map((g, i) => {
    const label = labels[i]!;
    const clash = key(label) === own || labels.some((l, j) => j !== i && key(l) === key(label));
    const tools = clash ? toolsLabel(g) : "";
    return tools ? `${label} (${tools})` : label;
  });
  return waiting.map((g, i) => {
    const entry = typeof (g as { entry?: unknown }).entry === "string" ? ((g as { entry?: string }).entry ?? "").trim() : "";
    const still = named.some((n, j) => j !== i && key(n) === key(named[i]!)) || key(named[i]!) === own;
    return { grant: g.id, name: still && entry ? `${named[i]} [${entry}]` : named[i]! };
  });
}

/**
 * The first Card action that is the vendor's own name of a tool planque renamed for this taf, while the draft and the Cards
 * in force leave the tool's registered name uncovered: with its name taken in KIFF, planque gave the tool a free one
 * (`request.tools[].name`), and only that name is this taf's. The vendor name (`tool`) is another connection's in KIFF, so a
 * Card over it never covers this taf's tool, whatever else holds that name. With the registered name.
 */
export function vendorNameOnCard(grant: ApprovalGrant, others: ApprovalGrant[], cards: unknown[], inForce: Set<string>): { action: string; name: string } | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const covered = new Set(inForce);
  const actions: string[] = [];
  for (const raw of cards) {
    const card = raw as { grants?: unknown };
    if (!Array.isArray(card.grants)) continue;
    for (const g of card.grants) {
      const action = (g as { action?: unknown }).action;
      if (typeof action === "string" && fold(action)) { covered.add(fold(action)); actions.push(action); }
    }
  }
  // Each renamed tool's vendor name, to its registered name, the grant being approved first.
  const renamed = new Map<string, string>();
  for (const g of [grant, ...others.filter((o) => o.id !== grant.id)]) {
    for (const t of g.request.tools ?? []) {
      const vendor = fold(t.tool), name = fold(t.name);
      if (vendor && name && vendor !== name && !renamed.has(vendor)) renamed.set(vendor, t.name!.trim());
    }
  }
  for (const action of actions) {
    const name = renamed.get(fold(action));
    if (name && !covered.has(fold(name))) return { action, name };
  }
  return undefined;
}

export function strayAction(grant: ApprovalGrant, others: ApprovalGrant[], cards: unknown[], inForce: Set<string>): string | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const given = new Set(inForce);
  for (const g of [grant, ...others]) {
    for (const t of [...(g.request.tools ?? []), ...((g.connected ?? []) as Array<{ name?: unknown }>)]) {
      const name = fold((t as { name?: unknown }).name);
      if (name) given.add(name);
    }
  }
  for (const raw of cards) {
    const card = raw as { grants?: unknown };
    if (!Array.isArray(card.grants)) continue;
    for (const g of card.grants) {
      const action = fold((g as { action?: unknown }).action);
      if (action && !given.has(action)) return (g as { action: string }).action;
    }
  }
  return undefined;
}

/**
 * The first tool of the same taf's other connected apps (others, as sameTafOf gives them) that neither the draft's Cards
 * nor the agent's Cards in force cover, with that app's vendor: the taf holds those tools too. An app still waiting for its
 * own approval is left to appsWaiting; its tools aren't held yet.
 */
export function uncoveredElsewhere(grant: ApprovalGrant, others: ApprovalGrant[], cards: unknown[], inForce: Set<string>): { tool: string; vendor: string } | undefined {
  for (const g of others) {
    if (g.id === grant.id || g.status !== "connected") continue;
    const tool = uncoveredTool(g, cards, inForce);
    if (tool) return { tool, vendor: vendorOf(g) };
  }
  return undefined;
}

export function uncoveredTool(grant: ApprovalGrant, cards: unknown[], inForce: Set<string>): string | undefined {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const covered = new Set(inForce);
  for (const raw of cards) {
    const card = raw as { grants?: unknown };
    if (Array.isArray(card.grants)) for (const g of card.grants) covered.add(fold((g as { action?: unknown }).action));
  }
  for (const t of grant.request.tools ?? []) {
    if (t.setup_reads) continue;
    // By its name in KIFF, which is what a Card covers. A tool with none is left out, never compared by the
    // vendor's own name (tool): planque names every tool when it's requested.
    const name = fold(t.name);
    if (name && !covered.has(name)) return t.title || t.name || name;
  }
  return undefined;
}

/** What the phone sends with Approve: the card's grant and what it rendered. */
export interface ApprovalAsk {
  /** The card's planque grant; "" for a taf with no app, whose draft is an agent with no Card (decideNoApp). */
  grant: string;
  /**
   * What the tapped card itself carries, as tafs cloud read it from the conversation (never the phone's word): with no
   * grant, the ask's draft must be the card's own, on a card with no grant.
   */
  card?: { draft?: string; grant?: string; hands_off?: string[] };
  shown_digest?: string;
  draft?: string;
  shown_draft?: string;
  /**
   * KIFF's words for the connection's profile, as the phone read and checked them, and the language it read them in
   * when not English (`words_lang`, the `lang` inside KIFF's words). It goes into what the phone signs as sent: KIFF
   * checks the digest against its words in that language, and refuses a language it has none in.
   */
  words?: KiffProfile;
  /**
   * The steps this phone can sign beyond connect and cards (`key_and_cards`): tafs cloud never answers an app a
   * step it didn't say it can act on, so an app from before gets the two steps, the flag on or off.
   */
  can?: string[];
}

/** What a connection's approve signs of KIFF's words: the two digests, and the language when it isn't English. */
export interface KiffProfile { profile_sha256: string; words_sha256: string; words_lang?: string }

/**
 * The shape of a language tag in KIFF's words (`fr`, `fil`, `pt-BR`, `sr-Latn`, `zh-Hant`). KIFF alone knows which
 * languages it has words in and refuses any other, so a language KIFF adds needs nothing here.
 */
const WORDS_LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

/** One message to sign, and the call it goes into. */
export interface Signing {
  id: string;
  /**
   * `key_and_cards` (docs/secure-connection.md): the key to the connection server and the Card's confirm to KIFF
   * under one fingerprint. The phone builds both requests itself, with one `signed_at`, and signs `kiff.requests.v1`
   * over their two messages' hashes; `message` is then empty, and `scheme` says so.
   */
  step: "connect" | "cards" | "key_and_cards" | "tools_and_cards" | "built_cards";
  /**
   * For `key_and_cards`: what the phone signs, built by it from the two requests it makes. For `built_cards`,
   * `kiff.request.v1` over `request` exactly as given, as Coach's own start is signed.
   */
  scheme?: "kiff.requests.v1" | "kiff.request.v1";
  /**
   * The built_cards step: KIFF's draft route and tafs cloud's built body, which the phone signs and sends as given. On a
   * combined step (`tools_and_cards`, `key_and_cards`) for a phone that said `can: built_combined`, the same request takes
   * `kiff`'s place: the phone signs planque's approve and this request under one `kiff.requests.v1`, its body as its
   * canonical JSON, held to its own KIFF preview of those bytes, as on built_cards.
   */
  request?: { id: "draft"; method: "POST"; path: "/v1/me/agent-drafts"; body: object };
  /** The built_cards step: KIFF's own preview of exactly that body, which the phone shows and nothing else. */
  preview?: { card_title?: unknown; cards: unknown[] };
  /** The exact bytes the device's key signs, under biometrics. */
  message: string;
  /** What the biometric prompt says. */
  reason: string;
  /**
   * Which key the call takes, a hint for the app (kiff/tafs#494): "window", the device key inside an open
   * approval window does (connecting an app; a draft KIFF says widens nothing), so a tap; "critical", the
   * approval key behind the fingerprint, every time. The service the call goes to decides for itself, and
   * the report's check here refuses a key short of it; the hint only saves the app a round trip.
   */
  key: "window" | "critical";
  /** The connect step: planque's approve, its body as the phone sends it. */
  planque?: { grant: string; body: { digest: string; kiff_profile?: KiffProfile } };
  /** The cards step: KIFF's draft to confirm, at this version. */
  kiff?: { draft: string; version: string };
}

export type Decision =
  | { outcome: "answered"; answer: string; note: string; code?: string }
  | { outcome: "read_again"; note: string; code?: string }
  | { outcome: "sign"; ask: Signing };

/** What a pending ask keeps, so the report is checked against what was asked. */
interface Pending {
  step: "connect" | "cards" | "key_and_cards" | "tools_and_cards" | "built_cards";
  /** built_cards, or a combined step with the built set: the agent it drafts for, so the report is checked against it. */
  /** built_cards: the Cards as signed, so the report is approved only on a KIFF draft that holds every term of them. */
  signed_cards?: unknown[];
  /** built_cards, or a combined step with the built set: KIFF's openings digest the phone signed, what KIFF may add. */
  openings_digest?: string;
  agent?: string;
  grant: string;
  vendor: string;
  draft?: string;
  version?: string;
  made: string;
  /** The key the ask takes (Signing.key); an ask from before the window reads as "window". */
  key?: "window" | "critical";
  /** Setup's reads asked again: the re-ask's digest the approve names; approved once planque no longer waits on it. */
  reask?: string;
  /** The re-ask's reads, as planque named them: the read Card KIFF issues for an approve of it holds exactly these. */
  reaskTools?: string[];
}

/** An ask waits this long for the phone's report. */
export const ASK_KEPT_MS = 20 * 60_000;

/** The words the apps show, all from here: tafs cloud's catalog, in the approving request's language (words/*.ts). */
/**
 * The end of a connect step's answer when it worked by design and the taf's Card is next (approval.ts): Coach shows the
 * approval again for the Card alone, and the person reads tafs cloud's "Gmail is connected. Next, its Card." instead of a failure.
 */
export const CARD_NEXT = "its Card is next: show the approval again for its Card alone";

/**
 * How often, and how far apart, a draft still a draft is read again after a connect whose card carried it: an app may
 * confirm the Card in the same tap, just after its connect report, and KIFF issues it a moment later. Read too soon,
 * the Card that tap signed was answered "its Card is next", and the owner read "it didn't go through" (17 Dec).
 */
export const DRAFT_SETTLE = { tries: 2, ms: 1000 };

/** How a title line ends where a sentence follows it on the same line, in a language whose mark isn't ". ". */
const TITLE_END: Partial<Record<Lang, string>> = { ja: "。", "zh-Hant": "。", ur: "۔ ", th: " " };

export function approvalWords(lang: Lang = "en") {
  const w = wordsIn(lang);
  return {
    outOfDate: w.approval_out_of_date,
    wordsUnread: w.approval_words_unread,
    alreadyApproved: w.approval_already,
    nothingToApprove: w.approval_nothing_new,
    digestMismatch: w.approval_digest_mismatch,
    noGrant: w.approval_no_grant,
    lookNotConsented: w.approval_look_not_consented,
    removedTafsConnection: w.approval_removed_tafs_connection,
    otherTafsConnection: w.approval_other_tafs_connection,
    earlierConnection: w.approval_earlier_connection,
    cardsNotIssued: w.approval_cards_not_issued,
    connectedCardNext: w.approval_connected_card_next,
    otherAppFirst: w.approval_other_app_first,
    withItsCard: w.approval_with_its_card,
    draftIs: (status: string) => w.approval_draft_is(w.approval_status(status)),
    noDraft: w.approval_no_draft,
    cardsUnread: w.approval_cards_unread,
    handsOff: w.approval_hands_off,
    handsOffRefused: w.approval_hands_off_refused,
    uncovered: w.approval_uncovered,
    stray: w.approval_stray,
    itemsNotReady: w.approval_items_not_ready,
    itemCards: w.approval_item_cards,
    cardId: w.approval_card_id,
    browseActOpens: w.approval_browse_act_opens,
    opensUnneeded: w.approval_opens_unneeded,
    gateClosed: w.approval_gate_closed,
    listWithoutOne: w.approval_list_without_one,
    moneyLookups: w.approval_money_lookups,
    askRefused: w.approval_ask_refused,
    askRefusedRules: w.approval_ask_refused_rules,
    noCard: w.approval_no_card,
    registeredName: w.approval_registered_name,
    lifetimeCap: w.approval_lifetime_cap,
    lifetimeSum: w.approval_lifetime_sum,
    dayTotalTwice: w.approval_day_total_twice,
    countOnAmount: w.approval_count_on_amount,
    rulesOnExceed: w.approval_rules_on_exceed,
    rulesMissing: w.approval_rules_missing,
    toolUnjustified: w.approval_tool_unjustified,
    figureUnspoken: w.approval_figure_unspoken,
    readAsks: w.approval_read_asks,
    rulesUnpinned: w.approval_rules_unpinned,
    rulesFigures: w.approval_rules_figures,
    rulesLineFigure: w.approval_rules_line_figure,
    rulesUnsaid: w.approval_rules_unsaid,
    rulesGatesUnsaid: w.approval_rules_gates_unsaid,
    rulesKiffAsks: w.approval_rules_kiff_asks,
    rulesUnagreed: w.approval_rules_unagreed,
    rulesRequired: w.approval_rules_required,
    criticalKey: w.approval_critical_key,
    driveKey: w.approval_drive_key,
    windowClosed: w.approval_window_closed,
    signMissing: w.approval_sign_missing,
    signBoth: w.approval_sign_both,
    signInvalid: w.approval_sign_invalid,
    signViewOnly: w.approval_sign_view_only,
    signSession: w.approval_sign_session,
    signPasskey: w.approval_sign_passkey,
    signClock: w.approval_sign_clock,
    signTaken: w.approval_sign_taken,
    signUnchecked: w.approval_sign_unchecked,
    signInClosed: w.approval_sign_in_closed,
    noCode: w.approval_no_code,
    // What came back, in the owner's words, never planque's status: already signed in (its actions come next), or nothing opened.
    // A connection that takes no approval now, in the owner's words, never planque's status: signed in already, or past approving.
    notApprovable: (vendor: string, status: string) => (status === "listed" || status === "signed_in" ? w.approval_listed_already(vendor) : w.approval_not_approvable(vendor)),
    cameBack: (vendor: string, status: string) => (status === "signed_in" || status === "listed" ? w.approval_came_back_signed_in(vendor) : w.approval_came_back(vendor)),
    confirmFirst: w.approval_confirm_first,
    notConnected: (vendor: string) => w.approval_not_connected(vendor),
    failed: (why?: string) => w.approval_failed(why ?? w.approval_failed_default),
    // Setup's reads asked again and not approved while planque still waits on that re-ask: never
    // "Not connected", which is false here. The phone's why goes in without its own end mark, which the line gives.
    reaskNotApproved: (vendor: string, why?: string) => w.reask_not_approved(vendor, why?.replace(/[\s.。!?！？۔]+$/u, "") || undefined),
    // KIFF's record of a Card unread just now: nothing is said either way, and the person tries again.
    tafCardsUnread: w.cards_unread,
    // A title line: on the one line the apps show, it goes with its own next step, as the step card shows them.
    readsNotSetUp: (vendor: string) => `${w.step_reads_not_set_up(vendor)}${TITLE_END[lang] ?? ". "}${w.step_reads_next(vendor)}`,
    /** The first sentence alone, where Coach was already told to go on without those reads (reaskNothingOpensOnRead). */
    readsNotSetUpAlone: (vendor: string) => `${w.step_reads_not_set_up(vendor)}${TITLE_END[lang] ?? ". "}`.trimEnd(),
    reasonConnect: (vendor: string, taf?: string) => (taf ? w.approval_reason_connect(vendor, taf) : w.approval_reason_connect_unnamed(vendor)),
    reasonCard: (taf?: string) => (taf ? w.approval_reason_card(taf) : w.approval_reason_card_unnamed),
    // The fingerprint prompt says what the card said: the taf's name, never a door it may not have (a chat-only taf).
    reasonNoApp: (taf?: string) => (taf ? w.approval_no_app_title(taf) : w.approval_no_app_title_unnamed),
  };
}

/** The words in English: what a test or a caller without a request reads. */
export const WORDS = approvalWords("en");

/**
 * The approval words with every tool a note names read by its title, as the approval names it: planque's `title`, found
 * among the grants by KIFF's name or else the vendor's. A person never reads KIFF's name, such as "read_charge" (Setup Eval
 * run 9). Only the note changes: the answer Coach reads keeps KIFF's names, which it drafts with. A name no grant titles, a
 * title already, an app or a figure is said as it is.
 */
export function titledWords(lang: Lang | undefined, grants: ApprovalGrant[]): ReturnType<typeof approvalWords> {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const titles = new Map<string, string>();
  for (const key of ["name", "tool"] as const) {
    for (const g of grants) for (const t of g.request.tools ?? []) {
      const title = t.title?.trim();
      const name = fold(t[key]);
      if (title && name && !titles.has(name)) titles.set(name, title);
    }
  }
  const W = approvalWords(lang);
  if (!titles.size) return W;
  const titled = (v: unknown) => (typeof v === "string" ? titles.get(fold(v)) ?? v : v);
  return Object.fromEntries(Object.entries(W).map(([k, v]) => [k, typeof v === "function" ? (...a: unknown[]) => (v as (...a: unknown[]) => string)(...a.map(titled)) : v])) as typeof W;
}

export class ApprovalError extends Error {
  /** `code`, when set, is what the app acts on beside the words: critical_key_required, window_required. */
  constructor(readonly status: number, message: string, readonly code?: string) {
    super(message);
  }
}

const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const HEX64 = /^[0-9a-f]{64}$/;

const keyOf = (tenant: string, taf: string, component: string, ask: string) => `${tenant}#approval-ask#${taf}#${component}#${ask}`;

/** Where tafs cloud keeps that a grant is connected, for a later card that names it (docs/secure-connection.md). */
export const connectedKey = (tenant: string, grant: string) => `${tenant}#connected#${grant}`;

/** How long a connected grant's note is kept: a setup's later cards come within it. */
export const CONNECTED_KEPT_MS = 30 * 24 * 3600_000;

/** What a later card says of a connection already made: its vendor, and whether every tool is a read. */
export interface Connected { vendor: string; read_only: boolean }

/**
 * Notes that the connection server says this grant is connected, so a later card that names it says only that,
 * and never repeats the connection's text. Never fails what it rides on: a note not kept is a card as before.
 */
async function noteConnected(store: CoachStore, tenant: string, grant: ApprovalGrant, now: Date): Promise<void> {
  // Connected only: one signed in whose tools wait (`listed`), or one asking for more tools again (`pending`), still asks for
  // something, so a card for it shows what it asks, never "connected". Such a grant's note goes.
  if (grant.status !== "connected") {
    await store.remove(connectedKey(tenant, grant.id)).catch(() => undefined);
    return;
  }
  // The app as the approval card names it (planque's title, the app's name, its vendor), never its server's address: a
  // browser grant's server is its worker, and the note outlives the grant's words for 30 days.
  const note: Connected = { vendor: appLabel(grant), read_only: readsOnly(grant) };
  await store.put(connectedKey(tenant, grant.id), note, new Date(now.getTime() + CONNECTED_KEPT_MS)).catch(() => undefined);
}

/**
 * Rewrites the note of each grant read connected, so one kept before planque named a grant differently (a browser grant
 * by its worker's host, before it was named by its sites) takes the grant's words on its next read. Never fails a read.
 */
export async function refreshConnected(store: CoachStore, tenant: string, grants: ApprovalGrant[], now: Date): Promise<void> {
  await Promise.all(grants.filter((g) => g.status === "connected").map((g) => noteConnected(store, tenant, g, now).catch(() => undefined)));
}

/**
 * A grant's digest as tafs cloud recomputes it from planque's view, the phone's own check (Android
 * `PlanqueClient.digestCovers`, iOS the same): with no `digest_v`, the canonical JSON of the request alone; with
 * `digest_v` 2, of `{lang, request, text}` (planque's `digestV2`), which needs a language and the words as strings.
 * Undefined for any other `digest_v` (null and 1 among them: planque leaves it out for v1), or a v2 view without its
 * words: nothing matches it, and nothing falls back to v1.
 */
export function grantDigest(grant: Pick<ApprovalGrant, "digest_v" | "lang" | "text" | "request">): string | undefined {
  try {
    if (grant.digest_v === undefined) return sha256(grant.request);
    if (grant.digest_v !== 2 || typeof grant.lang !== "string" || grant.lang === "" || typeof grant.text !== "string") return undefined;
    return sha256({ lang: grant.lang, request: grant.request, text: grant.text });
  } catch {
    return undefined; // an unreadable request never matches
  }
}

/**
 * planque's grant statuses that are a live connection, asked or held (planque's records.go): any other, one planque adds
 * later among them, is never live here, so nothing is named over it.
 */
const LIVE_GRANT = new Set(["pending", "approved", "signed_in", "connected", "connecting", "listed", "needs_reconnect"]);

/**
 * The grant an approval card that names a draft and no grant is for, when it's a taf with an app: the one live grant
 * planque holds for the draft's agent (`agent`, KIFF's, never Coach's word). Coach shows a Card's approval with its grant
 * and its draft; one shown with the draft alone reads, to the apps, as a taf with no app, and a taf with a Card and an app
 * can never be signed that way, so the card stayed unreadable. Undefined with no agent, or none or more than one live
 * grant for it: nothing is named, and the card stays as it was.
 */
export function cardGrantOf(agent: string | undefined, grants: ApprovalGrant[]): string | undefined {
  if (!agent) return undefined;
  const live = grants.filter((g) => g.request?.agent === agent && LIVE_GRANT.has(g.status));
  return live.length === 1 ? live[0]!.id : undefined;
}

/** The grants planque shows this phone, read with the proof the phone signed and tafs cloud forwards unchanged. */
export async function readGrants(base: string, tenant: string, proof: string, net: Fetch): Promise<ApprovalGrant[]> {
  if (!proof || proof.length > 4096) throw new ApprovalError(503, "Connect this device to read its connected apps");
  let res: Response;
  try {
    // Never followed: a redirect would carry the phone's signature to wherever planque's answer pointed.
    res = await net(`${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/grants`, { headers: { accept: "application/json", "Planque-Device-Signature": proof }, redirect: "manual" });
  } catch {
    throw new ApprovalError(502, "Connected apps could not be read; try again");
  }
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) throw new ApprovalError(502, "Connected apps could not be read (planque redirected); try again");
  if (!res.ok) throw new ApprovalError(502, `Connected apps could not be read (planque answered ${res.status}); try again`);
  const out = (await res.json().catch(() => ({}))) as { grants?: unknown };
  if (!Array.isArray(out.grants)) throw new ApprovalError(502, "Connected apps returned an unreadable list");
  return out.grants.filter((g): g is ApprovalGrant => !!g && typeof g === "object" && typeof (g as ApprovalGrant).id === "string" && typeof (g as ApprovalGrant).status === "string" && !!(g as ApprovalGrant).request);
}

/** The vendor as the owner knows it: planque's name for it, else its server. */
/** The same taf's other live connections: a Card may cover their tools too (two apps, one Card). */
function sameTafOf(grant: ApprovalGrant, grants: ApprovalGrant[]): ApprovalGrant[] {
  return grants.filter((g) => g.id !== grant.id && g.request.agent && g.request.agent === grant.request.agent && !["failed", "disconnected", "revoked"].includes(g.status));
}

/** What Coach hears of an app whose tools still wait, once a Card covering them is issued: which app, by name and grant. */
function waitsLine(w: WaitingApp): string {
  return `${w.name}'s tools (grant ${w.grant}) still wait for their own approval: show ${w.name}'s approval, as its own connection`;
}

function vendorOf(g: ApprovalGrant): string {
  return g.vendor || g.request.server || "the vendor";
}

/**
 * The taf's name for the phone's signing prompt: tafs cloud's taf by that agent first; then, for a taf still
 * being set up and not listed yet, the names it was given (planque's `agent_name`, a draft's label). Never the agent id.
 */
async function nameOf(ctx: DecideContext, agent: string | undefined, ...given: Array<string | undefined>): Promise<string | undefined> {
  const name = await ctx.tafName?.(agent).catch(() => undefined);
  return [name, ...given].map((n) => (typeof n === "string" ? n.trim() : "")).find((n) => n !== "") || undefined;
}

/**
 * The app as the owner knows it ("Stripe" for mcp.stripe.com), for the phone's signing prompt: its server's name, else
 * the grant's vendor. A managed app's server is the sign-in partner's, never the app: its name is the grant's vendor
 * ("Gmail"), as planque keeps it, so the partner's name never reaches the prompt.
 */
function appNameOf(g: ApprovalGrant): string {
  if (g.request.kind === "connector") return typeof g.vendor === "string" ? g.vendor.trim() : "";
  const server = typeof g.request.server === "string" ? g.request.server.trim() : "";
  return vendorName(server) || (server && !server.includes("://") ? vendorName(`https://${server}/`) : "") || g.vendor || "";
}

/** A grant that can be approved and signed in: new, or one its vendor signed out. */
const APPROVABLE = new Set(["pending", "approved", "signed_in", "needs_reconnect"]);

/** Reads what the phone sends with Approve, refusing what isn't an ask. */
export function askOf(body: Record<string, unknown>): ApprovalAsk {
  const grant = typeof body.grant === "string" ? body.grant.trim() : "";
  const str = (v: unknown) => (typeof v === "string" && v.length <= 256 ? v : undefined);
  // A taf with no app: no grant, only the draft of its agent with no Card, and the version the card showed.
  if (body.grant === undefined && str(body.draft) && str(body.shown_draft)) {
    return { grant: "", draft: str(body.draft), shown_draft: str(body.shown_draft) };
  }
  if (!ID.test(grant)) throw new ApprovalError(400, "send the card's grant");
  const words = body.words && typeof body.words === "object" ? (body.words as Record<string, unknown>) : undefined;
  const ask: ApprovalAsk = { grant };
  if (str(body.shown_digest)) ask.shown_digest = str(body.shown_digest);
  if (str(body.draft)) ask.draft = str(body.draft);
  if (str(body.shown_draft)) ask.shown_draft = str(body.shown_draft);
  if (words && HEX64.test(String(words.profile_sha256)) && HEX64.test(String(words.words_sha256))) {
    ask.words = { profile_sha256: String(words.profile_sha256), words_sha256: String(words.words_sha256) };
    if (words.words_lang !== undefined) {
      if (typeof words.words_lang !== "string" || !WORDS_LANG.test(words.words_lang)) {
        throw new ApprovalError(400, "words.words_lang is the language tag inside KIFF's words (fr, pt-BR), or absent for English");
      }
      ask.words.words_lang = words.words_lang;
    }
  }
  if (Array.isArray(body.can)) ask.can = body.can.filter((x): x is string => typeof x === "string" && x.length <= 32).slice(0, 8);
  return ask;
}

/**
 * The draft's Cards against the rules the owner agreed in the conversation (rules.ts). With no conversation to read (a
 * caller that draws no card), nothing to check. A conversation that can't be read isn't checked on trust: read again.
 * With no rules shown, a draft is refused (`rules_required`): what happens past each limit is the owner's to agree.
 */
async function rulesChecked(grant: ApprovalGrant, others: ApprovalGrant[], cards: unknown[], ctx: DecideContext): Promise<Decision & { code?: string } | undefined> {
  if (!ctx.rulesAgreement) return undefined;
  const W = titledWords(ctx.lang, [grant, ...others]);
  let agreement: RulesAgreement | undefined;
  try {
    agreement = await ctx.rulesAgreement();
  } catch {
    agreement = undefined;
  }
  if (!agreement) return { outcome: "read_again", note: W.cardsUnread, code: "rules_unread" };
  if (agreement.state === "none") {
    return { outcome: "answered", answer: `failed: no rules the owner agreed are in this conversation, so what happens past each limit isn't theirs. Show the rules as a notice with rules [{tool, over}] and a confirm with agrees naming it, and draft once the owner tapped agree.`, note: W.rulesRequired, code: "rules_required" };
  }
  if (agreement.state === "unagreed") {
    return { outcome: "answered", answer: unagreedAnswer(agreement.notice), note: W.rulesUnagreed, code: "rules_unagreed" };
  }
  // KIFF's own count is a guard, never drawn as a count the owner set (the 14 Dec ruling): a notice whose words write
  // it as a figure isn't signed, whatever skill wrote it (the desk account's replay, 15 Dec, draft-the-card@83).
  const guarded = guardCountWritten(agreement.kiffsCountSaid ?? [], readsCountDropped(agreement.rules, [grant, ...others]));
  if (guarded !== undefined) {
    const tool = agreement.rules[0]?.tool ?? "";
    return { outcome: "answered", answer: `failed: the rules notice the owner agreed writes KIFF's own count ("${guarded}") as if it were a limit they set. KIFF's count is a guard, never shown as a count: a rule's line says "KIFF adds it", with no figure, and states only the owner's own limits. Show the rules again with that line written so, every other line as it was, and draft once they tap agree.`, note: W.rulesFigures(tool), code: "rules_guard_count" };
  }
  // A checkout pay's limit is its Card's purchase rule: a line saying it's kept in the instructions or by the connection
  // is a promise nothing keeps (30 Nov, a test purchase), refused before the connection's pins are read.
  const payLine = agreement.payLineOff;
  if (payLine?.address) {
    return { outcome: "answered", answer: `failed: "${payLine.tool}" delivers only to the address in its rules, and the notice the owner agreed doesn't write it as given: its ${payLine.address.field}, "${payLine.address.value}", isn't in the words. The owner agrees to where purchases go by what they read. Show the rules again with a Card line naming "${payLine.tool}" that writes the address as deliver_to has it (line1, postal_code and city, and name, line2 and region when given), every other line unchanged, and draft once the owner taps agree. ${MONEY_NEVER_CANT}`, note: W.rulesFigures(payLine.tool), code: "pay_address_unwritten" };
  }
  if (payLine) {
    const said = payLine.kept
      ? `say "${payLine.text}" is kept ${payLine.kept === "instructions" ? "in its instructions" : "by the connection"}`
      : `say "${payLine.text}", but ${payLine.figure} isn't a limit in "${payLine.tool}"'s rules, so its purchase rule wouldn't hold it`;
    return { outcome: "answered", answer: `failed: the rules the owner agreed ${said}. "${payLine.tool}" pays a checkout: its limits are its Card's purchase rule, which KIFF holds, drafted from its rules: never its instructions or the connection. Show the rules again with that line kept on the Card (kept "card", no ending), and its figure in "${payLine.tool}"'s rules as a limit (each purchase: sum(amount), call; a day's amount: sum(amount), calendar_day; a day's purchases: count, calendar_day; an hour's: count, rolling_1h; each over refuse), every other line unchanged, and draft once the owner taps agree. ${MONEY_NEVER_CANT}`, note: W.rulesFigures(payLine.tool), code: "pay_line_kept" };
  }
  // Every figure a Card line states is one its rules carry (work#1319 §4 (b)): the owner agrees to the words, and the
  // Cards hold the fields, so a figure only the words give would be agreed and held by nothing.
  // A draft carrying the item Cards holds their daily counts, which the notice says as tafs cloud's ("up to 500 a day",
  // draft-the-card), never the owner's: the figures are read again with those held (19 Dec: every such draft was refused
  // for its 500). A draft without them is held to the rules alone.
  const itemCounts = hasItemCards(cards) ? ITEM_CARDS.map((c) => c.limit) : [];
  const figureLine = itemCounts.length && agreement.figureLineOff && agreement.body
    ? figureLineOffOf(agreement.body, agreement.rules, { counts: itemCounts, tools: ITEM_ACTIONS })
    : agreement.figureLineOff;
  if (figureLine) {
    const whose = figureLine.tool ? `"${figureLine.tool}"'s rules` : "any of the rules";
    return { outcome: "answered", answer: `failed: the rules the owner agreed say "${figureLine.text}", but ${figureLine.figure} isn't a limit in ${whose}, so no Card would hold it. The owner agrees to what they read, and the Cards hold the rules' limits alone. Show the rules again with that figure as a limit in the rules of the tool it's for, or the line without it, every other line as it was, and draft once the owner taps agree.`, note: W.rulesLineFigure(figureLine.figure), code: "rules_line_figure" };
  }
  // A line the owner agreed as kept by the connection must be: each tool it names is pinned in its grant, or nothing is
  // signed, and Coach hears which tool, before any signing request reaches the owner.
  const unpinned = unpinnedConnection([grant, ...others], agreement.connection);
  if (unpinned) {
    return { outcome: "answered", answer: `failed: the rules the owner agreed say the connection keeps "${unpinned.line}"${unpinned.tool ? ` for "${unpinned.tool}"` : ""}, but ${unpinned.tool ? `the connection doesn't pin "${unpinned.tool}"` : "the line names no tool"}. Pin it in the connection's request, or show the rules again with that line kept in its instructions, then draft it again.`, note: W.rulesUnpinned(unpinned.title), code: "rules_unpinned" };
  }
  // A checkout pay's limits are its purchase rule, as the owner agreed them: never a sum on it, a count of its calls, or a
  // limit moved into the taf's instructions (30 Nov, a test purchase).
  const pay = payRulesOff([grant, ...others], cards, agreement.rules);
  if (pay) return payAnswer(pay, W);
  // KIFF's own count on a read tool is KIFF's, whatever over Coach gave it (readsCountDropped).
  const rules = readsCountDropped(agreement.rules, [grant, ...others]);
  // A figure that lets calls run unasked, or lets more through, is the owner's own number, in their own words: never one
  // of Coach's, however its rules, Cards and notice agree (bench 16, 20 Dec: "200 a day" on the browser's reads). Answered
  // first, before any check that compares the Cards with the rules (bench 09, 21 Dec: the Cards were told to carry the
  // same figure this refuses, so no redraft could pass). A taf improved in force keeps its setup's figures.
  const improvingFigures = ctx.improving ? await ctx.improving().catch(() => false) : false;
  const unspoken = improvingFigures ? [] : await figuresUnspokenOf(rules, agreement.ownerWrote ?? [], [grant, ...others], ctx);
  if (unspoken.length > 0) {
    console.log(`approval rules: figures the owner never wrote: ${unspoken.map((u) => `${u.tool} ${u.figure}`).join("; ")}`);
    // The person reads the tool as the connection titles it, the rule's name where none does.
    const named = (tool: string) => [grant, ...others].flatMap((g) => g.request.tools ?? [])
      .find((t) => [t.tool, t.name].some((n) => typeof n === "string" && n.trim().toLowerCase() === tool.trim().toLowerCase()))?.title || tool;
    return { outcome: "answered", answer: FIGURE_UNSPOKEN(unspoken), note: W.figureUnspoken(named(unspoken[0]!.tool)), code: "rules_figure_unspoken" };
  }
  const off = rulesMismatch([grant, ...others], cards, rules);
  if (!off) {
    // At setup, each tool the draft covers is one the owner's own words need, and its rule's line quotes them: Coach
    // justifies each tool (bench 06, 20 Dec, granted a list of charges the brief never asked for). Only the quote is
    // checked: whether the words need the tool is Coach's to judge. A taf improved in force keeps its setup's brief. The
    // rules as agreed, a read's whose only figure was KIFF's count too: its line is what the owner read.
    const improving = ctx.improving ? await ctx.improving().catch(() => false) : false;
    const unjustified = improving ? undefined : toolUnjustified([grant, ...others], cards, agreement.rules, agreement.ownerWrote ?? [], agreement.lines ?? [], readsOf(await gatewayConnections(ctx.token, ctx.fetch, ctx.kiffGateway).catch(() => undefined)));
    if (unjustified) return { outcome: "answered", answer: TOOL_UNJUSTIFIED(unjustified.tool, unjustified.rule !== undefined), note: W.toolUnjustified(unjustified.tool), code: "tool_unjustified" };
    // A plain read goes ahead: drafted to ask the owner, it's refused (bench 01, 20 Dec: the charges list re-agreed as
    // asking). A money lookup asks anyway, by KIFF's class (readAsksUnquoted).
    const readAsks = improving ? undefined : readAsksUnquoted([grant, ...others], cards, agreement.rules, await servedClasses(ctx));
    if (readAsks) return { outcome: "answered", answer: READ_ASKS(readAsks.tool), note: W.readAsks(readAsks.tool), code: "rules_read_asks" };
    // A read the owner agreed asks them each time must be one KIFF asks for: its gate on the draft says so, or the owner
    // signs a Card that runs it unasked (a Setup Eval, 18 Dec, "signs what was agreed": the charge read's gate "none").
    // Money stays closed until the owner opens it with an amount: a figureless rule never signs a Card opening money,
    // checked before any figure to drop, so no refusal's words lead to a draft that opens it bare.
    const closed = moneyUnopened([grant, ...others], cards, rules);
    if (closed) return { outcome: "answered", answer: MONEY_UNOPENED(closed.tool, closed.action), note: W.rulesFigures(closed.tool), code: "rules_money_unopened" };
    const unheld = askUnheld([grant, ...others], cards, rules);
    if (unheld) return { outcome: "answered", answer: ASK_UNHELD(unheld.tool, unheld.action, unheld.gate), note: W.rulesOnExceed(unheld.tool), code: "rules_ask_unheld" };
    // A grant KIFF closes (every call refused) where the agreed rule runs or asks: a refusal the owner never agreed (bench 14, 19).
    const shut = gateClosedOff([grant, ...others], cards, rules);
    if (shut) return { outcome: "answered", answer: GATE_CLOSED(shut.tool, shut.action), note: W.gateClosed(shut.tool), code: "gate_closed" };
    // A limit the owner never agreed, in any window, is never signed (Eval 43927756622: an hour's €50 held, beside the
    // agreed €5 a refund held and €50 a day refused). Coach hears the one figure to drop, and to change nothing else.
    const extra = rulesUnnamedFigures([grant, ...others], cards, rules)[0];
    if (extra) {
      const per = (extra.window === "call" ? "each call" : extra.window ? `per ${extra.window}` : "with no window") + (extra.per ? ` for each ${extra.per}` : "");
      return { outcome: "answered", answer: `failed: the draft gives "${extra.tool}" a limit the owner never agreed: ${extra.limit} on ${extra.quantity}, ${per}. The rules they agreed name every limit it has, and a Card carries those alone: no other ceiling, total or count, even as a safety margin. Draft it again without that one, and change nothing else: no new limit, Card or tool in its place.`, note: W.rulesFigures(extra.tool), code: "rules_unagreed_figure" };
    }
    // A figure the notice's words don't say was never agreed: the owner agrees to what they read (Eval 44765665210,
    // invoices-3: "a draft invoice for each one", and the Card held 10 a day and 1 per order). The Cards stay as drafted.
    const unsaid = rulesUnsaid(rules, agreement.text);
    if (unsaid.length > 0) {
      console.log(`approval rules: figures the notice's words don't say: ${unsaid.join("; ")}`);
      return { outcome: "answered", answer: `failed: the rules notice "${agreement.notice}" the owner agreed doesn't say every limit its rules give, so the owner never read them: ${unsaid.join("; ")}. Show the rules again as a new notice with its confirm, one line per limit with its figure in digits as the Card holds it ("up to 10 a day", "1 per order, ever", "€5 each"), in the owner's language; once they tap agree, draft again with the same Cards, changing nothing in the draft.`, note: W.rulesUnsaid, code: "rules_unsaid" };
    }
    // Each rule's gate, said in the agreed notice's own words exactly as tafs cloud words it from the rule's data and KIFF's
    // class (rules.ts gatesUnsaid): what the owner agreed must say what every call will do, or a Card would hold a gate they
    // never read (Setup Eval runs 22 and 23). Checked here, where Coach hears the answer and no Card is signed yet, whatever
    // showed the notice: Coach shows the rules again with the lines as given, and the owner agrees again.
    const ungated = await gatesUnsaidOf(agreement, [grant, ...others], cards, ctx);
    // KIFF's classes couldn't be read, so whether a read asks can't be told: read again, never approve on a guess.
    if (ungated === undefined) return { outcome: "read_again", note: W.cardsUnread, code: "gates_unread" };
    if (ungated.kiff.length > 0) {
      console.log(`approval rules: rules that ask less than KIFF does: ${ungated.kiff.length}`);
      return { outcome: "answered", answer: `failed: KIFF asks the owner before each use of ${ungated.kiff.map((t) => `"${t}"`).join(", ")}, and the rules the owner agreed don't say so. Give each its rule {tool, over: "ask"} with no figure, show the rules again as a new notice with its confirm, and draft once they tap agree.`, note: W.rulesKiffAsks, code: "rules_kiff_asks" };
    }
    if (ungated.unsaid.length > 0) {
      console.log(`approval rules: gates the notice's words don't say: ${ungated.unsaid.length}`);
      return { outcome: "answered", answer: `failed: the rules notice "${agreement.notice}" the owner agreed doesn't say what each rule does with a call, so the owner never read it. tafs cloud says each rule's gate from its data. Show the rules again as a new notice with its confirm, its text holding each of these lines word for word: ${ungated.unsaid.map((l) => `"${l}"`).join(" ")} Change no rule, then draft it again once the owner agrees.`, note: W.rulesGatesUnsaid, code: "rules_gates_unsaid" };
    }
    return undefined;
  }
  if (off.kind === "missing") {
    return { outcome: "answered", answer: `failed: the rules the owner agreed say nothing of "${off.tool}", a write the draft covers, so what happens past its limit was never agreed. Show the rules again with "${off.tool}" in them, then draft it again.`, note: W.rulesMissing(off.tool), code: "rules_missing" };
  }
  if (off.kind === "mixed") {
    return { outcome: "answered", answer: `failed: the rules the owner agreed ask past one of "${off.tool}"'s limits and refuse past another, and the draft puts both on one Card, which has one on_exceed. Draft it again with each on its own Card: on_exceed "owner" on the one whose limit asks, "refuse" on the one whose limit refuses.`, note: W.rulesOnExceed(ruleTitle(agreement.body, off.rule) ?? off.tool), code: "rules_on_exceed" };
  }
  if (off.kind === "figure") {
    const each = off.per ? `a total for each ${off.per}, per ${off.window}` : off.window === "call" ? "each call" : "a day's total";
    const where = off.per ? `an aggregate {quantity: "${off.quantity}", window: "${off.window}", per: "${off.per}", limit: ${off.agreed}}`
      : off.window === "call" ? `per_action_max {quantity: "${off.quantity}", max: ${off.agreed}} on its grant` : `an aggregate {quantity: "${off.quantity}", window: "calendar_day", limit: ${off.agreed}} with no per`;
    const has = off.drafted === undefined ? "no Card covering it has that figure" : `a Card covering it has ${off.drafted}`;
    return { outcome: "answered", answer: `failed: the rules the owner agreed give "${off.tool}" ${off.agreed} as ${each} on ${off.quantity}, and ${has}. Draft it again with ${where}, and no other figure for it on any Card.`, note: W.rulesFigures(ruleTitle(agreement.body, off.rule) ?? off.tool), code: "rules_figures" };
  }
  const said = off.over === "ask" ? "asks them past its limit" : "refuses past its limit";
  const want = off.over === "ask" ? "owner" : "refuse";
  return { outcome: "answered", answer: `failed: the rules the owner agreed say "${off.tool}" ${said}, and the draft's Card for it has on_exceed "${off.onExceed}". Draft it again with on_exceed "${want}" on that Card.`, note: W.rulesOnExceed(ruleTitle(agreement.body, off.rule) ?? off.tool), code: "rules_on_exceed" };
}

/**
 * The gate lines the agreed rules notice's text lacks (rules.ts gatesUnsaid), in the notice's own language (its `lang`, else
 * the approving request's), with the tools KIFF asks for every call: a read KIFF classes money (its served class, or a
 * Card's `tool_class`) and a browser's fill and click. Each tool by planque's name, as the rules name it (its KIFF name less
 * its grant's suffix). None for a notice the agreement doesn't carry.
 */
async function gatesUnsaidOf(agreement: { body?: Record<string, unknown>; text?: string; account?: string }, grants: readonly ApprovalGrant[], cards: readonly unknown[], ctx: DecideContext): Promise<{ kiff: string[]; unsaid: string[] } | undefined> {
  // No notice as stored to read: nothing can be told, so nothing is signed (read again).
  const notice = agreement.body;
  if (!notice) return undefined;
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  // The language the record's gate lines were written in (agreed-text.ts gateLang): the notice's own, else the account's, as
  // recorded; the request's only where neither is known.
  const given = fold(notice.lang);
  const kept = fold(agreement.account);
  const known = (l: string) => (LANGUAGES as readonly string[]).includes(l);
  const lang: Lang = known(given) ? (given as Lang) : known(kept) ? (kept as Lang) : (ctx.lang ?? "en");
  // The rules as the other checks read them: a read whose only figure is KIFF's own count goes ahead (readsCountDropped).
  const rules = readsCountDropped(rulesOf(notice) ?? [], grants);
  // KIFF's served classes, read once. A read that fails is never taken as "no class": a read KIFF classes money would then be
  // said to go ahead. With a read-only tool whose class no Card gives, unread classes mean the gates can't be told (undefined).
  const listed = await gatewayConnections(ctx.token, ctx.fetch, ctx.kiffGateway).catch(() => undefined);
  const classes = classesOf(listed);
  // What the draft's Cards say of each tool, by KIFF name: its class (`tool_class`), and whether KIFF gates it to ask.
  const carded = new Map<string, { cls?: string; asks: boolean }>();
  for (const c of cards) {
    for (const g of ((c as { grants?: unknown }).grants ?? []) as Array<{ action?: unknown; tool_class?: unknown; gate?: unknown; gate_else?: unknown }>) {
      if (typeof g?.action !== "string") continue;
      const had = carded.get(fold(g.action)) ?? { asks: false };
      // "money" on any Card wins: a Card that says less can never take a tool out of the asked set.
      const cls = had.cls === "money" ? "money" : typeof g.tool_class === "string" ? fold(g.tool_class) : had.cls;
      carded.set(fold(g.action), { cls, asks: had.asks || fold(g.gate) === "asks" || fold(g.gate_else) === "asks" });
    }
  }
  // Each tool KIFF asks for every call, as the rule that covers it names it (ruleOf, as the other checks map a numbered or
  // job-named tool): a read KIFF classes money, a read KIFF's draft gates "asks", a write KIFF's draft gates "asks" whose rule
  // has no figure of the owner's, or a browser's fill and click.
  const asks = new Set<string>();
  for (const g of grants) {
    const suffix = grantSuffix(g.id);
    for (const t of g.request.tools ?? []) {
      const rule = ruleOf(t, suffix, rules);
      if (!rule) continue;
      const kiff = fold(t.name || t.tool);
      const card = carded.get(kiff);
      // With KIFF's list unread, only a Card that proves the ask (money, or KIFF's gate "asks") decides; any other class on a
      // Card can't prove KIFF won't ask, so the gates can't be told.
      if (t.read_only === true && !listed && !(card?.cls === "money" || card?.asks)) return undefined;
      const money = t.read_only === true && (fold(classes.get(kiff)) === "money" || card?.cls === "money");
      // KIFF's gate "asks" on a read is an ask on every call (as rules_ask_unheld reads it); on a write with figures it's what
      // happens past them, which the rule's own gates say. On a write the owner gave no figure (none, or KIFF's own count
      // alone: no limits once read), nothing of theirs opens it, so KIFF's gate "asks" is an ask on every call too: a delete,
      // an unreviewed send. Bench 11 and 19, 20 Dec: such a rule is "held with KIFF's count alone", which goes ahead only
      // where KIFF doesn't gate the tool (a draft, a label).
      const figureless = !(rule.limits ?? []).length;
      if (money || (card?.asks && (t.read_only === true || figureless)) || /^browse_act(_[a-z0-9]+)?$/.test(kiff)) asks.add(fold(rule.tool));
    }
  }
  // A tool KIFF asks for on every call whose agreed rule doesn't ask each call: the notice would promise less asking than KIFF
  // does, so it's refused by its data (rules_kiff_asks), never said over by tafs cloud's words.
  const kiff = rules.filter((r) => asks.has(fold(r.tool)) && !gatesOf(r).some((g: { gate: string }) => g.gate === "gate_ask_each")).map((r) => r.tool);
  // The words, from the data alone, as every reader is served them (agreed-text.ts): moot once the record is the served text.
  const text = typeof (agreement as { text?: unknown }).text === "string" ? (agreement as { text: string }).text : notice.text;
  return { kiff, unsaid: gatesUnsaid({ ...notice, text }, wordsIn(lang), (m, u) => money(m, u, lang)) };
}

export interface DecideContext {
  /** The tafs this person may hand a new taf's result to (handler.ts handOffTafs), by id with the name its line draws. */
  handOffTafs?: () => Promise<Array<{ id: string; name: string }>>;
  /** Waits between reads of a draft KIFF may be issuing (tests pass one that doesn't wait). */
  sleep?: (ms: number) => Promise<void>;
  /** The Cards built at an approval from its brief: cardsFor, unless a test injects a builder whose set the checks refuse. */
  buildCards?: typeof cardsFor;
  /**
   * Whether the account's picture yes holds (consent.ts accountPicturesYes): a browser connection that asks to send the
   * AI pictures of websites (planque's `look`) is approved only then. Unset, or a read that fails, reads as no.
   */
  pictures?: () => Promise<boolean>;
  /**
   * Whether the account's item tools are ready for this draft's agent (itemToolsPlan on tafs cloud's own
   * read of KIFF's connections clean, and the agent a live taf's, never Coach's): a draft's item Cards are signed only
   * then. Unset, or a read that fails, reads as not ready.
   */
  itemsReady?: (agent: string) => Promise<boolean>;
  tenant: string;
  taf: string;
  component: string;
  token: string;
  proof: string;
  store: CoachStore;
  planqueBase: string;
  kiffBase?: string;
  /** KIFF's gateway, for its connection list's classes (servedClasses); its default where unset. */
  kiffGateway?: string;
  fetch: Fetch;
  now: Date;
  newID: () => string;
  /** The approving request's language (its Accept-Language): the notes and the reasons in an answer are in it. */
  lang?: Lang;
  /** A taf's name by its KIFF agent, as its owner reads it: what the phone's signing prompt names, never the agent id. */
  tafName?: (agent?: string) => Promise<string | undefined>;
  /**
   * Whether an agent is a removed taf's (connections.ts `removedAgent`): archived in KIFF, or the other form of an
   * archived agent's name, and no live taf runs as it. Unset, it says no. **A read that fails must throw, never answer
   * false:** the callers (removedOrUnread) take a throw as unread and answer read_again, so nothing is signed until it reads.
   * A wiring that catches inside would bring back the fail-open.
   */
  removedAgent?: (agent: string, askedOn?: string) => Promise<boolean>;
  /**
   * The Coach conversation the approval card is in. Once a connection's Card is approved in a conversation, no other
   * draft over it is approved in that conversation (approvedDraftKey): Coach never re-drafts after the owner signed.
   */
  session?: string;
  /**
   * When the conversation the card is in began (its session's start, from kiff/agents): a grant asked before it is a
   * half-made connection from an earlier conversation, resumed here only as `resumedRefusal` allows. Unset, no grant is
   * read as resumed (a caller with no conversation); a read that fails is read again, never trusted.
   */
  sessionStarted?: () => Promise<string | undefined>;
  /**
   * Whether this conversation's own connection request answered with the grant (`askedInSession`): within the clocks'
   * margin, a grant this conversation asked for is its own, not an earlier one. Unset, none is.
   */
  askedHere?: (grant: string) => Promise<boolean>;
  /**
   * Whether this conversation added tools to the grant (Coach's planque `tools` on it, answered without an error): a grant
   * first made in an earlier chat that this one added to is this one's own addition, never "started in an earlier chat".
   */
  addedHere?: (grant: string) => Promise<boolean>;
  /**
   * The rules the owner agreed in the conversation the card is in (rules.ts), read when a draft is checked. Unset, the
   * draft isn't checked against rules (a caller that draws no card); a read that fails is read again, never trusted.
   */
  rulesAgreement?: () => Promise<RulesAgreement>;
  /**
   * The delivery address the person agreed a notice's pay delivers to, as its served text wrote it, kept at their Agree
   * (handler.ts textAgreeOff): "" where it wrote none, undefined where no Agree was kept (a notice served before, or none).
   */
  agreedAddress?: (notice: string) => Promise<string | undefined>;
  /** Whether tafs cloud opened this conversation to improve a taf in force (its own record, never a message's words). */
  improving?: () => Promise<boolean>;
}

/** Where the Card a conversation approved for a connection is noted: one draft per connection, per conversation. */
export const approvedDraftKey = (tenant: string, taf: string, session: string, grant: string) => `${tenant}#approved-draft#${taf}#${session}#${grant}`;

/**
 * A draft over a connection whose Card this conversation approved already, as another draft: refused, never signed.
 * Coach found something wrong after the owner signed (a rule pointed at the wrong tool): it says what and stops, and
 * the Card changes later, as a version, never as a second draft in the same set-up (doubled Cards, another approval,
 * and a taf that never starts). The same draft again is the approval it was.
 */
async function redraftRefusal(ask: ApprovalAsk, vendor: string, ctx: DecideContext): Promise<Decision | undefined> {
  if (!ask.draft || !ctx.session) return undefined;
  const noted = (await ctx.store.get(approvedDraftKey(ctx.tenant, ctx.taf, ctx.session, ask.grant))) as { draft?: string } | undefined;
  if (!noted?.draft || noted.draft === ask.draft) return undefined;
  const W = approvalWords(ctx.lang);
  return { outcome: "answered", note: W.alreadyApproved, code: "approved_earlier",
    answer: `failed: ${vendor}'s Card was approved earlier in this conversation (draft ${noted.draft}), so no second draft over it is approved here. If something in it is wrong, tell the owner what, plainly, and stop: it changes later as a new version. Otherwise hand the taf over with the draft they approved.` };
}

/** Whether an agent is a removed taf's; undefined when that can't be read (never "not removed" on a failed read). */
async function removedOrUnread(ctx: DecideContext, agent: string, askedOn?: string): Promise<boolean | undefined> {
  if (!ctx.removedAgent) return false;
  try {
    return await ctx.removedAgent(agent, askedOn);
  } catch {
    return undefined;
  }
}

/**
 * An approval that would sign over the wrong agent is refused before anything is signed: a grant asked for a taf
 * that was removed (its connection still held), or a Card drafted for another agent than the grant's. 14 Nov: one
 * fingerprint signed a removed taf's Gmail connection with a new taf's Card, and the new taf ran as the removed one.
 * Coach hears what to do instead: connect the app for this taf, reusing the sign-in on a new request.
 */
async function agentRefusal(ask: ApprovalAsk, grant: ApprovalGrant, vendor: string, ctx: DecideContext): Promise<Decision | undefined> {
  const W = approvalWords(ctx.lang);
  const agent = typeof grant.request.agent === "string" ? grant.request.agent : "";
  const askedOn = typeof (grant.request as { created_at?: unknown }).created_at === "string" ? (grant.request as { created_at: string }).created_at : undefined;
  // A read of the archived agents that fails is never "not removed": nothing is signed until it reads.
  const removed = agent ? await removedOrUnread(ctx, agent, askedOn) : false;
  if (removed === undefined) return { outcome: "read_again", note: W.cardsUnread, code: "removed_unread" };
  if (removed) {
    return { outcome: "answered", note: W.removedTafsConnection(vendor), code: "removed_taf",
      answer: `failed: this ${vendor} connection was asked for a taf that was removed, so it can't be approved for another; request ${vendor} again for this taf (reuse its sign-in with a new request), never this grant` };
  }
  if (ask.draft && agent) {
    // A draft that can't be read is never "the same taf": nothing is signed until it reads (a later read of the Cards
    // doesn't compare the agent again).
    let draft: Awaited<ReturnType<typeof draftInfo>>;
    try {
      draft = await draftInfo(ctx.token, ask.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now);
    } catch {
      return { outcome: "read_again", note: W.cardsUnread, code: "draft_unread" };
    }
    if (draft?.agent && draft.agent !== agent) {
      return { outcome: "answered", note: W.otherTafsConnection(vendor), code: "other_taf",
        answer: `failed: the Card draft is for another taf than this ${vendor} connection's; show an approval with this taf's own grant and its draft` };
    }
  }
  return undefined;
}

/** How long a half-made connection from an earlier conversation can be resumed: planque ends one after this anyway. */
export const RESUME_WITHIN_MS = 7 * 24 * 3600_000;

/**
 * planque's and kiff/agents' clocks differ: a grant asked up to this long after the conversation began is still read as
 * an earlier one, unless this conversation's own connection request answered with it (`askedHere`).
 */
export const RESUME_CLOCK_MARGIN_MS = 10_000;

/**
 * Whether a conversation's events hold its own connection request (Coach's `planque` call with `action: "request"`)
 * answered with the grant: the request's result names its id, as a whole token (`g_1` never matches `g_12`).
 */
export function askedInSession(events: ReadonlyArray<{ kind: string; body: unknown }>, grant: string): boolean {
  if (!grant) return false;
  const named = new RegExp(`(^|[^A-Za-z0-9_.:-])${grant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_.:-])`);
  const requests = new Set<string>();
  for (const e of events) {
    const b = (e.body ?? {}) as { tool?: unknown; input?: unknown; call_id?: unknown; text?: unknown; is_error?: unknown };
    if (typeof b.call_id !== "string") continue;
    if (e.kind === "tool_call" && b.tool === "planque" && (b.input as { action?: unknown } | null)?.action === "request") requests.add(b.call_id);
    else if (e.kind === "tool_result" && requests.has(b.call_id) && b.is_error !== true && typeof b.text === "string" && named.test(b.text)) return true;
  }
  return false;
}

/**
 * Whether a conversation's events hold its own tools addition to the grant: Coach's `planque` call with `action: "tools"`
 * on exactly that grant, whose result isn't an error and names the grant, as a whole token: the proof is planque's
 * answer, never only what the model sent (as askedInSession).
 */
export function toolsAddedInSession(events: ReadonlyArray<{ kind: string; body: unknown }>, grant: string): boolean {
  if (!grant) return false;
  const named = new RegExp(`(^|[^A-Za-z0-9_.:-])${grant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_.:-])`);
  const adds = new Set<string>();
  for (const e of events) {
    const b = (e.body ?? {}) as { tool?: unknown; input?: unknown; call_id?: unknown; text?: unknown; is_error?: unknown };
    if (typeof b.call_id !== "string") continue;
    const input = (b.input ?? {}) as { action?: unknown; grant?: unknown };
    if (e.kind === "tool_call" && b.tool === "planque" && input.action === "tools" && input.grant === grant) adds.add(b.call_id);
    else if (e.kind === "tool_result" && adds.has(b.call_id) && b.is_error !== true && typeof b.text === "string" && named.test(b.text)) return true;
  }
  return false;
}

/**
 * A half-made connection from an earlier conversation (asked before this one began, still pending or approved and never
 * signed in to) is resumed here only when every one of these holds; otherwise Coach asks for the app again, as a new
 * connection for this taf:
 * - it's this conversation's taf: the card carries this conversation's Card draft, and the draft is for the grant's agent;
 * - it's inside its deadline: asked under seven days ago (planque ends it then);
 * - its tools are this conversation's Card's: every tool it asks for (what the phone signs) is on the draft's Cards;
 * - a fresh tap signs it, as every approval here does: nothing approved earlier is reused.
 * Each refusal tells Coach to ask for the app again for this taf, never naming another taf or the grant. A grant of this
 * conversation, or one connected already (a new version's Card over it), isn't resumed and isn't touched.
 */
async function resumedRefusal(ask: ApprovalAsk, grant: ApprovalGrant, vendor: string, ctx: DecideContext): Promise<Decision | undefined> {
  if (!ctx.sessionStarted || (grant.status !== "pending" && grant.status !== "approved")) return undefined;
  // A tools addition this conversation made to a grant from an earlier chat: its pending part was asked here, whenever the
  // grant itself was first made (its created_at). The rest of decide checks it as any of this conversation's asks.
  // A read that fails falls through to the checks below, never past them.
  if (ctx.addedHere && await ctx.addedHere(grant.id).catch(() => false)) return undefined;
  const asked = (grant.request as { created_at?: unknown }).created_at;
  const askedAt = typeof asked === "string" ? Date.parse(asked) : NaN;
  if (Number.isNaN(askedAt)) return undefined;
  let started: string | undefined;
  try {
    started = await ctx.sessionStarted();
  } catch {
    return { outcome: "read_again", note: approvalWords(ctx.lang).outOfDate, code: "session_unread" };
  }
  const startedAt = started ? Date.parse(started) : NaN;
  // A conversation with no start it can read is read again, never taken as this one's.
  if (Number.isNaN(startedAt)) return { outcome: "read_again", note: approvalWords(ctx.lang).outOfDate, code: "session_unread" };
  if (askedAt >= startedAt + RESUME_CLOCK_MARGIN_MS) return undefined;
  // Within the margin after it began, this conversation's own request is its own.
  if (askedAt >= startedAt && ctx.askedHere) {
    let own: boolean;
    try {
      own = await ctx.askedHere(grant.id);
    } catch {
      return { outcome: "read_again", note: approvalWords(ctx.lang).outOfDate, code: "session_unread" };
    }
    if (own) return undefined;
  }
  const W = approvalWords(ctx.lang);
  const again = `request ${vendor} again for this taf as a new connection, never this grant`;
  const refuse = (code: string, why: string): Decision =>
    ({ outcome: "answered", note: W.earlierConnection(vendor), code, answer: `failed: this ${vendor} connection was started in an earlier conversation, and ${why}, so it isn't resumed here; ${again}` });
  if (ctx.now.getTime() - askedAt > RESUME_WITHIN_MS) return refuse("resumed_expired", "it was asked over seven days ago");
  if (!ask.draft) return refuse("resumed_without_card", "it comes back only with this conversation's Card draft over it");
  const draft = await draftInfo(ctx.token, ask.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now).catch(() => undefined);
  const agent = typeof grant.request.agent === "string" ? grant.request.agent : "";
  if (!draft?.agent || !agent || draft.agent !== agent) return refuse("resumed_other_taf", "this conversation's Card draft isn't for its taf");
  if (!draft.cards) return { outcome: "read_again", note: W.cardsUnread, code: "cards_unread" };
  // This conversation's Card alone, not Cards in force from before: what the owner agrees to here is what resumes it.
  const left = uncoveredTool(grant, draft.cards, new Set());
  if (left) return refuse("resumed_beyond_card", `it asks for "${left}", which this conversation's Card doesn't cover`);
  return undefined;
}

/**
 * Whether an approval's answer is the earlier-connection refusal (resumedRefusal): the grant was asked in an earlier
 * conversation, or for another taf, and isn't resumed here. Nothing was approved and nothing failed: Coach asks for the app
 * again for this taf, so the apps never draw it as "it didn't go through".
 */
export function earlierConnectionAnswer(answer: unknown): boolean {
  return typeof answer === "string" && /^failed: this .{1,200} connection was started in an earlier conversation, /.test(answer);
}

/**
 * The earlier-connection refusal for an approval card, read before the card is drawn (the chat's read): the same check
 * decide makes after Approve, so a grant asked in another conversation or for another taf is answered before the owner
 * spends a fingerprint on it. A conversation whose start can't be read comes back `read_again` (session_unread). Undefined
 * when it would be resumed.
 */
export async function earlierConnectionOnRead(ask: ApprovalAsk, grant: ApprovalGrant, ctx: DecideContext): Promise<Decision | undefined> {
  const d = await resumedRefusal(ask, grant, vendorOf(grant), ctx);
  // By its code, never its sentence: a refusal of the resumed rule (resumed_*), or a conversation whose start can't be
  // read (session_unread), which is read again, never offered with Approve.
  if (!d) return undefined;
  if (d.outcome === "answered" && d.code?.startsWith("resumed_")) return d;
  if (d.outcome === "read_again" && d.code === "session_unread") return d;
  return undefined;
}

/** The steps a phone signs for an approval card. */
export type SignStep = "connect" | "cards" | "key_and_cards" | "tools_and_cards" | "built_cards";

/** A phone's `can` that says it signs the built set on a combined step's Card part (E4 3a′): only then is it offered. */
export const BUILT_COMBINED = "built_combined";

/**
 * Whether tafs cloud offers its built set for this account (`TAFS_BUILT_CARDS`): `on` for every account, or the accounts
 * it's on for, joined with `+` (or `;`), as `TAFS_CARD_LINES` is. Unset or `off`, none: a phone that says it signs the built
 * set (`built_cards`, `built_combined`) gets the step it took before, Coach's own draft. Off until the taf a built set
 * approves can be made from it: the hand-over claims the key of the draft Coach's result names, which the built set
 * replaces (20 Dec).
 */
export function builtCardsOn(tenant?: string): boolean {
  const v = (process.env.TAFS_BUILT_CARDS ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/** What the phone says it can sign, without the built set where it isn't offered for the account (builtCardsOn). */
function offered(can: string[] | undefined, tenant: string): string[] | undefined {
  return can && !builtCardsOn(tenant) ? can.filter((c) => c !== "built_cards" && c !== BUILT_COMBINED) : can;
}

/**
 * The step an approval card asks the phone to sign, from the grant as planque says it and what the card and the
 * phone bring: one rule, for `decideCoded` and for the mark the card carries before Approve (`signs`), so the apps draw
 * the Card as signed only on a fingerprint that signs it. Undefined when nothing is signed (answered without one).
 */
export function stepFor(grant: ApprovalGrant, ask: { draft?: string; can?: string[] }): SignStep | undefined {
  // A connected app's Card, for a phone that says it signs tafs cloud's built set (3.2 step 4, way (ii)): one signed request
  // makes the draft from tafs cloud's bytes and gives it. An app that doesn't say so gets the cards step, as before.
  if (grant.status === "connected") return ask.draft ? (ask.can?.includes("built_cards") ? "built_cards" : "cards") : undefined;
  if (grant.status === "listed" && !ask.draft) return undefined;
  if (!APPROVABLE.has(grant.status)) return undefined;
  // Tools that wait on a sign-in planque already holds, with the Card's draft over them: one fingerprint
  // (docs/secure-connection.md). A connected grant's added tools, or a held sign-in's first tools (one reused for
  // another taf), declared in KIFF meanwhile: the approve connects at once, with no sign-in between the two halves.
  const added = Array.isArray(grant.connected) && grant.connected.length > 0;
  // Only for a phone that draws the card by its mark (`can: signs`): one that draws the Card only for a connected
  // grant would sign it unseen here, and builds already in people's hands don't update with this rule.
  const heldFirst = grant.signed_in === true && grant.declared === true && ask.can?.includes("signs") === true;
  if (ask.can?.includes("tools_and_cards") && !takesKey(grant) && grant.status === "pending" && (added || heldFirst) && ask.draft) return "tools_and_cards";
  // A key grant whose Card is drafted already: the key and the Card under one fingerprint.
  if (ask.can?.includes("key_and_cards") && takesKey(grant) && ask.draft) return "key_and_cards";
  return "connect";
}

/**
 * Whether Approve on the card is a tap inside an open approval window or always the fingerprint, from the key `decideCoded`
 * then asks with: connecting an app takes the window; the key or added tools signed with their Card take the approval
 * key; a Card alone takes the key KIFF names for its draft (`confirm_key`), the fingerprint until it names one. Undefined
 * when a Card's key isn't known (KIFF's draft wasn't read): the apps then say nothing of the window on that card.
 */
export function takesOf(step: SignStep, confirmKey?: "window" | "critical" | null): "tap" | "fingerprint" | undefined {
  if (step === "connect") return "tap";
  if (step === "cards") return confirmKey === undefined ? undefined : confirmKey === "window" ? "tap" : "fingerprint";
  return "fingerprint";
}

/**
 * What an approval card's fingerprint will sign, for the apps to draw before Approve: the Card, or the connection alone.
 * The connection alone says the Card comes next (`words`) when the card carries the Card's draft, or when it's an app's
 * first connection, before its tools: a Card always follows that one (its draft can only be made over the tools the
 * sign-in brings), so the owner knows a second approval is coming. Never on a sign-in again (its Card is in force) or
 * on tools added to a connected app with no draft.
 */
export function signsOf(step: SignStep, draft: string | undefined, lang: Lang = "en", grant?: Pick<ApprovalGrant, "status" | "connected">): { card: boolean; words?: string } {
  const card = step !== "connect";
  const first = !!grant && grant.status !== "needs_reconnect" && !(Array.isArray(grant.connected) && grant.connected.length > 0);
  return { card, ...(!card && (draft || first) ? { words: wordsIn(lang).approval_card_next } : {}) };
}

/**
 * Decides an approval: what the card needs signed, if anything. Reads planque's
 * grant as the phone, and KIFF's draft with the person's session.
 */
/** A decision as the apps get it: its reason code is the check route's and the log's, never in an app's answer. */
export function withoutCode(d: Decision): Decision {
  if (d.outcome === "sign") return d;
  const { code: _code, ...rest } = d;
  return rest as Decision;
}

/** What the check route answers: the draft passes every check Approve makes before signing, or why not. */
export type DraftCheck =
  | { outcome: "ok"; version: string; step?: SignStep; request?: ReturnType<typeof builtDraftRequest>; preview?: { card_title?: unknown; cards: unknown[] } }
  | (Exclude<Decision, { outcome: "sign" }> & { code: string; step?: SignStep });

/**
 * The checks Approve makes on a Card draft before it asks for a signature, with nothing signed, confirmed or kept: the
 * grant as planque gives it to this account (read with the phone's own proof), the draft as KIFF shows it to this
 * person's session, the same agentRefusal and cardsReady as `decideCoded`'s. For the e2e, which confirms the draft itself
 * and so never went through Approve (Eval 43681227913): the gate then measures the checks an owner's app goes through.
 * With `can` naming a built step the tap would take for it (stepFor: `built_cards`, or `built_combined` on a combined step),
 * the same built set the tap signs (builtSetFor), checked the same way, and answered with the tap's own step, request and
 * KIFF's preview, so the caller confirms exactly what a phone would sign: still nothing signed, confirmed or kept here.
 */
export async function checkDraft(ask: { grant: string; draft: string; shown_draft: string; can?: string[] }, ctx: DecideContext, read?: ApprovalGrant[]): Promise<DraftCheck> {
  ask = { ...ask, can: offered(ask.can, ctx.tenant) };
  const W = approvalWords(ctx.lang);
  // The grants the caller read already with the same proof (the chat's read), or read now.
  const grants = read ?? await readGrants(ctx.planqueBase, ctx.tenant, ctx.proof, ctx.fetch);
  const grant = grants.find((g) => g.id === ask.grant);
  if (!grant) return { outcome: "answered", answer: `failed: ${W.noGrant}`, note: W.noGrant, code: "no_grant" };
  const vendor = vendorOf(grant);
  const coded = (d: Decision, fallback: string): DraftCheck => (d.outcome === "sign" ? { outcome: "read_again", note: W.outOfDate, code: fallback } : { ...d, code: d.code ?? fallback });
  const resumed = await resumedRefusal(ask, grant, vendor, ctx);
  if (resumed) return coded(resumed, "refused");
  const refused = await agentRefusal(ask, grant, vendor, ctx);
  if (refused) return coded(refused, "refused");
  const sameTaf = sameTafOf(grant, grants);
  // The built step the tap would take for this phone (decideCoded's two built branches), read through the same functions.
  const step = stepFor(grant, ask);
  const combined = (step === "tools_and_cards" || step === "key_and_cards") && ask.can?.includes(BUILT_COMBINED) === true;
  if (step === "built_cards" || combined) {
    const covered = await cardsReady(ask, ask.draft, grant, vendor, ctx, sameTaf, combined, undefined, false);
    if ("outcome" in covered) return coded(covered, "refused");
    if (!("draft" in covered)) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
    const built = await builtSetFor(ask, ask.draft, covered.draft, grant, vendor, ctx, sameTaf, combined);
    // A refusal says the step it was met on, so a caller can tell the built set's checks from Coach's draft's.
    if (built && "outcome" in built) return { ...coded(built, "refused"), step: step as SignStep } as DraftCheck;
    if (built) return { outcome: "ok", version: covered.draft.version, step: step as SignStep, request: built.request, preview: built.preview };
    // Nothing built: Coach's draft, every check read, as before.
  }
  // A connect step signs the connection alone (decideCoded keeps the draft unsigned there). Its Cards are signed at the next
  // tap, where an account that builds them signs tafs cloud's set, never Coach's draft. So here Coach's draft is read for
  // what it covers alone, never refused for a shape the built set replaces: the money lookup's Card cost every setup a
  // redraft before anything was signed (bench 01, 06, 07 and 09, 21 Dec).
  if (step === "connect" && builtCardsOn(ctx.tenant)) {
    const covered = await cardsReady(ask, ask.draft, grant, vendor, ctx, sameTaf, false, undefined, false);
    if ("outcome" in covered) return coded(covered, "refused");
    if (!("draft" in covered)) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
    return { outcome: "ok", version: covered.draft.version };
  }
  const checked = await cardsReady(ask, ask.draft, grant, vendor, ctx, sameTaf);
  if ("outcome" in checked) return coded(checked, "refused");
  if (!("draft" in checked)) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  return { outcome: "ok", version: checked.draft.version };
}

/**
 * KIFF's preview answers every refusal as its words alone, with no code (agent_drafts.go previewView): which one it was,
 * as a fixed name, never the words, so a log can say why with nothing KIFF wrote in it (bench 01, 21 Dec: a 409 with an
 * empty code, and four of KIFF's 409s it could have been). "other" for any KIFF has added since.
 */
const PREVIEW_REFUSALS: ReadonlyArray<readonly [string, RegExp]> = [
  ["read_again", /^read_again$/],
  ["replaced_expired", /the draft it replaces expired/],
  ["replaced_state", /the draft it replaces isn't waiting/],
  ["replaced_unknown", /the draft it replaces isn't one of this account's/],
  ["ceiling_not_kiffs", /safety ceiling isn't the one kiff's rules give/],
  ["agent_holds_cards", /this agent already holds cards/],
  ["card_id_taken", /a card with this id exists/],
  ["buying_cards", /cards that buy/],
];
export function previewRefusal(message: string): string {
  const m = message.trim().toLowerCase();
  return PREVIEW_REFUSALS.find(([, re]) => re.test(m))?.[0] ?? "other";
}

/**
 * tafs cloud's built set for a phone that signs it (3.2 step 4: `built_cards`, or `built_combined` on a combined step), read
 * once for the tap and the check route alike: the set builtAtApproval builds from the brief, every check over its own Cards
 * (`combined` as the step reads them), and KIFF's own preview of exactly the bytes signed, what it previewed them over
 * going into the signed body. A refusal or a read again as a Decision; undefined when nothing is built (no rules agreed, or
 * no tool of this agent's in the brief), so the caller reads Coach's draft as before. Nothing is stored or signed here.
 */
async function builtSetFor(ask: ApprovalAsk, draftID: string, draft: { agent: string; label?: string; cards?: unknown[]; version?: string; replacedBy?: string }, grant: ApprovalGrant, vendor: string, ctx: DecideContext, sameTaf: ApprovalGrant[], combined: boolean, again = false): Promise<Decision | { cards: unknown[]; request: ReturnType<typeof builtDraftRequest>; preview: { card_title?: unknown; cards: unknown[] } } | undefined> {
  const W = titledWords(ctx.lang, [grant, ...sameTaf]);
  // The saved address reaches the built set and the checks over it alike, so a pay's address is compared with the one
  // the set carries; Coach's own draft is checked as before.
  const fill = await addressToFill(ctx);
  // An Agree that kept no address can't be read again into one: Coach shows the rules again, and the new Agree keeps it.
  if ("refused" in fill && fill.refused === "address_unsaid") return { outcome: "answered", ...unagreedRefusal(fill.notice, grant, ctx.lang ?? "en") };
  if ("refused" in fill) return { outcome: "read_again", note: fill.refused === "out_of_date" ? W.outOfDate : W.cardsUnread, code: fill.refused };
  const address = fill.address;
  if (address && ctx.rulesAgreement) {
    const agreed = ctx.rulesAgreement;
    ctx = { ...ctx, rulesAgreement: async () => { const a = await agreed(); return a.state === "agreed" ? { ...a, rules: addressFilled(a.rules, address) } : a; } };
  }
  const built = await builtAtApproval(ctx, [grant], draft.agent, draft.cards ?? [], address);
  if (built === "unread") return { outcome: "read_again", note: W.cardsUnread, code: "brief_unread" };
  if (built && "ask" in built) return { outcome: "answered", answer: `failed: not drafted: "${built.tool}" ${built.ask}. Nothing has been set up yet: ask the owner that one thing, then show the rules again with their answer.`, note: W.rulesMissing(built.tool), code: "built_ask" };
  if (!built) return undefined;
  // The set replaces Coach's waiting draft at the version checked (KIFF moves its claim to the new one): with no version
  // read, nothing names what it replaces, and nothing is signed.
  if (!draft.version) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  // What the owner reads is KIFF's preview of exactly these bytes (the first Security condition), and what KIFF previewed them
  // over goes into the signed body. No preview, nothing is signed: read again. Asked before the checks, since they prove a
  // call KIFF asks for only by KIFF's gate on its grant, which only KIFF's view carries (bench, 20 Dec: a money lookup asked
  // each time was refused over the built set, whose Cards carry no gate of KIFF's).
  // The draft named is the one read: a draft KIFF replaced is read as its replacement (draftInfo, one hop), so the set
  // replaces that one, at the version read, never the id it was asked by (bench 01, 21 Dec: Coach's draft accepted again,
  // and the set named the first, which KIFF refused).
  const asBuilt = builtDraftRequest(draft.agent, draft.label ?? "", built.cards, { draft: draft.replacedBy ?? draftID, version: draft.version });
  // Fail closed (no preview, nothing signed), and say why: KIFF's status and its own code, never the body or a token (bench,
  // 20 Dec: every built step read again, with nothing saying what KIFF answered).
  let moved = false;
  const previewed = await previewDraft(ctx.token, asBuilt.body, ctx.fetch, ctx.kiffBase ?? KIFF_API).catch((err: unknown) => {
    // Which of KIFF's refusals, as a fixed name, read before the log line so the line never touches KIFF's words.
    const why = err instanceof KIFFError ? previewRefusal(err.message) : undefined;
    moved = err instanceof KIFFError && err.status === 409 && (why === "read_again" || why === "replaced_state");
    // Never an error's words (logsafe): KIFF's status and its own code alone, enough to tell a refused body (400) from a
    // session (401) or KIFF down.
    console.log(JSON.stringify({ event: "built_preview_unread", status: err instanceof KIFFError ? err.status : 0, code: err instanceof KIFFError ? err.code ?? "" : errorKind(err), ...(why ? { why } : {}) }));
    return undefined;
  });
  if (!previewed && moved && !again) {
    // The draft moved between its read and the preview (Coach's draft accepted again): read it once more and build over the
    // latest, once. Anything else, or a second move, reads again as before.
    const latest = await draftInfo(ctx.token, draftID, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now).catch(() => undefined);
    if (latest && (latest.version !== draft.version || latest.replacedBy !== draft.replacedBy) && !dropped(latest.status) && !issued(latest.status)) {
      return builtSetFor(ask, draftID, latest, grant, vendor, ctx, sameTaf, combined, true);
    }
  }
  if (!previewed) return { outcome: "read_again", note: W.cardsUnread, code: "preview_unread" };
  // How many totals KIFF's preview filled from a tool's data (isKiffsData), and whether its digest names any: counts alone,
  // so a run tells a fill the preview made from one the record lacks (bench 07, 21 Dec: no once-per-charge count held).
  const dataTotals = (previewed.cards as Array<{ aggregates?: unknown }>).flatMap((c) => (Array.isArray(c?.aggregates) ? c.aggregates : [])).filter(isKiffsData).length;
  console.log(JSON.stringify({ event: "built_preview_read", cards: previewed.cards.length, data_totals: dataTotals }));
  // The built set meets every check, every shape check included, read over KIFF's own view of exactly those bytes (its gates
  // among them), as Coach's draft is read over KIFF's view of it: a set they refuse is never signed. A view KIFF built from
  // anything else (another count of Cards, other actions, another order) is read again, never checked.
  if (!sameBuiltSet(built.cards, previewed.cards)) return { outcome: "read_again", note: W.cardsUnread, code: "preview_mismatch" };
  const checked = await cardsReady(ask, draftID, grant, vendor, ctx, sameTaf, combined, previewed.cards);
  if ("outcome" in checked) return checked;
  if (!("draft" in checked)) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  const { body: signedBody, preview } = signedDraft(asBuilt.body, previewed);
  return { cards: [...built.cards], request: { ...asBuilt, body: signedBody }, preview };
}

/**
 * Whether KIFF's preview is of exactly the built set: the same number of Cards, and on each the same actions in the same
 * order, one to one. The checks then read KIFF's previewed Cards, never a view built from anything else.
 */
export function sameBuiltSet(built: readonly unknown[], previewed: readonly unknown[]): boolean {
  const fold = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const actions = (c: unknown) => { const g = (c as { grants?: unknown } | null)?.grants; return Array.isArray(g) ? g.map((x) => fold((x as { action?: unknown } | null)?.action)) : undefined; };
  if (built.length !== previewed.length) return false;
  return built.every((b, i) => {
    const ba = actions(b), pa = actions(previewed[i]);
    return !!ba && !!pa && ba.length === pa.length && ba.every((a, j) => !!a && a === pa[j]);
  });
}

/** An item read that failed: not "no items", which would pass a draft without them or refuse one for a wrong reason. */
const ITEMS_UNREAD = Symbol("items unread");

/**
 * Whether the account's item tools are ready for this agent (ctx.itemsReady), read only when the draft carries an item
 * Card or names an item action. A read that fails is logged and answered as unread (itemsUnread), never as not ready.
 */
async function itemsReadyOf(ctx: DecideContext, agent: string, cards: readonly unknown[]): Promise<boolean | typeof ITEMS_UNREAD> {
  if (!ctx.itemsReady || !hasItemCards(cards)) return false;
  try {
    return await ctx.itemsReady(agent);
  } catch (err) {
    console.error(JSON.stringify({ event: "items_ready_unread", kind: errorKind(err) }));
    return ITEMS_UNREAD;
  }
}

/** Coach hears that the item tools couldn't be read, so it shows the same approval again later, never one without them. */
function itemsUnread(W: ReturnType<typeof approvalWords>): Decision {
  return { outcome: "answered", answer: "failed: tafs cloud couldn't read whether the account's item tools are ready, so the item Cards aren't signed and nothing was approved. Show the same approval again in a moment; never draft it again without the item Cards.", note: W.cardsUnread, code: "items_unread" };
}

function itemCardsRefused({ check, why }: { check: string; why: string }, W: ReturnType<typeof approvalWords>): Decision {
  // Which check refused, by name only (ITEM_CARD_CHECKS): the decision's code stays the one the logs and apps know.
  console.log(JSON.stringify({ event: "item_cards_refused", check }));
  // Not ready isn't mended by a draft: Coach says the taf can't keep items yet and shows no approval. Any other check is a
  // draft that isn't as tafs cloud gives it, which a new draft mends (REDRAFT_CODES), so the chat's precheck tells Coach
  // before the card is drawn. Each has its own words: never another refusal's.
  if (check === "items_not_ready") {
    return { outcome: "answered", answer: `failed: ${why}, so the draft isn't signed. The taf can't keep items yet: say so, and show no approval while its agreed rules say it keeps something; never draft it again without the item Cards.`, note: W.itemsNotReady, code: "items_not_ready" };
  }
  return { outcome: "answered", answer: `failed: ${why}, so the draft isn't signed. Draft it again at once with the item Cards exactly as tafs cloud gives them; never without them while the agreed rules say the taf keeps something. Each item Card is exactly this, with "subject" the taf's own agent and nothing added: no other key on a Card or a grant, no limit per action, no condition (an id KIFF says is taken goes under the agent, \`<agent>-items-write\`): ${JSON.stringify(ITEM_CARD_BODIES)}`, note: W.itemCards, code: "item_cards" };
}

/**
 * The approval of a taf with no app (a door-only taf): its draft is an agent with no Card (KIFF's no_tools), which the
 * owner confirms as it is, signed like any Card draft (`tafs.cards.v1|tenant|draft|version`). Signed only when KIFF
 * shows that draft, at the version the card showed, with no Card at all; planque holds no grant for its agent (a taf
 * with an app is approved with its grant, never this way); and the rules the owner agreed in the conversation, if any
 * were shown, are agreed. Nothing with a scope or a limit is signed here: there's none to sign.
 */
async function decideNoApp(ask: ApprovalAsk, ctx: DecideContext): Promise<Decision> {
  const checked = await noAppChecks(ask, ctx);
  if ("outcome" in checked) return checked;
  const { draft } = checked;
  const W = approvalWords(ctx.lang);
  const id = ctx.newID();
  const key = draft.confirmKey ?? "critical";
  const pending: Pending = { step: "cards", grant: "", vendor: "", draft: checked.id, version: draft.version, made: ctx.now.toISOString(), key };
  await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
  return { outcome: "sign", ask: { id, step: "cards", message: `tafs.cards.v1|${ctx.tenant}|${checked.id}|${draft.version}`,
    reason: W.reasonNoApp(await nameOf(ctx, draft.agent, draft.label, undefined)), key, kiff: { draft: checked.id, version: draft.version } } };
}

/**
 * The checks Approve makes on a taf with no app's draft before it asks for a signature (decideNoApp), with nothing signed
 * or kept: for a caller that confirms the draft itself, the e2e, as checkDraft is for a draft with a grant. `card` is the
 * approval card the caller shows for this draft, from the conversation it sends: a card with no grant whose draft is this
 * one, or the check is refused as Approve refuses another card's draft (`other_draft`).
 */
export async function checkNoApp(ask: { draft: string; shown_draft: string; card?: { draft?: string; grant?: string } }, ctx: DecideContext): Promise<DraftCheck> {
  const checked = await noAppChecks({ grant: "", draft: ask.draft, shown_draft: ask.shown_draft, ...(ask.card ? { card: ask.card } : {}) }, ctx);
  if (!("outcome" in checked)) return { outcome: "ok", version: checked.draft.version };
  if (checked.outcome === "sign") return { outcome: "read_again", note: approvalWords(ctx.lang).outOfDate, code: "out_of_date" };
  return { ...checked, code: checked.code ?? "refused" };
}

/** decideNoApp's checks: a refusal with its code, or the draft as KIFF shows it, at the version the card showed. */
async function noAppChecks(ask: ApprovalAsk, ctx: DecideContext): Promise<Decision | { id: string; draft: NonNullable<Awaited<ReturnType<typeof draftInfo>>> & { version: string } }> {
  const W = approvalWords(ctx.lang);
  if (!ask.draft || !ask.shown_draft) return { outcome: "answered", answer: "failed: an approval with no app names its draft and the version it showed", note: W.noDraft, code: "no_draft" };
  // The draft is the tapped card's own, on a card with no grant: never another card's draft, nor another conversation's.
  if (!ask.card || ask.card.grant || ask.card.draft !== ask.draft) {
    return { outcome: "answered", answer: "failed: this approval names a draft that isn't its card's own: show an approval with the taf's own draft", note: W.outOfDate, code: "other_draft" };
  }
  const draft = await draftInfo(ctx.token, ask.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now);
  if (!draft) return { outcome: "answered", answer: `failed: KIFF has no draft ${ask.draft} on this account`, note: W.noDraft, code: "no_draft" };
  if (issued(draft.status)) return { outcome: "answered", answer: "already approved: the taf is set up with no app", note: W.alreadyApproved, code: "already_approved" };
  if (draft.status !== "draft") return { outcome: "answered", answer: `failed: the draft is ${draft.status}`, note: W.draftIs(draft.status), code: "draft_status" };
  if (!draft.version || draft.version !== ask.shown_draft) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  if (!draft.cards) return { outcome: "read_again", note: W.cardsUnread, code: "cards_unread" };
  // Its agent: one KIFF names, and never a removed taf's (the grant path's agentRefusal, for a taf with no grant).
  if (!draft.agent) return { outcome: "answered", answer: `failed: KIFF's draft ${ask.draft} names no agent`, note: W.noDraft, code: "no_agent" };
  const removed = await removedOrUnread(ctx, draft.agent);
  if (removed === undefined) return { outcome: "read_again", note: W.cardsUnread, code: "removed_unread" };
  if (removed) {
    return { outcome: "answered", answer: "failed: this draft is for a taf that was removed, so it can't be approved: draft the new taf under a new agent id", note: W.outOfDate, code: "removed_taf" };
  }
  // A taf with no app may carry the item Cards and nothing else (its own items, in the person's Activity), on the same
  // checks as the grant path's: tafs cloud's own read that the account's item tools are ready for this agent, and each
  // Card exactly as tafs cloud gives it. Any other Card makes it a taf with an app, approved with its grant.
  if (draft.cards.length) {
    if (!onlyItemCards(draft.cards)) {
      return { outcome: "answered", answer: `failed: the draft ${ask.draft} has Cards, so it's a taf with an app: show its approval with its connection (grant), never as a taf with no app.`, note: W.noGrant, code: "no_app_has_cards" };
    }
    const ready = await itemsReadyOf(ctx, draft.agent, draft.cards);
    if (ready === ITEMS_UNREAD) return itemsUnread(W);
    const items = itemCardsCheck(draft.cards, draft.agent, ready);
    if (items) return itemCardsRefused(items, W);
  }
  // A taf with an app is approved with its grant: an agent planque holds a grant for is never approved with no app.
  let grants: ApprovalGrant[];
  try {
    grants = await readGrants(ctx.planqueBase, ctx.tenant, ctx.proof, ctx.fetch);
  } catch {
    return { outcome: "read_again", note: W.cardsUnread, code: "grants_unread" };
  }
  if (grants.some((g) => g.request?.agent === draft.agent)) {
    return { outcome: "answered", answer: `failed: planque holds a connection for this taf's agent, so it's a taf with an app: show its approval with that connection (grant).`, note: W.noGrant, code: "no_app_has_grant" };
  }
  let agreed: RulesAgreement | undefined;
  if (ctx.rulesAgreement) {
    let agreement: RulesAgreement | undefined;
    try { agreement = await ctx.rulesAgreement(); } catch { agreement = undefined; }
    if (!agreement) return { outcome: "read_again", note: W.cardsUnread, code: "rules_unread" };
    if (agreement.state === "unagreed") return { outcome: "answered", answer: unagreedAnswer(agreement.notice), note: W.rulesUnagreed, code: "rules_unagreed" };
    agreed = agreement;
  }
  return { id: ask.draft, draft: { ...draft, version: draft.version } };
}

/**
 * The approval rule, with every answer's reason code kept: for the log of each Approve tap (handler.ts approvalAskLine);
 * an app's answer has the code stripped (withoutCode).
 */
export async function decideCoded(ask: ApprovalAsk, ctx: DecideContext): Promise<Decision> {
  return (await handsOffRefused(ask, ctx)) ?? keepHandsOff(ask, ctx, await decideStep(ask, ctx));
}

/** What Approve does with the tapped card's connection and Cards, its hand-off apart (decideCoded): the step to sign, or why not. */
async function decideStep(ask: ApprovalAsk, ctx: DecideContext): Promise<Decision> {
  if (!ask.grant) return decideNoApp(ask, ctx);
  ask = { ...ask, can: offered(ask.can, ctx.tenant) };
  const W = approvalWords(ctx.lang);
  const grants = await readGrants(ctx.planqueBase, ctx.tenant, ctx.proof, ctx.fetch);
  const grant = grants.find((g) => g.id === ask.grant);
  if (!grant) return { outcome: "answered", answer: `failed: ${W.noGrant}`, note: W.noGrant, code: "no_grant" };
  // A card that names its draft alone, whose grant tafs cloud named on the chat's read (cardGrantOf): the tap is held to
  // that naming, from this same read of planque and KIFF's draft, never to the phone's word.
  if (ask.card && !ask.card.grant) {
    if (!ask.draft || ask.card.draft !== ask.draft) {
      return { outcome: "answered", answer: "failed: this approval names a draft that isn't its card's own: show an approval with the taf's own grant and draft", note: W.outOfDate, code: "other_draft" };
    }
    let draft: Awaited<ReturnType<typeof draftInfo>>;
    try {
      draft = await draftInfo(ctx.token, ask.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now);
    } catch {
      return { outcome: "read_again", note: W.cardsUnread, code: "draft_unread" };
    }
    if (!draft || !Array.isArray(draft.cards) || draft.cards.length === 0 || cardGrantOf(draft.agent, grants) !== grant.id) {
      return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
    }
  }
  const vendor = vendorOf(grant);
  // A half-made connection from an earlier conversation first: its refusals ask for the app again, never another taf's.
  const resumed = await resumedRefusal(ask, grant, vendor, ctx);
  if (resumed) return resumed;
  const refused = await agentRefusal(ask, grant, vendor, ctx);
  if (refused) return refused;
  // A browser connection that takes pictures of websites goes only to an account whose picture yes holds (consent
  // version 3): the grant carries `look`, the phone signs it, planque offers pictures only under it.
  // Keyed on the request alone, never on planque's view `provider` (unset in older views, a Telegram grant's own word):
  // a grant whose request carries any `look` (the hosted browser) or `shots` (the owner's Chrome, whose screenshots
  // the AI may also see) but a plain false takes pictures, whatever else it says.
  const takes = (v: unknown) => v !== undefined && v !== false;
  if ((takes(grant.request.browser?.look) || takes(grant.request.browser?.shots)) && !(await ctx.pictures?.().catch(() => false))) {
    return { outcome: "answered", answer: `failed: ${W.lookNotConsented}`, note: W.lookNotConsented, code: "look_not_consented" };
  }
  // Setup's reads asked again on a connected grant (planque's re-ask): the card shows the re-ask, and its approve names
  // the re-ask's digest, never the grant's. It has KIFF issue Setup's read Card again, so it takes the approval key behind
  // the fingerprint, as every step that issues a Card does, never a tap inside the window. tafs cloud asks for {digest}
  // alone: planque refuses KIFF's profile words on it, and the person's picks ("it only reads") are the phone's to add
  // to planque's body, never tafs cloud's. Any other
  // digest the card showed is out of date, as for any approve.
  const reask = grant.status === "connected" ? grant.setup_reads_ask?.digest : undefined;
  if (reask && !ask.draft && ask.shown_digest === reask) {
    await noteConnected(ctx.store, ctx.tenant, grant, ctx.now);
    const id = ctx.newID();
    const pending: Pending = { step: "connect", grant: grant.id, vendor, made: ctx.now.toISOString(), key: "critical", reask, reaskTools: grant.setup_reads_ask?.tools ?? [] };
    await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
    return {
      outcome: "sign",
      ask: {
        id, step: "connect", message: `tafs.connect.v1|${ctx.tenant}|${grant.id}|${reask}`, reason: W.reasonConnect(appNameOf(grant) || vendor, await nameOf(ctx, grant.request.agent, grant.agent_name)), key: "critical",
        planque: { grant: grant.id, body: { digest: reask } },
      },
    };
  }
  if (reask && !ask.draft) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  // The waiting app's approval tapped with no draft, though its connection and the Card go under one approval
  // (splitApproval): never signed apart, whatever the phone showed (a read that drew Approve before the chat's check).
  if (!ask.draft) {
    const split = splitApproval({ grant: grant.id }, await liveWaitingDraft(ctx.store, ctx.tenant, grant.id, (d) => draftInfo(ctx.token, d, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now)));
    if (split) return { outcome: "answered", answer: split, note: W.withItsCard(vendor), code: "split_approval" };
  }
  // The same taf's other connections: a Card may cover their tools too (two apps, one Card).
  const sameTaf = sameTafOf(grant, grants);
  const redraft = await redraftRefusal(ask, vendor, ctx);
  if (redraft) return redraft;
  // A grant asking for something again (tools added once connected) loses its "connected" note, so its card shows what it asks.
  if (grant.status !== "connected") await noteConnected(ctx.store, ctx.tenant, grant, ctx.now);
  if (grant.status === "connected") {
    await noteConnected(ctx.store, ctx.tenant, grant, ctx.now);
    // The second approval: the vendor is connected, and the taf's Cards over its tools wait as a
    // draft. A connection already connected with no Cards left signs nothing, so it isn't approved.
    // The card showed exactly what is connected (its digest): an approval signed earlier whose
    // report was lost. Approve again answers what holds, already approved, as the report would have.
    if (!ask.draft && ask.shown_digest && ask.shown_digest === grant.digest) return { outcome: "answered", answer: `already approved: ${vendor} is connected`, note: W.alreadyApproved, code: "already_approved" };
    if (!ask.draft) return { outcome: "answered", answer: `failed: ${vendor} is already connected; nothing new to approve`, note: W.nothingToApprove(vendor), code: "nothing_to_approve" };
    // A phone that signs tafs cloud's built set (3.2 step 4, way (ii)): Coach's draft is read for what it covers alone, and the
    // set the phone signs is the one tafs cloud builds from the brief, in place of Coach's Cards over the same tools, read by
    // every check. A question the agreed figures leave open goes to Coach, and nothing is signed. Nothing built (no rules
    // agreed, or no tool of its in the brief): the cards step over Coach's draft, every check read, as before.
    const builtStep = stepFor(grant, ask) === "built_cards";
    const checked = await cardsReady(ask, ask.draft, grant, vendor, ctx, sameTaf, false, undefined, !builtStep);
    if ("outcome" in checked) return checked;
    if (!("draft" in checked)) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
    let { draft } = checked;
    if (builtStep) {
      const built = await builtSetFor(ask, ask.draft, draft, grant, vendor, ctx, sameTaf, false);
      if (built && "outcome" in built) return built;
      if (built) {
        const { request, preview } = built;
        const id = ctx.newID();
        const pending: Pending = { step: "built_cards", grant: grant.id, vendor, draft: ask.draft, version: draft.version, made: ctx.now.toISOString(), key: "critical", agent: draft.agent, signed_cards: [...built.cards], ...(digestOf(request) ? { openings_digest: digestOf(request) } : {}) };
        await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
        await noteSending(grant, ctx);
        return { outcome: "sign", ask: { id, step: "built_cards", scheme: "kiff.request.v1", message: "", request, preview, reason: W.reasonCard(await nameOf(ctx, draft.agent, draft.label, grant.agent_name)), key: "critical" } };
      }
      // Nothing built: Coach's draft is what's signed, so it meets every check, shapes too.
      const whole = await cardsReady(ask, ask.draft, grant, vendor, ctx, sameTaf);
      if ("outcome" in whole) return whole;
      if (!("draft" in whole)) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
      draft = whole.draft;
    }
    const id = ctx.newID();
    // KIFF says which key confirms the draft (kiff/tafs#494); until it does, the fingerprint.
    const key = draft.confirmKey ?? "critical";
    const pending: Pending = { step: "cards", grant: grant.id, vendor, draft: ask.draft, version: draft.version, made: ctx.now.toISOString(), key };
    await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
    await noteSending(grant, ctx);
    return { outcome: "sign", ask: { id, step: "cards", message: `tafs.cards.v1|${ctx.tenant}|${ask.draft}|${draft.version}`, reason: W.reasonCard(await nameOf(ctx, draft.agent, draft.label, grant.agent_name)), key, kiff: { draft: ask.draft, version: draft.version } } };
  }
  // Signed in already, its tools listed and waiting for their own approval: an earlier approval
  // went through even if its report didn't reach here (the phone lost it, or it was refused), so
  // Approve again answers what holds, as the report would have: approved, never failed.
  if (grant.status === "listed" && !ask.draft) return { outcome: "answered", answer: `already approved: ${vendor} is signed in; its tools wait for approval`, note: W.alreadyApproved, code: "already_approved" };
  if (!APPROVABLE.has(grant.status)) {
    // Coach hears planque's status and reason, to act on; the person reads plain words (14 Nov: "This connection is listed.").
    const why = `This connection is ${grant.status.replace(/_/g, " ")}${grant.reason ? `: ${grant.reason}` : "."}`;
    return { outcome: "answered", answer: `failed: ${why}`, note: W.notApprovable(vendor, grant.status), code: "not_approvable" };
  }
  // The digest is recomputed from what planque sent, never taken from it: the phone shows Approve only when it matches,
  // and so does tafs cloud. A version it doesn't know, or v2 without its words, matches nothing.
  if (grantDigest(grant) !== grant.digest) return { outcome: "answered", answer: `failed: ${W.digestMismatch}`, note: W.digestMismatch, code: "digest_mismatch" };
  if (grant.digest !== ask.shown_digest) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  // A connection with a profile is approved only with KIFF's words for exactly that profile, as the owner read them.
  let kiffProfile: KiffProfile | undefined;
  if (grant.request.profile !== undefined) {
    if (!ask.words || ask.words.profile_sha256 !== sha256(grant.request.profile)) return { outcome: "read_again", note: W.wordsUnread, code: "words_unread" };
    kiffProfile = { profile_sha256: ask.words.profile_sha256, words_sha256: ask.words.words_sha256,
      ...(ask.words.words_lang !== undefined ? { words_lang: ask.words.words_lang } : {}) };
  }
  // A connected grant's added tools, with the Card's draft over them: the addition's approve and the Card under one
  // fingerprint (docs/secure-connection.md), as a key and its Card are, once planque takes the paired approve.
  const step = stepFor(grant, ask);
  const both = (step === "tools_and_cards" || step === "key_and_cards") && ask.draft ? step : undefined;
  // A phone that signs the built set on a combined step (`can: built_combined`, E4 3a′): Coach's draft is read for what it
  // covers alone, and the Card part the phone signs is the set tafs cloud builds, read by every check, as on built_cards.
  if (both && ask.draft && ask.can?.includes(BUILT_COMBINED)) {
    const covered = await cardsReady(ask, ask.draft, grant, vendor, ctx, sameTaf, true, undefined, false);
    if ("outcome" in covered) return covered;
    if ("draft" in covered) {
      const draft = covered.draft;
      const built = await builtSetFor(ask, ask.draft, draft, grant, vendor, ctx, sameTaf, true);
      if (built && "outcome" in built) return built;
      if (built) {
        {
          const { request, preview } = built;
          const id = ctx.newID();
          const pending: Pending = { step: both, grant: grant.id, vendor, draft: ask.draft, version: draft.version, made: ctx.now.toISOString(), key: "critical", agent: draft.agent, signed_cards: [...built.cards], ...(digestOf(request) ? { openings_digest: digestOf(request) } : {}) };
          await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
          await noteSending(grant, ctx);
          return {
            outcome: "sign",
            ask: {
              id, step: both, scheme: "kiff.requests.v1", message: "",
              reason: W.reasonConnect(appNameOf(grant) || vendor, await nameOf(ctx, grant.request.agent, grant.agent_name)), key: "critical",
              planque: { grant: grant.id, body: { digest: grant.digest, ...(kiffProfile ? { kiff_profile: kiffProfile } : {}) } },
              request, preview,
            },
          };
        }
      }
    }
    // Nothing built, or a Card waiting on another app: Coach's draft as before, every check read, below.
  }
  const combined = both ? await cardsReady(ask, ask.draft!, grant, vendor, ctx, sameTaf, true) : undefined;
  if (combined && "outcome" in combined) return combined;
  if (step === "tools_and_cards" && ask.draft && combined && "draft" in combined) {
    const checked = combined;
    const id = ctx.newID();
    const pending: Pending = { step: "tools_and_cards", grant: grant.id, vendor, draft: ask.draft, version: checked.draft.version, made: ctx.now.toISOString(), key: "critical" };
    await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
    await noteSending(grant, ctx);
    return {
      outcome: "sign",
      ask: {
        id, step: "tools_and_cards", scheme: "kiff.requests.v1", message: "",
        reason: W.reasonConnect(appNameOf(grant) || vendor, await nameOf(ctx, grant.request.agent, grant.agent_name)), key: "critical",
        planque: { grant: grant.id, body: { digest: grant.digest, ...(kiffProfile ? { kiff_profile: kiffProfile } : {}) } },
        kiff: { draft: ask.draft, version: checked.draft.version },
      },
    };
  }
  // A key grant whose Card is drafted already: the key and the Card under one fingerprint (docs/secure-connection.md),
  // once both services take kiff.requests.v1. The phone builds both requests and signs their two hashes.
  if (step === "key_and_cards" && ask.draft && combined && "draft" in combined) {
    const checked = combined;
    const id = ctx.newID();
    const pending: Pending = { step: "key_and_cards", grant: grant.id, vendor, draft: ask.draft, version: checked.draft.version, made: ctx.now.toISOString(), key: "critical" };
    await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
    await noteSending(grant, ctx);
    return {
      outcome: "sign",
      ask: {
        id, step: "key_and_cards", scheme: "kiff.requests.v1", message: "",
        reason: W.reasonConnect(appNameOf(grant) || vendor, await nameOf(ctx, grant.request.agent, grant.agent_name)), key: "critical",
        planque: { grant: grant.id, body: { digest: grant.digest, ...(kiffProfile ? { kiff_profile: kiffProfile } : {}) } },
        kiff: { draft: ask.draft, version: checked.draft.version },
      },
    };
  }
  const id = ctx.newID();
  // Connecting an app is routine (kiff/tafs#494): a tap inside an approval window. A card that also carries a
  // draft keeps it here, unsigned: the connection alone is signed, and the report never answers it approved
  // while that draft isn't issued, so Coach asks for its Card rather than hand over a taf no Card covers.
  const pending: Pending = { step: "connect", grant: grant.id, vendor, made: ctx.now.toISOString(), key: "window", ...(ask.draft ? { draft: ask.draft, ...(ask.shown_draft ? { version: ask.shown_draft } : {}) } : {}) };
  await ctx.store.put(keyOf(ctx.tenant, ctx.taf, ctx.component, id), pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
  await noteSending(grant, ctx);
  return {
    outcome: "sign",
    ask: {
      id, step: "connect", message: `tafs.connect.v1|${ctx.tenant}|${grant.id}|${grant.digest}`, reason: W.reasonConnect(appNameOf(grant) || vendor, await nameOf(ctx, grant.request.agent, grant.agent_name)), key: "window",
      planque: { grant: grant.id, body: { digest: grant.digest, ...(kiffProfile ? { kiff_profile: kiffProfile } : {}) } },
    },
  };
}

/**
 * The grant's tools that send outside the company, as its profile says (or, on an API-key connection, planque's text
 * fields: sendingProfileOf), noted for its taf's agent as the owner is
 * about to sign (gap 14): Coach's result is checked against them. Read as the phone, so only here, and each Approve
 * of the grant replaces its entry, so a later connection's sending tool counts.
 */
async function noteSending(grant: ApprovalGrant, ctx: DecideContext): Promise<void> {
  if (typeof grant.request.agent !== "string" || !grant.request.agent) return;
  await noteSendingOutside(ctx.store, ctx.tenant, grant.request.agent, grant.id, sendingProfileOf(grant.request), ctx.now);
}

/** What the phone reports came of the call it made with the signature. */
export interface Report {
  result: "connected" | "listed" | "confirmed" | "sign_in_closed" | "no_code" | "not_connected" | "failed";
  /** planque's status, for `not_connected`. */
  status?: string;
  /** The error, in the phone's words, for `failed`. */
  why?: string;
  /** built_cards: the draft KIFF made from the signed request, as KIFF answered the phone. */
  draft?: string;
}

const RESULTS = new Set(["connected", "listed", "confirmed", "sign_in_closed", "no_code", "not_connected", "failed"]);

export function reportOf(body: Record<string, unknown>): Report {
  const result = typeof body.result === "string" ? body.result : "";
  if (!RESULTS.has(result)) throw new ApprovalError(400, "send what came of the call: connected, listed, confirmed, sign_in_closed, no_code, not_connected or failed");
  const r: Report = { result: result as Report["result"] };
  if (typeof body.status === "string" && body.status.length <= 64) r.status = body.status;
  if (typeof body.why === "string" && body.why.trim()) r.why = body.why.trim().slice(0, 500);
  if (typeof body.draft === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(body.draft)) r.draft = body.draft;
  return r;
}

export interface ReportContext extends DecideContext {
  /**
   * The request as the device signed it: its method, path and raw body, and its KIFF-Device-Signature, or the
   * passkey assertion a computer approves with (KIFF-Passkey-Assertion, as sent): exactly one of the two.
   */
  /**
   * The signed request. `ask` is the computer's ask the phone answers with it (`Kiff-Ask`, design/add-this-mac.md), sent
   * on to KIFF so it can close that ask; only when the request carries one, since KIFF refuses a field it doesn't know.
   */
  signed: { method: string; uri: string; body: string; signature: string; passkey?: string; ask?: string };
}

/** KIFF's code for a refused signature (`error`, as its 400s and 403s send it), or "" when it sent none it could read. */
async function kiffCode(res: Response): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  return typeof body.error === "string" ? body.error : "";
}

/**
 * KIFF's refusal of a device's signature, in the person's words and with KIFF's code, so the app and the person
 * hear why: a view-only device, a session that can't sign for it, a passkey this session doesn't approve with, a
 * clock that's off, or a signature that didn't check out. Said of "this device", whichever it is (a phone, a tablet,
 * a computer), never "this phone". A code tafs cloud doesn't know reads as a signature that didn't check out.
 */
export function signRefusal(status: number, code: string, W: ReturnType<typeof approvalWords>): ApprovalError {
  switch (code) {
    case "view_only": return new ApprovalError(403, W.signViewOnly, code);
    case "device_session_required": return new ApprovalError(403, W.signSession, code);
    case "passkey_not_this_session": return new ApprovalError(403, W.signPasskey, code);
    case "signed_at_out_of_range": return new ApprovalError(400, W.signClock, code);
    default: return new ApprovalError(status === 400 ? 400 : 403, W.signInvalid, "signature_invalid");
  }
}

/**
 * Asks KIFF whether this device signed the report, with the device's own session
 * (`POST /v1/me/device-signature`): tafs cloud holds no device key and checks
 * no signature itself. Each signed report is taken once. KIFF also says which
 * key signed and, for a signature made inside an approval window, whether that
 * window is open (kiff/tafs#494). The report itself is the device key's, as it
 * always was: the fingerprint went on the call it reports (KIFF takes a draft's
 * confirm only from the approval key, planque its approvals as its kind says),
 * and `settle` reads what holds there. What's refused here is a report signed
 * inside a window for a critical ask, since that phone took the window path for
 * a critical call, and a window that has ended.
 */
export async function checkSigned(ctx: Pick<ReportContext, "signed" | "fetch" | "kiffBase" | "token" | "lang"> & Partial<ReportContext>, key: "window" | "critical" | "approval" = "window"): Promise<void> {
  const W = approvalWords(ctx.lang);
  const { signed } = ctx;
  // A computer approves with its passkey (docs/computer-passkeys.md), sent as KIFF took it from the gateway: KIFF
  // checks it in place of a device signature, takes each once, and answers it as the approval key with no window.
  // KIFF takes one or the other, never both, so a request carrying both is refused before KIFF is asked.
  const passkey = signed.passkey ?? "";
  if (signed.signature && passkey) throw new ApprovalError(400, W.signBoth, "signature_twice");
  if (!signed.signature && !passkey) throw new ApprovalError(403, W.signMissing, "signature_missing");
  let res: Response;
  try {
    res = await ctx.fetch(`${ctx.kiffBase ?? KIFF_API}/v1/me/device-signature`, {
      method: "POST",
      headers: { authorization: `Bearer ${ctx.token}`, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ method: signed.method, uri: signed.uri, body_sha256: createHash("sha256").update(signed.body, "utf8").digest("hex"),
        ...(passkey ? { passkey } : { signature: signed.signature }), ...(signed.ask ? { ask: signed.ask } : {}) }),
    });
  } catch {
    throw new ApprovalError(502, W.signUnchecked, "signature_unchecked");
  }
  if (res.status === 403 || res.status === 400) throw signRefusal(res.status, await kiffCode(res), W);
  if (res.status === 409) throw new ApprovalError(409, W.signTaken, "signature_taken");
  if (res.status === 401) throw new KIFFError(401, "KIFF did not accept this sign-in");
  if (!res.ok) throw new ApprovalError(502, W.signUnchecked, "signature_unchecked");
  // KIFF's answer also carries a one-minute device grant (`grant`, `grant_until`): the writes a
  // service like the gateway then makes for the phone. tafs cloud makes none and must not use
  // it, so only `signed` is read; the grant is dropped here and never kept or passed on.
  const out = (await res.json().catch(() => ({}))) as { signed?: unknown; key?: unknown; window?: { open?: unknown } };
  if (out.signed !== true) throw new ApprovalError(403, W.signInvalid, "signature_invalid");
  // Only the approval key, behind the fingerprint: a Coach drive's start (kiff/tafs#544).
  if (key === "approval" && (out.key !== "critical" || out.window)) throw new ApprovalError(403, W.driveKey, "critical_key_required");
  if (!out.window) return; // signed outside a window: as every report before (the device key's, v1)
  if (key === "critical") throw new ApprovalError(403, W.criticalKey, "critical_key_required");
  if (out.key === "device" && out.window.open !== true) throw new ApprovalError(403, W.windowClosed, "window_required");
}

/** The outcome of a reported approval: Coach's answer and the card's note. */
export interface Outcome {
  answer: "approved" | `failed: ${string}`;
  note?: string;
  /**
   * Approved with a connection's tools: their names in KIFF and the agent they're for, so that taf keeps them (Taf.tools)
   * and its dial can name them. A taf moved to a new connection of an app reads with that connection's tools from then on.
   */
  connection?: { agent: string; tools: string[] };
  /**
   * A report of an ask another report settled already (a phone that reported from the sign-in's return and again after
   * its fingerprint): the outcome that settled it, said again. Coach heard it once, so nothing is told or kept again.
   */
  again?: true;
}

/** A connected grant's tools as KIFF names them, and its taf's agent; nothing when the grant names neither. */
function connectionOf(grant: ApprovalGrant | undefined): Pick<Outcome, "connection"> {
  const agent = typeof grant?.request.agent === "string" ? grant.request.agent : "";
  // A tool asked for with no name is planque's `toolKey`: the vendor's name, cut to 59, and the grant's suffix.
  const named = (t: { tool?: string; name?: string }) => t.name || (t.tool && grant ? t.tool.slice(0, 59) + grantSuffix(grant.id) : "");
  const tools = [...new Set((grant?.request.tools ?? []).map(named).filter((n): n is string => !!n))];
  return agent && tools.length ? { connection: { agent, tools } } : {};
}

/**
 * Settles a reported approval: KIFF checks the phone signed the report, then
 * planque or KIFF says what came of the call. `approved` only when the service
 * holds it; else `failed: <why>`, in tafs cloud's words.
 */
export async function settle(askID: string, report: Report, ctx: ReportContext): Promise<Outcome> {
  const key = keyOf(ctx.tenant, ctx.taf, ctx.component, askID);
  const pending = ID.test(askID) ? ((await ctx.store.get(key)) as Pending | undefined) : undefined;
  const outcome = await settleAsk(askID, report, ctx);
  if (outcome.again) return outcome;
  // What settled it, kept as long as an ask is: a later report of the same ask answers it again, never "no approval waits".
  // Signed with the key the ask asked for, as the report that settled it was.
  const { connection: _c, ...said } = outcome;
  const signedWith = pending?.reask ? "window" : pending?.key ?? "window";
  await ctx.store.put(`${key}#settled`, { ...said, key: signedWith }, new Date(ctx.now.getTime() + ASK_KEPT_MS)).catch(() => undefined);
  // The Card this conversation approved for the connection: no other draft over it is approved here (redraftRefusal).
  // The waiting app approved with the draft it waited for: its note has done its work (liveWaitingDraft would also see
  // the draft confirmed; this saves the read).
  if (outcome.answer === "approved" && pending?.draft) {
    const note = (await ctx.store.get(waitingDraftKey(ctx.tenant, pending.grant)).catch(() => undefined)) as Partial<WaitingDraft> | undefined;
    if (note?.draft === pending.draft) await ctx.store.remove(waitingDraftKey(ctx.tenant, pending.grant)).catch(() => undefined);
  }
  if (outcome.answer === "approved" && pending?.draft && ctx.session) {
    await ctx.store.put(approvedDraftKey(ctx.tenant, ctx.taf, ctx.session, pending.grant), { draft: pending.draft, at: ctx.now.toISOString() },
      new Date(ctx.now.getTime() + APPROVED_DRAFT_KEPT_MS));
  }
  return outcome;
}

/** How long a conversation's approved Card is remembered: past any set-up's end. */
export const APPROVED_DRAFT_KEPT_MS = 7 * 24 * 3600_000;

/**
 * A setup's hand-off is approved in the job's one approval, never a second: its approval card names the tafs the new taf
 * hands its result to (`hands_off`), each another taf the person may give work to. tafs cloud draws the line the owner reads
 * (markHandsOff), keeps the exact list by the draft before the phone is asked to sign it (keepHandsOff), and makes the taf
 * with it (handler.ts handsOffAt). A later change goes through the dial, as any.
 */
export const HANDS_OFF_MAX = 2;
/** The words an app draws whole on an approval card (they cut at 160): a hand-off's line is first and within them. */
export const HANDS_OFF_WORDS_MAX = 160;

/** The whole sentences of `words` that fit in `room`, from its start: "" when the first one doesn't. */
export function sentencesWithin(words: string, room: number, lang?: string): string {
  let end = 0;
  for (const s of new Intl.Segmenter(lang, { granularity: "sentence" }).segment(words)) {
    const to = s.index + s.segment.trimEnd().length;
    if (to > room) break;
    end = to;
  }
  return words.slice(0, end);
}

/** The hand-off a draft was put to the phone's signature with, none included (keepHandsOff): `{hands_off, at}`. */
export const approvedHandsOffKey = (tenant: string, draft: string) => `${tenant}#approved-hands-off#${draft}`;

/** Whether two hand-offs name the same tafs, in any order. */
export const sameHandsOff = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((id) => b.includes(id)) && b.every((id) => a.includes(id));

/** Refused when the card's hand-off isn't tafs it may name: more than HANDS_OFF_MAX, a repeat, or one this person can't give work to. */
async function handsOffRefused(ask: ApprovalAsk, ctx: DecideContext): Promise<Decision | undefined> {
  const ids = ask.card?.hands_off;
  if (!ids?.length) return undefined;
  const W = approvalWords(ctx.lang);
  // The hand-off is this card's draft's: a phone that asks to sign another draft on it is asked to read the card again.
  if (ask.draft && ask.card?.draft !== ask.draft) return { outcome: "read_again", note: W.outOfDate, code: "out_of_date" };
  const live = ctx.handOffTafs ? await ctx.handOffTafs().catch(() => undefined) : undefined;
  if (!live) return { outcome: "read_again", note: W.cardsUnread, code: "hands_off_unread" };
  const unknown = ids.length > HANDS_OFF_MAX || new Set(ids).size !== ids.length || ids.some((id) => !live.some((t) => t.id === id));
  if (unknown) return { outcome: "answered", answer: `failed: ${HANDS_OFF_REFUSED}`, note: W.handsOffRefused, code: "hands_off_unknown" };
  // A line too long for the apps to draw whole is never approved: the owner would sign one cut short. Coach names fewer.
  const line = W.handsOff(ids.map((id) => live.find((t) => t.id === id)!.name));
  if (line.length > HANDS_OFF_WORDS_MAX) return { outcome: "answered", answer: `failed: ${HANDS_OFF_REFUSED}`, note: W.handsOffRefused, code: "hands_off_long" };
  // The owner approves a hand-off only once the card's read drew its whole line for them (markHandsOff): a read with no
  // signs, or none yet, drew nothing, so the card is read again, never approved over words never shown.
  const shown = (await ctx.store.get(handsOffShownKey(ctx.tenant, ctx.taf, ctx.component)).catch(() => undefined)) as { hands_off?: unknown } | undefined;
  const drawn = Array.isArray(shown?.hands_off) ? shown!.hands_off as unknown[] : [];
  if (!sameHandsOff(drawn, ids)) return { outcome: "read_again", note: W.cardsUnread, code: "hands_off_unread" };
  return undefined;
}

/** What Coach hears of a hand-off that names a taf this person can't give work to. */
export const HANDS_OFF_REFUSED = `hands_off names a taf this person can't give work to, names one twice, or names more than ${HANDS_OFF_MAX}: name each by its id in the line of the tafs this person sees, never Setup; show the approval again that way.`;

/** What Coach hears when a draft was put to a signature with another hand-off than its card names now. */
export const HANDS_OFF_FIXED = "this draft was already put to the owner's approval with another hand-off, or with none, and a draft's hand-off doesn't change after that: draft the taf's Cards again and show an approval with the new draft and this hand-off.";
/** The same for a draft KIFF issued: its approval stands, so no new draft; the taf is made as approved, and its dial changes it. */
export const HANDS_OFF_APPROVED = "this draft's Cards were approved already with another hand-off, or with none, and that approval stands: hand the taf over with the draft, leaving hands_off out, tell the owner it's made without this change, and change where its results go on the taf's dial.";

/**
 * Keeps the hand-off the phone is about to sign the draft's Cards with, none included, before the ask goes out: the taf made
 * from the draft reads it here (handler.ts handsOffAt), whether or not the phone's report ever comes. The write failing gives
 * no ask, so nothing is signed that tafs cloud doesn't hold. The first ask of a draft fixes its hand-off, since its phone may
 * still sign it: a later card of that draft naming another is refused. A connection alone approves no Cards and keeps none.
 * A draft KIFF issued is "already approved" only with the hand-off it was signed with.
 */
async function keepHandsOff(ask: ApprovalAsk, ctx: DecideContext, decision: Decision): Promise<Decision> {
  if (!ask.card || !ask.draft) return decision;
  const signs = decision.outcome === "sign" && decision.ask.step !== "connect";
  if (!signs && !(decision.outcome === "answered" && decision.code === "already_approved")) return decision;
  const named = ask.card.hands_off ?? [];
  const key = approvedHandsOffKey(ctx.tenant, ask.draft);
  if (signs && await ctx.store.putAt(key, { hands_off: named, at: ctx.now.toISOString() }, new Date(ctx.now.getTime() + APPROVED_DRAFT_KEPT_MS), 0)) return decision;
  const kept = (await ctx.store.get(key)) as { hands_off?: unknown } | undefined;
  if (sameHandsOff(Array.isArray(kept?.hands_off) ? kept.hands_off : [], named)) return decision;
  const W = approvalWords(ctx.lang);
  return signs ? { outcome: "answered", answer: `failed: ${HANDS_OFF_FIXED}`, note: W.outOfDate, code: "hands_off_fixed" }
    : { outcome: "answered", answer: `failed: ${HANDS_OFF_APPROVED}`, note: W.alreadyApproved, code: "hands_off_approved" };
}

/** What a card's read drew for its hand-off (markHandsOff): the list the owner read, whole, before they signed. */
export const handsOffShownKey = (tenant: string, taf: string, component: string) => `${tenant}#hands-off-shown#${taf}#${component}`;

/** KIFF's id of Setup's read Card on a connection (kiff/cloud SetupReadsCardID): one Card per grant, issued again whole. */
export const setupReadsCardID = (grant: string) => `setup-reads-${grant}`;

/**
 * Whether KIFF issued Setup's read Card again for this re-ask: read from KIFF with the owner's session, never from what
 * the phone sends. KIFF writes a re-ask's digest (`reask`) on the revision it issues for an approve of that re-ask, which
 * only the approval key signs (kiff/cloud#638), and no other route writes Setup's read Card. So: a revision of this
 * grant's Setup read Card naming this re-ask's digest, made at or after the ask, holding exactly the re-ask's reads. A
 * revision naming no re-ask never counts. No Card is false; any other failure throws, for the caller to keep the ask.
 */
async function setupReadsProof(ctx: Pick<ReportContext, "token" | "fetch" | "kiffBase">, grant: string, pending: Pending): Promise<boolean> {
  let statement: { revisions?: Array<{ changed_at?: unknown; reask?: unknown; grants?: Array<{ action?: unknown }> | null }>; revisions_error?: unknown };
  try {
    statement = await askKIFF(ctx.token, "GET", `/v1/me/mandates/${encodeURIComponent(setupReadsCardID(grant))}/statement`, undefined, ctx.fetch, ctx.kiffBase ?? KIFF_API);
  } catch (err) {
    if (err instanceof KIFFError && err.status === 404) return false;
    throw err;
  }
  // KIFF couldn't read the Card's history: unknown, not empty (kiff/cloud mandates.go), so unread, never "no Card".
  if (statement.revisions_error !== undefined) throw new KIFFError(502, "KIFF couldn't read Setup's read Card's revisions");
  const made = Date.parse(pending.made);
  const want = [...(pending.reaskTools ?? [])].sort().join("\n");
  if (!want) return false;
  return (statement.revisions ?? []).some((r) => {
    const at = typeof r.changed_at === "string" ? Date.parse(r.changed_at) : NaN;
    const tools = (r.grants ?? []).map((g) => g.action).filter((a): a is string => typeof a === "string").sort().join("\n");
    return r.reask === pending.reask && at >= made && tools === want;
  });
}

/** At most this many tools in one read of KIFF's view of Setup's read Card (kiff/cloud previewSetupReads takes 1 to 10). */
const SETUP_READS_VIEW_MAX = 10;

/**
 * The reads a connection's re-ask names that Setup's read Card can't open, when that's every one of them; otherwise none.
 * KIFF's own view of the Card the re-ask's approve would issue (GET /v1/me/setup-reads/preview, kiff/cloud
 * setup_reads_kinds.go), read with the person's session, as their phone reads it before drawing the card. A tool KIFF
 * doesn't know is closed there ("unknown is closed", `gate: closed`), and the person can open it only by saying it only
 * reads, which KIFF offers where it puts `kind_floor: read` on its grant (setupReadsOffers). So a re-ask whose every grant
 * is closed with no such offer opens nothing, whatever the person taps. Any grant KIFF opens or offers, or a view that
 * doesn't name every tool, is not that: none. Nothing the person or Coach says is read, only the Card's own gates. A view
 * not read (an error, more tools than one read takes) throws or answers none: never a verdict on its own.
 */
export async function setupReadsNothingOpens(ctx: Pick<ReportContext, "token" | "fetch" | "kiffBase">, grant: ApprovalGrant): Promise<string[] | undefined> {
  const asked = grant.status === "connected" ? grant.setup_reads_ask : undefined;
  const tools = [...new Set((asked?.tools ?? []).filter((t) => typeof t === "string" && t.trim()))];
  if (!asked?.digest || tools.length === 0 || tools.length > SETUP_READS_VIEW_MAX) return undefined;
  const query = new URLSearchParams([["grant", grant.id], ...tools.map((t) => ["tool", t] as [string, string])]);
  const view = await askKIFF<{ grants?: unknown }>(ctx.token, "GET", `/v1/me/setup-reads/preview?${query}`, undefined, ctx.fetch, ctx.kiffBase ?? KIFF_API);
  const grants = (Array.isArray(view.grants) ? view.grants : []) as Array<{ action?: unknown; gate?: unknown; kind_floor?: unknown }>;
  const closed = new Set<string>();
  for (const g of grants) {
    if (typeof g.action !== "string") return undefined;
    if (g.gate !== "closed" || g.kind_floor === "read") return undefined;
    closed.add(g.action);
  }
  return tools.every((t) => closed.has(t)) ? tools : undefined;
}

/**
 * A re-ask whose reads Setup's read Card can't open (setupReadsNothingOpens), answered as the chat is read: Coach hears
 * why, and the owner's note is the first sentence a re-ask that set nothing up reads. The card is answered with it, never drawn with
 * Approve, so no fingerprint is spent on a Card that opens nothing. Coach goes on without those reads and says so. None
 * for any other approval, or when KIFF's view says something can open.
 */
/** Whether an approval's answer is a re-ask's reads that open nothing (reaskNothingOpensOnRead): no tap was made. */
export function nothingOpensAnswer(answer: unknown): boolean {
  return typeof answer === "string" && /^failed: Setup can't read .{1,2000} on .{1,200}: KIFF's view of Setup's read Card has /.test(answer);
}

export async function reaskNothingOpensOnRead(grant: ApprovalGrant, ctx: Pick<ReportContext, "token" | "fetch" | "kiffBase" | "lang">): Promise<{ answer: `failed: ${string}`; note: string; code: string } | undefined> {
  const tools = await setupReadsNothingOpens(ctx, grant);
  if (!tools) return undefined;
  const vendor = vendorOf(grant);
  const one = tools.length === 1;
  return {
    answer: `failed: Setup can't read ${tools.join(", ")} on ${vendor}: KIFF's view of Setup's read Card has ${one ? "it" : "each of them"} closed, with no "It only reads" to offer, so approving it opens nothing, whatever the owner taps. Don't ask the owner to approve it again; set the taf up without reading ${one ? "it" : "them"}, and tell the owner Setup couldn't be given ${one ? "it" : "those reads"}`,
    // The first sentence alone: Coach was just told to go on without those reads, so no "Next" for the owner to ask it.
    note: approvalWords(ctx.lang).readsNotSetUpAlone(vendor),
    code: "setup_reads_nothing_opens",
  };
}

/** The outcome an earlier report of this ask settled it with, while an ask is kept; none for an ask never settled. */
async function settledBefore(key: string, ctx: ReportContext): Promise<{ outcome: Outcome; key: "window" | "critical" | "approval" } | undefined> {
  const kept = (await ctx.store.get(`${key}#settled`).catch(() => undefined)) as (Partial<Outcome> & { key?: unknown }) | undefined;
  if (typeof kept?.answer !== "string" || !(kept.answer === "approved" || kept.answer.startsWith("failed: "))) return undefined;
  const signedWith = kept.key === "critical" || kept.key === "approval" ? kept.key : "window";
  return { outcome: { answer: kept.answer as Outcome["answer"], ...(typeof kept.note === "string" ? { note: kept.note } : {}), again: true }, key: signedWith };
}


/**
 * The built set's report (built_cards, or a combined step that signed it, E4 3a′): "approved" only on KIFF's own record that
 * the draft it made from the signed request is issued, for this agent, holding every term signed; Coach's replaced draft is
 * discarded while KIFF still has it as a draft. Otherwise what the card says.
 */
async function builtDraftHeld(report: Report, pending: Pending, ctx: ReportContext, W: ReturnType<typeof approvalWords>): Promise<"approved" | Exclude<Outcome, { answer: "approved" }>> {
  // The draft the phone names is never Coach's own (that one was never signed here), and KIFF's record of it must hold every
  // term of the Cards signed and replace Coach's draft at the version checked: an older issued draft of the same agent, one
  // that replaces nothing or another draft, isn't this approval. KIFF marks Coach's draft replaced and moves its claim, so
  // the taf is made from it as before, and nothing here discards it.
  const named = report.draft && report.draft !== pending.draft ? report.draft : undefined;
  const draft = named ? await draftInfo(ctx.token, named, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now) : undefined;
  const replacesPending = draft?.replaces?.draft === pending.draft && draft?.replaces?.version === pending.version;
  const held = draft ? heldWhy(draft.cards, pending.signed_cards, pending.openings_digest) : undefined;
  if (draft && issued(draft.status) && draft.agent === pending.agent && !held && replacesPending) {
    return "approved";
  }
  // Which check refused, by ids and field paths alone, never a figure: the next run says it (bench 06, 20 Dec).
  if (draft) console.log(JSON.stringify({ event: "built_report_refused", step: pending.step, status: draft.status, agent: draft.agent === pending.agent, replaces: replacesPending, ...(held ? { card: held.card, path: held.path } : {}) }));
  if (draft && issued(draft.status) && draft.agent === pending.agent) {
    // KIFF has the draft, issued, but not with the Cards signed: say what it is, never that there's none.
    return { answer: `failed: ${W.cardsNotIssued(W.draftIs(draft.status))}`, note: W.cardsNotIssued(W.draftIs(draft.status)) };
  }
  const why = report.result === "failed" && report.why ? report.why : draft ? W.draftIs(draft.status) : W.noDraft;
  return { answer: `failed: ${W.cardsNotIssued(why)}`, note: W.cardsNotIssued(why) };
}


/**
 * Whether KIFF's record of a draft holds the Cards tafs cloud gave the phone to sign: each signed Card is there by its id,
 * with every field it was signed with, equal (KIFF may add fields of its own beside them, never change one). None signed,
 * or none read, holds nothing. Why not, when not (heldWhy).
 */
export function holdsSigned(read: readonly unknown[] | undefined, signed: readonly unknown[] | undefined, openingsDigest?: string): boolean {
  return heldWhy(read, signed, openingsDigest) === undefined;
}

/**
 * Where KIFF's record departs from the Cards signed, as a Card id and a field path (ids and names, never a figure), or
 * undefined where it holds them.
 *
 * KIFF adds two things at create (cloud draft_openings.go), both in the openings digest the preview showed and the phone
 * signed: its guard (KIFFGuard), an aggregate of its own on a Card that had none, and an irreversible tool's openings, in a
 * grant that named none. Those are read past only when the digest recomputed from them is the one signed: the tag alone is
 * never the proof. Every signed entry stays there, in its place and equal; nothing is removed, reordered or raised, and
 * nothing else is added (bench 06, 20 Dec: a confirmed built draft read as not issued).
 */
export function heldWhy(read: readonly unknown[] | undefined, signed: readonly unknown[] | undefined, openingsDigest?: string): { card: string; path: string } | undefined {
  if (!read || !signed?.length) return { card: "", path: read ? "signed" : "read" };
  const lines: string[] = [];
  const guarded: number[] = [];
  // KIFF's per-Card lines, after every opening, each Card's in the Cards' order: the on_exceed it filled, then its fills
  // from a tool's data.
  const totals: string[] = [];
  let why: string | undefined;
  const within = (want: unknown, got: unknown, path: string, adds?: { card: string; action?: string; index: number }): boolean => {
    const key = path.slice(path.lastIndexOf(".") + 1);
    if (Array.isArray(want)) {
      if (!Array.isArray(got)) { why = path; return false; }
      let theirs = got;
      if (key === "aggregates" && adds && !want.some(isKiffsGuard)) {
        const guards = got.filter(isKiffsGuard);
        if (guards.length > 1) { why = path; return false; }
        if (guards.length === 1) { theirs = got.filter((a) => !isKiffsGuard(a)); guarded.push(adds.index); }
      }
      // KIFF appends its one-per-object count to a Card that had none (cloud draftOnePerObject): read past only after the
      // signed entries, in KIFF's shape, and through the digest, as Go writes the aggregate (contract.CardAggregate).
      if (key === "aggregates" && adds && theirs.length > want.length && theirs.slice(want.length).every(isKiffsData)) {
        // As KIFF appended it, before any field its view serves beside it ("measure"): its one shape, with the record's per.
        for (const a of theirs.slice(want.length) as Array<{ per?: unknown }>) {
          totals.push(goJSON(["total", adds.card, goJSON({ quantity: "count", limit: 1, window: "lifetime", per: str(a.per), origin: "data" })]));
        }
        theirs = theirs.slice(0, want.length);
      }
      if (key === "opens" && adds?.action !== undefined && want.length === 0 && got.length > 0) {
        for (const o of got as Array<{ class?: unknown; argument?: unknown; value?: unknown }>) {
          lines.push(goJSON(["opening", adds.card, adds.action, str(o?.class), str(o?.argument), str(o?.value)]));
        }
        theirs = [];
      }
      if (theirs.length !== want.length) { why = path; return false; }
      return want.every((w, i) => within(w, theirs[i], `${path}.${i}`, key === "grants" && adds ? { ...adds, action: str((w as { action?: unknown })?.action) } : undefined));
    }
    if (want && typeof want === "object") {
      if (!got || typeof got !== "object" || Array.isArray(got)) { why = path; return false; }
      // A key the signed entry left out is read as empty where KIFF may add to it: a grant's openings, a Card's aggregates.
      // So what KIFF put there goes through the same digest, or is refused, never past unseen (an opening widens).
      const entries = Object.entries(want as Record<string, unknown>);
      const at = (k: string) => adds && !(k in (want as object)) && k in (got as object);
      if (adds?.action !== undefined && at("opens")) entries.push(["opens", []]);
      if (adds && adds.action === undefined && path === "card" && at("aggregates")) entries.push(["aggregates", []]);
      return entries.every(([k, w]) =>
        within(w, (got as Record<string, unknown>)[k], `${path}.${k}`, k === "aggregates" || k === "grants" || k === "opens" ? adds : undefined));
    }
    if (want !== got) { why = path; return false; }
    return true;
  };
  const byID = new Map(read.map((c) => [(c as { id?: unknown })?.id, c] as const));
  // KIFF adds no Card to a draft: its record holds exactly the Cards signed, by id, none more.
  const signedIDs = new Set(signed.map((c) => (c as { id?: unknown })?.id));
  const extra = read.find((c) => !signedIDs.has((c as { id?: unknown })?.id));
  if (extra) return { card: str((extra as { id?: unknown }).id), path: "card" };
  const missing = signed.find((c) => !byID.has((c as { id?: unknown })?.id));
  if (missing || read.length !== signed.length) return { card: str((missing as { id?: unknown } | undefined)?.id), path: "card" };
  for (const [index, c] of signed.entries()) {
    const id = (c as { id?: unknown })?.id;
    if (typeof id !== "string" || !byID.has(id)) return { card: typeof id === "string" ? id : "", path: "card" };
    // What happens past the Card's figures, where the signed Card left it to KIFF: KIFF fills it, and lines it first in this
    // Card's part of the digest, before its totals (cloud openingsDigest). Read past only through that line.
    const got = byID.get(id) as { on_exceed?: unknown } | undefined;
    const filled = !str((c as { on_exceed?: unknown }).on_exceed).trim() && typeof got?.on_exceed === "string" && got.on_exceed ? got.on_exceed : undefined;
    if (filled) totals.push(goJSON(["on_exceed", id, filled]));
    if (!within(c, byID.get(id), "card", { card: id, index })) return { card: id, path: why ?? "card" };
  }
  // What KIFF added is what the phone signed it would add, or nothing is read past: openings, then its totals, then guards.
  lines.push(...totals);
  for (const i of guarded) {
    const g = KIFF_GUARD_DIGEST;
    lines.push(goJSON(["guard", i, str((signed[i] as { id?: unknown })?.id), g.quantity, g.limit, g.window, g.origin]));
  }
  // KIFF's record is what the signed digest said KIFF would add, no more and no less: nothing added is the digest of no
  // lines, so a digest that promised an addition the record lacks is refused too. No digest kept, nothing may be added.
  const digest = `sha256:${createHash("sha256").update(lines.map((l) => `${l}\n`).join("")).digest("hex")}`;
  if (openingsDigest !== undefined ? digest !== openingsDigest : lines.length > 0) return { card: "", path: "openings_digest" };
  return undefined;
}

/** The openings digest a built request's signed body carries (KIFF's preview's), or none. */
function digestOf(request: { body?: unknown }): string | undefined {
  const d = (request.body as { openings_digest?: unknown } | undefined)?.openings_digest;
  return typeof d === "string" && d ? d : undefined;
}

/** KIFF's guard as its digest lines it (mandate.KIFFGuard), read from KIFF's own grammar (KIFF_GUARD), never a literal. */
export const KIFF_GUARD_DIGEST = { quantity: KIFF_GUARD.quantity, limit: KIFF_GUARD.limit, window: KIFF_GUARD.window, origin: "guard" } as const;

/** A JSON line as Go's encoding/json writes it: <, >, & and the two line separators escaped, so a digest matches KIFF's. */
function goJSON(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

async function settleAsk(askID: string, report: Report, ctx: ReportContext): Promise<Outcome> {
  const W = approvalWords(ctx.lang);
  if (!ID.test(askID)) throw new ApprovalError(404, "no approval waits for that answer");
  const key = keyOf(ctx.tenant, ctx.taf, ctx.component, askID);
  const pending = (await ctx.store.get(key)) as Pending | undefined;
  if (!pending || !pending.step) {
    // Settled by an earlier report of it: that outcome again, once KIFF says this phone signed this report too.
    const settled = await settledBefore(key, ctx);
    if (settled) {
      await checkSigned(ctx, settled.key);
      return settled.outcome;
    }
    throw new ApprovalError(404, "no approval waits for that answer");
  }
  // Setup's reads asked again: the approval key signs planque's approve, which KIFF checks before it issues the read Card
  // again, and that Card is the proof below. The report only says what happened, so it's checked as a connect step's
  // report is: a device signature KIFF takes, outside a window or in an open one.
  await checkSigned(ctx, pending.reask ? "window" : pending.key ?? "window");
  // Taken once, atomically, before Coach hears anything: two signed reports of one ask that
  // arrive together settle it once; the other finds nothing waiting. A report KIFF refused
  // above spends nothing, so the phone can report again.
  if (!(await ctx.store.once(`${key}#taken`, new Date(ctx.now.getTime() + ASK_KEPT_MS)))) throw new ApprovalError(404, "no approval waits for that answer");
  await ctx.store.remove(key);
  // planque takes each signed read once (a second with the same proof is 409 signature_replayed): the grants are read
  // at most once for this report, and every step below uses that read. A read planque refused or couldn't answer puts
  // the ask back, so the phone's next report, with a new signature, settles it: never "no approval waits" for a sign-in
  // that worked (a full-scope Qonto sign-in looped the owner through it twice).
  let grantsRead: Promise<ApprovalGrant[]> | undefined;
  const readOnce = (): Promise<ApprovalGrant[]> => (grantsRead ??= readGrants(ctx.planqueBase, ctx.tenant, ctx.proof, ctx.fetch).catch(async (err: unknown) => {
    await ctx.store.put(key, pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
    await ctx.store.remove(`${key}#taken`);
    throw err;
  }));
  if (pending.step === "key_and_cards" || pending.step === "tools_and_cards") {
    // One signature, two requests: approved only when the connection server says connected and KIFF says the
    // Card is issued. A key that went in with a Card that didn't says so, and the card's next tap asks the Card alone.
    const [grants, draft] = await Promise.all([
      readOnce(),
      pending.draft ? draftInfo(ctx.token, pending.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now) : Promise.resolve(undefined),
    ]);
    const grant = grants.find((g) => g.id === pending.grant);
    // A key grant has no sign-in to list its tools after: it's connected, or the key didn't go in.
    const connected = grant?.status === "connected";
    if (connected) await noteConnected(ctx.store, ctx.tenant, grant!, ctx.now);
    // Approved only when every app the Card covers is connected: never while another app's tools still wait.
    const waiting = grant && draft?.cards ? appsWaiting(grant, sameTafOf(grant, grants), draft.cards) : [];
    // The built set signed in Coach's draft's place (E4 3a′): the Card part is KIFF's new draft the phone names, held to every
    // term signed, as on built_cards; Coach's own draft is never this approval's.
    if (pending.signed_cards) {
      if (!connected) {
        const why = report.result === "failed" && report.why ? W.failed(report.why) : W.notConnected(pending.vendor);
        return { answer: `failed: ${why}`, note: why };
      }
      const made = await builtDraftHeld(report, pending, ctx, W);
      if (made !== "approved") return made;
      const left = grant ? appsWaiting(grant, sameTafOf(grant, grants), pending.signed_cards) : [];
      if (left.length) return { answer: `failed: ${pending.vendor} is connected and its Card is issued, but ${waitsLine(left[0]!)}`, note: W.otherAppFirst(left[0]!.name) };
      return { answer: "approved", ...connectionOf(grant!) };
    }
    if (connected && draft && issued(draft.status) && waiting.length) return { answer: `failed: ${pending.vendor} is connected and its Card is issued, but ${waitsLine(waiting[0]!)}`, note: W.otherAppFirst(waiting[0]!.name) };
    if (connected && draft && issued(draft.status)) return { answer: "approved", ...connectionOf(grant) };
    if (!connected) {
      const why = report.result === "failed" && report.why ? W.failed(report.why) : W.notConnected(pending.vendor);
      return { answer: `failed: ${why}`, note: why };
    }
    const why = report.result === "failed" && report.why ? report.why : draft ? W.draftIs(draft.status) : W.noDraft;
    const unfinished = report.result === "failed" && draft?.status === "draft" ? notFinished(why) : "";
    return { answer: `failed: ${pending.vendor} is connected; ${W.cardsNotIssued(why)}${unfinished}`, note: W.cardsNotIssued(why) };
  }
  // tafs cloud's built set, signed and sent by the phone as given (3.2 step 4, way (ii)): approved only on KIFF's own record
  // that the draft it made from that signed request is issued, for this agent. KIFF checked the device's signature over the
  // exact body, so its draft is those bytes. Never the connect path's checks below, which read the grant alone.
  if (pending.step === "built_cards") {
    const made = await builtDraftHeld(report, pending, ctx, W);
    return made === "approved" ? { answer: "approved" } : made;
  }
  if (pending.step === "cards") {
    const draft = pending.draft ? await draftInfo(ctx.token, pending.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now) : undefined;
    if (draft && issued(draft.status) && draft.cards) {
      const grants = await readOnce();
      const own = grants.find((g) => g.id === pending.grant);
      const waiting = own ? appsWaiting(own, sameTafOf(own, grants), draft.cards) : [];
      if (waiting.length) return { answer: `failed: the Card is issued, but ${waitsLine(waiting[0]!)}`, note: W.otherAppFirst(waiting[0]!.name) };
    }
    if (draft && issued(draft.status)) return { answer: "approved" };
    const why = report.result === "failed" && report.why ? report.why : draft ? W.draftIs(draft.status) : W.noDraft;
    const unfinished = report.result === "failed" && draft?.status === "draft" ? notFinished(why) : "";
    return { answer: `failed: ${W.cardsNotIssued(why)}${unfinished}`, note: W.cardsNotIssued(why) };
  }
  const all = await readOnce();
  const grant = all.find((g) => g.id === pending.grant);
  // signed_in: planque holds the sign-in's token, unused, until the approving phone confirms it with planque's
  // one-use code; unconfirmed, planque revokes it. So it's "not yet", never approved and never failed: the ask waits
  // again for the phone's report after its confirm, with a new signature (this one's read is spent), and Coach hears
  // nothing yet (go-to-market job 1, 13 Nov).
  if (grant?.status === "signed_in") {
    await ctx.store.put(key, pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
    await ctx.store.remove(`${key}#taken`);
    throw new ApprovalError(409, W.confirmFirst, "sign_in_not_confirmed");
  }
  // Setup's reads asked again: approved only on KIFF's own record that it issued Setup's read Card again for this re-ask
  // (setupReadsProof), and once planque no longer waits on any re-ask (it clears it when KIFF has re-issued the Card).
  // Nothing the phone sends is that proof. The person reads which, in their words:
  //   - planque still waits on this very re-ask (KIFF refused, 502, and the re-ask waits): nothing was approved and the
  //     request is kept, so they approve it again (reask_not_approved);
  //   - planque waits on a newer re-ask (a new one replaces it): what they approved changed since it was shown, so they
  //     read it again (approval_out_of_date), never "approve again", which would fail the same way;
  //   - the connection isn't connected any more, or is gone, or planque waits on none and KIFF issued no Card for this
  //     re-ask, or the phone says planque didn't take its approve (it ended unapproved: planque drops a re-ask after a
  //     day): Coach's reads of the app couldn't be set up (step_reads_not_set_up), never "the request is kept".
  // KIFF's record unread (an error, a time-out) is never "approved": the ask waits again for the phone's next report.
  if (pending.reask) {
    const asked = grant?.status === "connected" ? grant.setup_reads_ask : undefined;
    const vendor = pending.vendor;
    // A report that planque didn't take the approve settles it unapproved: it never makes "approved", it only stops it.
    if (grant?.status === "connected" && !asked && report.result !== "connected") {
      return { answer: `failed: ${vendor}'s Setup reads asked again ended before an approve was taken; nothing was approved`, note: W.readsNotSetUp(vendor) };
    }
    if (grant?.status === "connected" && !asked) {
      let issued: boolean;
      try {
        issued = await setupReadsProof(ctx, grant.id, pending);
      } catch {
        await ctx.store.put(key, pending, new Date(ctx.now.getTime() + ASK_KEPT_MS));
        await ctx.store.remove(`${key}#taken`);
        throw new ApprovalError(502, W.tafCardsUnread, "cards_unread");
      }
      if (issued) {
        await noteConnected(ctx.store, ctx.tenant, grant, ctx.now);
        return { answer: "approved", ...connectionOf(grant) };
      }
      return { answer: `failed: ${vendor}'s Setup reads asked again ended with no read Card issued for them; nothing was approved`, note: W.readsNotSetUp(vendor) };
    }
    if (asked && asked.digest !== pending.reask) {
      return { answer: `failed: ${vendor}'s Setup reads were asked again since this was shown; nothing was approved: show the new approval, read again`, note: W.outOfDate };
    }
    if (asked) {
      const why = report.result === "failed" && report.why ? report.why : undefined;
      return { answer: `failed: ${vendor} is connected; its Setup reads asked again weren't approved again${why ? ` (${why})` : ""}; the request is kept: show the approval again`, note: W.reaskNotApproved(vendor, why) };
    }
    return { answer: `failed: ${vendor}'s Setup reads asked again ended: the connection is ${grant ? grant.status : "gone"}; nothing was approved`, note: W.readsNotSetUp(vendor) };
  }
  if (grant && (grant.status === "connected" || grant.status === "listed")) {
    await noteConnected(ctx.store, ctx.tenant, grant, ctx.now);
    // The card carried a draft that this signature didn't confirm (the combined step wasn't offered): approved
    // only once KIFF says it's issued. Otherwise the connection is said done and the Card not, as key_and_cards
    // says its half, and Coach shows the approval again, which asks the Card alone.
    if (pending.draft) {
      let draft = await draftInfo(ctx.token, pending.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now);
      // Still a draft: the same tap may be confirming it now, so it's read again before "its Card is next" is said.
      const wait = ctx.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
      for (let i = 0; i < DRAFT_SETTLE.tries && grant.status === "connected" && draft?.status === "draft"; i++) {
        await wait(DRAFT_SETTLE.ms);
        draft = (await draftInfo(ctx.token, pending.draft, ctx.fetch, ctx.kiffBase ?? KIFF_API, ctx.now)) ?? draft;
      }
      // Issued at the version the card showed, when it showed one: another version isn't the Card the owner read.
      const other = !!draft && !!pending.version && !!draft.version && draft.version !== pending.version;
      // By design (connect now, the Card next, as the card said): the connection is connected and its Card is still the
      // draft the card showed. That never reads as a failure: Coach hears to show the Card alone, and the person reads
      // "Gmail is connected. Next, its Card." (CARD_NEXT, approvalAnswerWords).
      if (grant.status === "connected" && draft && draft.status === "draft" && !other) {
        return { answer: `failed: ${pending.vendor} is connected; ${CARD_NEXT}`, note: W.connectedCardNext(pending.vendor) };
      }
      if (!draft || !issued(draft.status) || other) {
        const why = !draft ? W.noDraft : other ? W.outOfDate : W.draftIs(draft.status);
        const done = grant.status === "connected" ? "is connected" : "is signed in";
        return { answer: `failed: ${pending.vendor} ${done}; ${W.cardsNotIssued(why)}; show the approval again for its Card alone`, note: W.cardsNotIssued(why) };
      }
      // Its Card issued, but another app it covers still waits: never approved until that app's tools are too.
      const waiting = draft.cards ? appsWaiting(grant, sameTafOf(grant, all), draft.cards) : [];
      if (waiting.length) return { answer: `failed: ${pending.vendor} is connected and its Card is issued, but ${waitsLine(waiting[0]!)}`, note: W.otherAppFirst(waiting[0]!.name) };
    }
    return { answer: "approved", ...connectionOf(grant) };
  }
  const vendor = pending.vendor;
  let why: string;
  switch (report.result) {
    case "sign_in_closed": why = W.signInClosed; break;
    case "no_code": why = W.noCode(vendor); break;
    // planque's approve came back with no sign-in link and not connected: its status, as it answered.
    case "not_connected": why = W.cameBack(vendor, report.status ?? grant?.status ?? "unknown"); break;
    case "failed": why = W.failed(report.why); break;
    default: why = W.notConnected(vendor);
  }
  return { answer: `failed: ${why}`, note: why };
}
