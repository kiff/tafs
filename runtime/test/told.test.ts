import { describe, expect, it } from "vitest";
import { TOLD_MIN_LETTERS, toldLanguage } from "../src/cloud/words/told.js";

// 23 Dec: an English sentence was answered in French twice of twice, with the right language saved. The server now tells
// which language a person writes in, when two libraries agree, and names it.
describe("the language a person's words are in", () => {
  it("tells a sentence's language when both libraries read it the same", () => {
    expect(toldLanguage("I want a taf that chases overdue invoices every morning and tells me who paid")).toEqual({ told: "en" });
    expect(toldLanguage("Quiero un taf que persiga las facturas vencidas cada mañana y me diga quién pagó")).toEqual({ told: "es" });
    expect(toldLanguage("Ich möchte einen taf, der jeden Morgen überfällige Rechnungen nachverfolgt und mir sagt, wer bezahlt hat")).toEqual({ told: "de" });
    expect(toldLanguage("Je veux un taf qui relance les factures impayées chaque matin et me dit qui a payé")).toEqual({ told: "fr" });
  });

  it("says nothing of a short line: a yes, a time, an order of three words", () => {
    for (const s of ["yes", "7h30", "Do it now.", "Mach es jetzt.", "12", "ok, go"]) expect(toldLanguage(s), s).toEqual({ short: true });
    expect("Do it now, please, and tell me".replace(/\P{L}/gu, "").length).toBeLessThan(TOLD_MIN_LETTERS);
  });

  it("says nothing when the paragraphs differ: an English ask over a French mail", () => {
    const mixed = "Please answer this customer politely and tell them we ship on Monday\n\nBonjour, je n'ai toujours pas reçu ma commande passée la semaine dernière, pouvez-vous vérifier ?";
    expect(toldLanguage(mixed)).toEqual({ untold: true });
  });

  it("never names a close pair it can't tell apart", () => {
    const hr = "Želim tafa koji svako jutro provjerava neplaćene račune i javlja mi tko je platio";
    expect(toldLanguage(hr)).not.toEqual({ told: "hr" });
    expect(toldLanguage(hr)).not.toEqual({ told: "sr" });
  });
});
