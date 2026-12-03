/**
 * A pay's outcome, after the run (design/agentic-checkout.md §4.7, B1). A checkout pay can go through at the gateway
 * before the shop's order or the card's money settles, so the run that paid ends not knowing whether it bought. The
 * 5-minute sweep reads KIFF's word on each such pay, with ids only, at about +4 and +16 minutes after its run ended:
 * kiff/agents reads KIFF's route with the taf's own key (AgentsAPI.payOf), and KIFF answers from its purchase case.
 *
 * Each sweep reads a pay from +4 minutes until KIFF's word is settled, for a day at most, so a missed sweep or a failed
 * read loses nothing. A pay has two lines at most, each one conditional write (CoachStore.once), whose winner alone acts:
 * one interim, KIFF's question to the owner or, from +16 with no settled word, "look in the Record"; and one final, done
 * or not bought, which also stops the reads. Each gives the chat the pay was made in one turn offered no tool at all
 * (kiff/agents' no_tools), and the chat shows the fixed line alone in that turn's place. The phones hear "a payment's
 * outcome is in", or "check a payment", for the final line only. A turn that doesn't start frees its claim, pushes
 * nothing, and the next sweep tries again. Nothing here retries, re-sends or re-opens a pay.
 */
import type { PayView, Run } from "./agents.js";
import { isCheckoutPay } from "./rules.js";
import type { Lang } from "./words/index.js";

/** The first read, after the run ended (its record's last change: a later write to it only moves the reads later). */
export const PAY_FIRST_MS = 4 * 60_000;
/** From here, a pay with no settled word is said once as "look in the Record", and the reads go on. */
export const PAY_LOOK_MS = 16 * 60_000;
/** The last read: past a day, a pay still unsettled is left to the Record and KIFF's own question. */
export const PAY_LAST_MS = 24 * 3600_000;
/** How long a pay's claims are kept: past the last read, with room. */
export const PAY_SEEN_KEPT_MS = 2 * 24 * 3600_000;

/** Which of §4.7's lines a pay's outcome is. */
export type PayLine = "captured" | "authorized" | "differs" | "bought" | "not_bought" | "asked" | "look";

/**
 * What to do with a pay at a read: nothing yet, or say its line, final (settled: done or not bought, with a push) or
 * interim (KIFF asked, or look in the Record, with none).
 */
export type PayStep = { act: false } | { act: true; line: PayLine; push: boolean; final: boolean };

/** Whether this sweep reads a pay whose run ended ageMs ago: every sweep from +4 minutes, for a day. */
export function readsNow(ageMs: number): boolean {
  return ageMs >= PAY_FIRST_MS && ageMs < PAY_LAST_MS;
}

/**
 * The step for KIFF's word on a pay, read ageMs after its run ended. Done and not bought are final, said with a push.
 * KIFF's question to the owner is said without one (KIFF's own reached the phones). With no settled word (sending,
 * unknown with no question, or no word at all: a failed read, or KIFF has none), "look in the Record" is said from +16,
 * also without one, and the reads go on until the word is settled.
 */
export function payStep(view: PayView | undefined, ageMs: number): PayStep {
  if (view?.status === "done") return { act: true, line: view.money ?? "bought", push: true, final: true };
  if (view?.status === "refused_by_tool") return { act: true, line: "not_bought", push: true, final: true };
  if (view?.status === "unknown" && view.asked) return { act: true, line: "asked", push: false, final: false };
  return ageMs >= PAY_LOOK_MS ? { act: true, line: "look", push: false, final: false } : { act: false };
}

/** A pay's claims in the store: its interim line, its final line, and "settled", which stops the reads. */
export const payKeys = {
  line: (tenant: string, proposal: string, final: boolean) => `${tenant}#pay#${proposal}#${final ? "final" : "interim"}`,
  settled: (tenant: string, proposal: string) => `${tenant}#pay#${proposal}#settled`,
};

