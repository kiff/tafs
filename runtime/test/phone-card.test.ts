import { describe, expect, it } from "vitest";
import { phoneLineCardOf, phoneLineClaimed, phoneLineShown, phoneLinesWaiting, PHONE_LINE_ROUTE } from "../src/cloud/doors/phone-card.js";

/*
 * A proposed phone line as a card in Coach's chat and a line in Needs you (b-tc-coach-approvals): every approval a Coach
 * change needs comes in Coach's chat as the next card, and Needs you lists it. The line's approvals live in the taf's doors
 * step; the card opens it by the route tafs cloud names, never an app's own rule.
 */
const RESULT = JSON.stringify({ taf: "Desk", taf_id: "taf-desk", line: { country: "CO", type: "local", last4: "4821", credits_a_month: 2000 }, until: "2026-12-16T23:30:00.000Z", next: "…" });
const NOW = new Date("2026-12-16T23:10:00.000Z");

describe("a proposed phone line in Coach's chat", () => {
  it("is a card of tafs cloud's own, from taf_phone_line's answer, with the last four digits only", () => {
    const card = phoneLineCardOf(RESULT)!;
    expect(card).toEqual({ type: "phone_line", id: "phone-line-taf-desk", taf: { id: "taf-desk", name: "Desk" }, last4: "4821", credits: 2000, expires: "2026-12-16T23:30:00.000Z" });
    expect(JSON.stringify(card)).not.toMatch(/\d{5,}/);
    expect(phoneLineCardOf("not json")).toBeUndefined();
    expect(phoneLineCardOf(JSON.stringify({ taf_id: "taf-desk" }))).toBeUndefined();
  });

  it("opens the taf's doors step while the line waits, in the person's words", () => {
    const shown = phoneLineShown(phoneLineCardOf(RESULT)!, "waiting", "en");
    expect(shown).toMatchObject({ route: `taf/taf-desk/setup/starts-when`, words: { title: "Give Desk a phone number", open: "Open the phone step" } });
    expect(shown.words.line).toContain("2000 credits");
    expect(shown.answer).toBeUndefined();
    // With one approval the card says approving claims it: "the claim asks you first" would be a second ask that isn't.
    const one = phoneLineShown(phoneLineCardOf(RESULT)!, "waiting", "en", true);
    expect(one.words.line).toContain("Approving claims it for");
    expect(one.words.line).not.toMatch(/asks you/);
    expect(shown.words.line).toContain("The claim asks you first");
    expect(PHONE_LINE_ROUTE("taf-desk")).toBe("taf/taf-desk/setup/starts-when");
  });

  it("is answered once claimed or lapsed, with its outcome's words and no route", () => {
    const claimed = phoneLineShown(phoneLineCardOf(RESULT)!, "claimed", "en");
    expect(claimed.route).toBeUndefined();
    expect(claimed.answer).toEqual({ state: "answered", words: "Desk has its phone number, ending in 4821." });
    const lapsed = phoneLineShown(phoneLineCardOf(RESULT)!, "lapsed", "es");
    expect(lapsed.route).toBeUndefined();
    expect(lapsed.answer?.words).toBeTruthy();
    expect(lapsed.answer?.words).not.toBe(phoneLineShown(phoneLineCardOf(RESULT)!, "lapsed", "en").answer?.words);
  });
});

describe("a proposed phone line in Needs you", () => {
  it("lists each line that waits, with its route, until it's claimed or its offer lapses, the latest offer first", () => {
    const waiting = phoneLinesWaiting([
      { taf: { id: "taf-desk", name: "Desk" }, last4: "4821", until: "2026-12-16T23:30:00.000Z", claimed: false },
      { taf: { id: "taf-shop", name: "Shop" }, last4: "1111", until: "2026-12-16T23:00:00.000Z", claimed: false },
      { taf: { id: "taf-help", name: "Help" }, last4: "2222", until: "2026-12-16T23:30:00.000Z", claimed: true },
      { taf: { id: "taf-new", name: "New" }, last4: "3333", until: "2026-12-16T23:50:00.000Z", claimed: false },
    ], NOW, "en");
    expect(waiting.map((l) => l.taf.id)).toEqual(["taf-new", "taf-desk"]);
    expect(waiting.slice(1)).toEqual([{ taf: { id: "taf-desk", name: "Desk" }, last4: "4821", expires: "2026-12-16T23:30:00.000Z", route: "taf/taf-desk/setup/starts-when",
      words: { title: "Give Desk a phone number", line: "A number ending in 4821 waits to be approved.", open: "Open the phone step" } }]);
  });
});

describe("a phone line card that's claimed", () => {
  it("is claimed only by a phone door whose own number ends in the card's digits", () => {
    expect(phoneLineClaimed([{ kind: "phone", address: "+57 601 601 4821" }], "4821")).toBe(true);
    // The case: 4821's offer lapsed, then 5678 was proposed and claimed. Card 4821 never reads as the taf's number.
    expect(phoneLineClaimed([{ kind: "phone", address: "+5716015678" }], "4821")).toBe(false);
    expect(phoneLineClaimed([{ kind: "email", address: "desk4821@tafs.example" }], "4821")).toBe(false);
    expect(phoneLineClaimed([{ kind: "phone" }], "4821")).toBe(false);
    expect(phoneLineClaimed([{ kind: "phone", address: "+5716014821" }], "")).toBe(false);
  });
});
