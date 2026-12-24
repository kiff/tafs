import { describe, expect, it } from "vitest";
import { TOLD_MIN_LETTERS, toldLanguage } from "../src/cloud/words/told.js";

// 23 Dec: an English sentence was answered in French twice of twice, with the right language saved. The server now tells
// which language a person writes in, when two libraries agree, and names it.
describe("the language a person's words are in", () => {
  it("tells a sentence's language when both libraries read it the same", () => {
    expect(toldLanguage("I want a taf that chases overdue invoices every morning and tells me who paid")).toEqual({ told: "en", whole: true });
    expect(toldLanguage("Quiero un taf que persiga las facturas vencidas cada mañana y me diga quién pagó")).toEqual({ told: "es", whole: true });
    expect(toldLanguage("Ich möchte einen taf, der jeden Morgen überfällige Rechnungen nachverfolgt und mir sagt, wer bezahlt hat")).toEqual({ told: "de", whole: true });
    expect(toldLanguage("Je veux un taf qui relance les factures impayées chaque matin et me dit qui a payé")).toEqual({ told: "fr", whole: true });
  });

  it("says nothing of a short line: a yes, a time, an order of three words", () => {
    for (const s of ["yes", "7h30", "Do it now.", "Mach es jetzt.", "12", "ok, go"]) expect(toldLanguage(s), s).toEqual({ short: true });
    // 20 to 39 letters: read, never whole; eld sure and franc's first three are enough there (23 Dec).
    expect(toldLanguage("Remind me every Friday to send the timesheets.")).toEqual({ told: "en", whole: false });
    expect(toldLanguage("Can you help me with my invoices?")).toEqual({ told: "en", whole: false });
    expect("Do it now, please, and tell me".replace(/\P{L}/gu, "").length).toBeLessThan(TOLD_MIN_LETTERS);
  });

  it("says nothing when the paragraphs differ: an English ask over a French mail", () => {
    const mixed = "Please answer this customer politely and tell them we ship on Monday\n\nBonjour, je n'ai toujours pas reçu ma commande passée la semaine dernière, pouvez-vous vérifier ?";
    expect(toldLanguage(mixed)).toEqual({ untold: true });
  });

  it("never names a close pair it can't tell apart", () => {
    const hr = "Želim tafa koji svako jutro provjerava neplaćene račune i javlja mi tko je platio";
    expect(toldLanguage(hr)).not.toMatchObject({ told: "hr" });
    expect(toldLanguage(hr)).not.toMatchObject({ told: "sr" });
  });

  // 23 Dec, a must on the review: a short ask over a long pasted mail read as the mail's language, firmly, and kept.
  it("reads a short ask over a long pasted mail as the mail's, and says it isn't the whole message when a blank line parts them", () => {
    const mail = "Bonjour, je n'ai toujours pas reçu ma commande passée la semaine dernière, pouvez-vous vérifier où elle en est ?";
    for (const ask of ["Translate this", "Summarise:", "Is this a refund?"]) {
      expect(toldLanguage(`${ask}\n\n${mail}`), ask).toEqual({ told: "fr", whole: false });
    }
    // An ask of 20 letters or more is read too: English over French, told apart. The handler's ownWordsIn says English.
    expect(toldLanguage(`What does this customer want?\n\n${mail}`)).toEqual({ untold: true });
    expect(toldLanguage(mail)).toEqual({ told: "fr", whole: true });
  });

  // Each floor, from just under to just over (23 Dec): 19 and 20 letters, 39 and 40, read by letters, not characters.
  it("reads from 20 letters, and is whole only from 40", () => {
    expect(toldLanguage("Remind me every Friday.")).toEqual({ short: true });                                  // 19
    expect(toldLanguage("Remind me every Tuesday.")).toEqual({ told: "en", whole: false });                   // 20
    expect(toldLanguage("Please check each new invoice today and tell me.")).toEqual({ told: "en", whole: false });  // 39
    expect(toldLanguage("Please check every new invoice today and tell me.")).toEqual({ told: "en", whole: true });  // 40
    expect(toldLanguage("Bitte prüfe meine neuen Rechnungen und sag mir.")).toEqual({ told: "de", whole: false });  // 39
    expect(toldLanguage("Bitte prüfe jede neue Rechnung heute und sag mir.")).toEqual({ told: "de", whole: true });  // 40
  });
});