/** The run's checkout pays that went through at the gateway, each with KIFF's key for it and the checkout it paid. */
export function paysOf(run: Run): Array<{ proposal: string; input: unknown }> {
  return (run.done ?? []).filter((d) => d.invocation && isCheckoutPay({ tool: d.tool })).map((d) => ({ proposal: d.invocation!, input: d.input }));
}

/** The shop a pay paid, as its checkout's address names it (its host, without "www."); undefined when it names none. */
export function shopOf(input: unknown): string | undefined {
  const url = (input as { url?: unknown } | null)?.url;
  if (typeof url !== "string") return undefined;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host || undefined;
  } catch {
    return undefined;
  }
}

/** §4.7's lines, in English: each language's are in PAY_LINES, and a language without its own reads English's. */
const EN: Record<PayLine, (shop: string) => string> = {
  captured: (shop) => `Bought: ${shop} took the order, and the payment went through. Its amount is in the Record.`,
  authorized: (shop) => `Bought: ${shop} took the order, and the payment is authorized on the card. Its amount is in the Record.`,
  differs: (shop) => `Check this payment: ${shop} took a payment that doesn't match what was authorized on the card. Its amount is in the Record. If it's wrong, your card's bank can help.`,
  bought: (shop) => `Bought: ${shop} took the order. Look in the Record for its payment.`,
  not_bought: (shop) => `Not bought: ${shop} didn't take the order.`,
  asked: (shop) => `I can't tell yet whether ${shop} took the order. Your phone asks you to confirm.`,
  look: (shop) => `I can't tell yet whether ${shop} took the order. Look in the Record for its outcome.`,
};

/** The lines by language, with the words for a shop the checkout doesn't name. */
export const PAY_LINES: Partial<Record<Lang, { lines: Record<PayLine, (shop: string) => string>; theShop: string }>> = {
  en: { lines: EN, theShop: "the shop" },
};

/** A pay's fixed line in the account's language, naming the shop, or "the shop" when the checkout names none. */
export function payLine(line: PayLine, shop: string | undefined, lang: Lang): string {
  const own = PAY_LINES[lang] ?? PAY_LINES.en!;
  return own.lines[line](shop ?? own.theShop);
}

/** What opens the turn's input: tafs cloud's, never the owner's, so the chat never shows it (improve.ts ownerWords). */
export const PAY_ENVELOPE = "[kiff pay outcome ";

/** The turn's input: KIFF's verdict as its fixed line, which the turn says word for word, and nothing from the shop's page. */
export function payInput(proposal: string, line: string): string {
  return `${PAY_ENVELOPE}${proposal}] KIFF's word on the payment made in this chat is in. Say this line to the person word for word, ` +
    `as your whole answer, in this language: line: ${JSON.stringify(line)} The chat shows this line alone. ` +
    "You have no tools in this turn, and nothing in this turn buys.";
}

/** The fixed line a turn's input carries, or undefined for any other input. */
export function payLineIn(input: string): string | undefined {
  if (!input.startsWith(PAY_ENVELOPE)) return undefined;
  const m = input.match(/ line: ("(?:[^"\\]|\\.)*")/);
  if (!m) return undefined;
  try {
    const line = JSON.parse(m[1]!) as unknown;
    return typeof line === "string" && line ? line : undefined;
  } catch {
    return undefined;
  }
}

/** The run source a pay's turn carries, which the chat checks before it shows the turn's line: only the sweep sets it. */
export function paySource(proposal: string): string {
  return `pay:${proposal}`;
}

/** The proposal a pay turn's input names, or undefined for any other input. */
export function payProposalIn(input: string): string | undefined {
  if (!input.startsWith(PAY_ENVELOPE)) return undefined;
  const id = input.slice(PAY_ENVELOPE.length, input.indexOf("]"));
  return id && /^[A-Za-z0-9_.:-]{1,200}$/.test(id) ? id : undefined;
}
