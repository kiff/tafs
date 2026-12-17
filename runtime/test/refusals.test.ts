import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Run, SessionEvent } from "../src/cloud/agents.js";
import type { AccountConnection } from "../src/cloud/connections.js";
import { askOf, refusalOf, refusalRun, signedSiteOf } from "../src/cloud/refusals.js";
import { hasOwnWords, type Lang, LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/agents-called-category-closed.json", import.meta.url), "utf8")) as { body: { tool: string; outcome: string; reason: string } };
const TAF = { id: "taf-aaaa0000000000000000", name: "Rae", kiffAgent: "rae" };
const CONNS = [
  { agent: "rae", vendor: "browser", kind: "browser", status: "connected", sites: ["decathlon.fr", "shop.example"] },
  { agent: "rae", vendor: "browser", kind: "browser", status: "revoked", sites: ["store-x.example"] },
  { agent: "bo", vendor: "browser", kind: "browser", status: "connected", sites: ["other.example"] },
] as unknown as AccountConnection[];

const run = (id: string, tally: Run["tally"], session = `sess_${id}`): Run =>
  ({ id, agent: TAF.id, session, trigger: "schedule", status: "COMPLETED", cost_micro_usd: 0, turns: 3, tally } as unknown as Run);
const called = (r: Run, seq: number, body: Record<string, unknown>): SessionEvent =>
  ({ session: r.session, run: r.id, seq, time: `2026-12-08T16:2${seq}:00.000Z`, kind: "called", body });
const refused = (url: string) => ({ ...fixture.body, input: { url, steps: [{ click: "l3" }] } });

describe("a refusal card: which run it may come from", () => {
  it("is the taf's newest run that used fill and click, only when every fill and click of it was refused", () => {
    const closed = run("r3", { browse_act: { refused: 2 }, browse_read: { sent: 4 } });
    expect(refusalRun([closed])).toEqual({ run: closed, tool: "browse_act" });
    // A suffixed tool, as planque names it, is fill and click too.
    const suffixed = run("r4", { browse_act_4vxj: { refused: 1 } });
    expect(refusalRun([suffixed])?.tool).toBe("browse_act_4vxj");
    // A newer run that used it and went past the Card (sent, or held for the owner) clears it.
    expect(refusalRun([run("r5", { browse_act: { sent: 1 } }), closed])).toBeUndefined();
    expect(refusalRun([run("r5", { browse_act: { held: 1 } }), closed])).toBeUndefined();
    expect(refusalRun([run("r5", { browse_act: { refused: 1, sent: 1 } })])).toBeUndefined();
    // A newer run that didn't use it at all clears nothing.
    expect(refusalRun([run("r5", { browse_read: { sent: 2 } }), closed])?.run.id).toBe("r3");
    // No fill and click, no count, or no runs: nothing to read.
    expect(refusalRun([run("r6", { send_reminder: { refused: 1 } })])).toBeUndefined();
    expect(refusalRun([run("r7", undefined)])).toBeUndefined();
    expect(refusalRun(undefined)).toBeUndefined();
  });
});

describe("a refusal card: the site", () => {
  it("is one the taf's own connection is signed for, the most specific, never the address as the model wrote it", () => {
    const sites = ["decathlon.fr", "shop.decathlon.fr"];
    expect(signedSiteOf("https://www.decathlon.fr/p/tent", sites)).toBe("decathlon.fr");
    expect(signedSiteOf("https://shop.decathlon.fr/cart", sites)).toBe("shop.decathlon.fr");
    expect(signedSiteOf("https://DECATHLON.FR./x", sites)).toBe("decathlon.fr");
    for (const off of ["https://decathlon.fr.evil.example/", "https://evildecathlon.fr/", "http://www.decathlon.fr/", "https://u:p@www.decathlon.fr/", "javascript:alert(1)", "not a url", undefined]) {
      expect(signedSiteOf(off, sites), String(off)).toBeUndefined();
    }
  });
});

describe("a refusal card: what it says", () => {
  it("names the signed site, in tafs cloud's words, with Coach's message for the owner to send", () => {
    const r = run("r3", { browse_act: { refused: 1 } });
    const card = refusalOf(TAF, r, "browse_act", [called(r, 1, refused("https://www.decathlon.fr/p/tent"))], CONNS);
    expect(card).toEqual({
      id: "refusal:r3:browse_act", kind: "refusal", code: "mandate_category_closed", action: "open_card", taf: { id: TAF.id, name: "Rae" }, run: "r3", tool: "browse_act",
      site: "decathlon.fr", since: "2026-12-08T16:21:00.000Z",
      ask: { taf: TAF.id, message: "Rae: It needs to fill in and click on decathlon.fr. Add it to its Card." },
      words: { title: "It needs to fill in and click on decathlon.fr", body: "Its Card doesn't allow it yet. Coach drafts the change for you to sign.", add: "Add it to its Card" },
    });
    // KIFF's own words never reach the card.
    expect(JSON.stringify(card)).not.toContain("Refused by KIFF");
    const fr = refusalOf(TAF, r, "browse_act", [called(r, 1, refused("https://www.decathlon.fr/p/tent"))], CONNS, "fr")!;
    expect(fr.words.title).toBe("Il doit remplir et cliquer sur decathlon.fr");
    expect(fr.ask.message).toBe("Rae: Il doit remplir et cliquer sur decathlon.fr. L'ajouter à sa Card.");
  });

  it("reads the address from an input kiff/agents cut short", () => {
    const r = run("r3", { browse_act: { refused: 1 } });
    const cut = '{"url":"https://shop.example/basket","steps":[{"fill":"l2","text":"aaaaaaaa';
    expect(refusalOf(TAF, r, "browse_act", [called(r, 1, { ...fixture.body, input: cut })], CONNS)?.site).toBe("shop.example");
  });

  it("is none for any other refusal, a site the taf isn't signed for, or a call that went past the Card after it", () => {
    const r = run("r3", { browse_act: { refused: 1 } });
    const one = (body: Record<string, unknown>, tool = "browse_act") => refusalOf(TAF, r, tool, [called(r, 1, body)], CONNS);
    expect(one({ ...refused("https://www.decathlon.fr/"), reason: "Refused by KIFF (blocked: mandate_limit_reached). Nothing was sent to the tool." })).toBeUndefined();
    // KIFF's code in a tool's own failure isn't KIFF's refusal.
    expect(one({ tool: "browse_act", outcome: "failed", reason: "The app said: mandate_category_closed", input: { url: "https://www.decathlon.fr/" } })).toBeUndefined();
    // Another taf's site, a revoked connection's, and none at all.
    for (const url of ["https://other.example/", "https://store-x.example/", "https://unsigned.example/"]) expect(one(refused(url)), url).toBeUndefined();
    expect(one({ ...fixture.body })).toBeUndefined();
    // Another run's line, or another tool's, isn't this run's refusal.
    expect(refusalOf(TAF, r, "browse_act", [{ ...called(r, 1, refused("https://www.decathlon.fr/")), run: "r9" }], CONNS)).toBeUndefined();
    expect(one(refused("https://www.decathlon.fr/"), "browse_act_4vxj")).toBeUndefined();
    // A later call of it in the same run that KIFF let past the Card clears it; one before the refusal doesn't.
    const later = [called(r, 1, refused("https://www.decathlon.fr/")), called(r, 2, { tool: "browse_act", outcome: "held by KIFF for the owner" })];
    expect(refusalOf(TAF, r, "browse_act", later, CONNS)).toBeUndefined();
    expect(refusalOf(TAF, r, "browse_act", [...later].reverse(), CONNS)?.site).toBe("decathlon.fr");
    // A taf with no signed browser connection (or one signed for any site) gets no card.
    expect(refusalOf(TAF, r, "browse_act", [called(r, 1, refused("https://www.decathlon.fr/"))], [])).toBeUndefined();
  });

  it("has its three lines in every language, and Coach's message ends as the language ends a sentence", () => {
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang);
      expect(w.refusal_closed_title("decathlon.fr"), lang).toContain("decathlon.fr");
      expect(w.refusal_closed_body.length, lang).toBeGreaterThan(0);
      expect(w.refusal_closed_add.length, lang).toBeGreaterThan(0);
    }
    expect(askOf("Rae", "T", "A", "ja")).toBe("Rae: T。A。");
    expect(askOf("Rae", "T", "A", "hi")).toBe("Rae: T। A।");
    expect(askOf("Rae", "T", "A", "ur")).toBe("Rae: T۔ A۔");
    expect(askOf("Rae", "T", "A", "de")).toBe("Rae: T. A.");
  });

  it("ends Coach's message as the language its lines are written in: English's full stop where a language has none of its own", () => {
    const r = run("r3", { browse_act: { refused: 1 } });
    const ask = (lang: Lang) => refusalOf(TAF, r, "browse_act", [called(r, 1, refused("https://www.decathlon.fr/p/tent"))], CONNS, lang)!.ask.message;
    // Hindi has no lines of its own here, so the English ones end with ".", never "।".
    expect(hasOwnWords("hi", "refusal_closed_add")).toBe(false);
    expect(ask("hi")).toBe("Rae: It needs to fill in and click on decathlon.fr. Add it to its Card.");
    expect(ask("ur").endsWith("۔")).toBe(true);
    for (const lang of LANGUAGES) {
      const own = hasOwnWords(lang, "refusal_closed_title") && hasOwnWords(lang, "refusal_closed_add");
      if (!own) expect(ask(lang), lang).toBe(ask("en"));
    }
  });
});
