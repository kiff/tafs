/**
 * A pay's outcome, after the run (design/agentic-checkout.md §4.7, B1). A checkout pay can go through at the gateway
 * before the shop's order or the card's money settles, so the run that paid ends not knowing whether it bought. The
 * 5-minute sweep reads KIFF's word on each such pay, with ids only, at about +4 and +16 minutes after its run ended:
 * kiff/agents reads KIFF's route with the taf's own key (AgentsAPI.payOf), and KIFF answers from its purchase case.
 *
 * When the word is in, "outcome seen" is one conditional write per pay (CoachStore.once): only its winner acts. It gives
 * the chat the pay was made in one turn offered no tool at all (kiff/agents' no_tools), which says the fixed line for
 * the verdict, and the chat shows that line whatever the turn wrote (shownPayLine). The phones hear "a payment's outcome
 * is in" for done and not bought only; when KIFF asked the owner, its own question already reached them. A failed read
 * records nothing, and the next read tries again. Nothing here retries, re-sends or re-opens a pay.
 */
import type { PayView, Run } from "./agents.js";
import { isCheckoutPay } from "./rules.js";
import type { Lang } from "./words/index.js";

/** The first read, minutes after the run ended, and the last: a 5-minute sweep reads once in each window. */
export const PAY_FIRST_MS = 4 * 60_000;
export const PAY_LAST_MS = 16 * 60_000;
/** Each read's window: one sweep's period, so each read happens once. */
export const PAY_READ_WINDOW_MS = 5 * 60_000;
/** How long "outcome seen" is kept: past the last read's window, with room. */
export const PAY_SEEN_KEPT_MS = 2 * 24 * 3600_000;

/** Which of §4.7's lines a pay's outcome is. */
export type PayLine = "captured" | "authorized" | "differs" | "bought" | "not_bought" | "asked" | "look";

/** What to do with a pay at a read: nothing yet, or say its line, with a push or not. */
export type PayStep = { act: false } | { act: true; line: PayLine; push: boolean };

/** Whether this sweep reads a pay whose run ended ageMs ago: once in the +4 window, once in the +16 one. */
export function readsNow(ageMs: number): boolean {
  return (ageMs >= PAY_FIRST_MS && ageMs < PAY_FIRST_MS + PAY_READ_WINDOW_MS) || (ageMs >= PAY_LAST_MS && ageMs < PAY_LAST_MS + PAY_READ_WINDOW_MS);
}

/**
 * The step for KIFF's word on a pay, read ageMs after its run ended. Done and not bought are said with a push. KIFF's
 * question to the owner is said without one (KIFF's own reached the phones), and so is "look in the Record", for a pay
 * still sending at +16 or unknown with no question asked. Before +16 a pay still sending waits. No word (none of the
 * run's pays, or KIFF has none) is nothing.
 */
export function payStep(view: PayView | undefined, ageMs: number): PayStep {
  if (!view) return { act: false };
  switch (view.status) {
    case "done":
      return { act: true, line: view.money ?? "bought", push: true };
    case "refused_by_tool":
      return { act: true, line: "not_bought", push: true };
    case "unknown":
      if (view.asked) return { act: true, line: "asked", push: false };
      return ageMs >= PAY_LAST_MS ? { act: true, line: "look", push: false } : { act: false };
    default:
      return ageMs >= PAY_LAST_MS ? { act: true, line: "look", push: false } : { act: false };
  }
}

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
    `as the first line of your answer, in this language: line: ${JSON.stringify(line)} You may add one short next step after it, ` +
    "never in place of it. You have no tools in this turn, and nothing in this turn buys.";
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

/** What the chat shows of a pay turn's words: the turn's own when they hold the fixed line word for word, else the line alone. */
export function shownPayLine(said: string, line: string): string {
  return said.includes(line) ? said : line;
}
