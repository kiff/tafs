import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TOLD_MIN_LETTERS, toldLanguage } from "../src/cloud/words/told.js";

// 23 Dec: an English sentence was answered in French twice of twice, with the right language saved. The server now tells
// which language a person writes in, when two libraries agree, and names it.
describe("the language a person's words are in", () => {
  it("tells a sentence's language when both libraries read it the same", async () => {
    expect(await toldLanguage("I want a taf that chases overdue invoices every morning and tells me who paid")).toEqual({ told: "en", whole: true });
    expect(await toldLanguage("Quiero un taf que persiga las facturas vencidas cada mañana y me diga quién pagó")).toEqual({ told: "es", whole: true });
    expect(await toldLanguage("Ich möchte einen taf, der jeden Morgen überfällige Rechnungen nachverfolgt und mir sagt, wer bezahlt hat")).toEqual({ told: "de", whole: true });
    expect(await toldLanguage("Je veux un taf qui relance les factures impayées chaque matin et me dit qui a payé")).toEqual({ told: "fr", whole: true });
  });

  it("says nothing of a short line: a yes, a time, an order of three words", async () => {
    for (const s of ["yes", "7h30", "Do it now.", "Mach es jetzt.", "12", "ok, go"]) expect(await toldLanguage(s), s).toEqual({ short: true });
    // 20 to 39 letters: read, never whole; eld sure and franc's first three are enough there (23 Dec).
    expect(await toldLanguage("Remind me every Friday to send the timesheets.")).toEqual({ told: "en", whole: false });
    expect(await toldLanguage("Can you help me with my invoices?")).toEqual({ told: "en", whole: false });
    expect("Do it now, please, and tell me".replace(/\P{L}/gu, "").length).toBeLessThan(TOLD_MIN_LETTERS);
  });

  it("says nothing when the paragraphs differ: an English ask over a French mail", async () => {
    const mixed = "Please answer this customer politely and tell them we ship on Monday\n\nBonjour, je n'ai toujours pas reçu ma commande passée la semaine dernière, pouvez-vous vérifier ?";
    expect(await toldLanguage(mixed)).toEqual({ untold: true });
  });

  it("never names a close pair it can't tell apart", async () => {
    const hr = "Želim tafa koji svako jutro provjerava neplaćene račune i javlja mi tko je platio";
    expect(await toldLanguage(hr)).not.toMatchObject({ told: "hr" });
    expect(await toldLanguage(hr)).not.toMatchObject({ told: "sr" });
  });

  // 23 Dec, a must on the review: a short ask over a long pasted mail read as the mail's language, firmly, and kept.
  it("reads a short ask over a long pasted mail as the mail's, and says it isn't the whole message when a blank line parts them", async () => {
    const mail = "Bonjour, je n'ai toujours pas reçu ma commande passée la semaine dernière, pouvez-vous vérifier où elle en est ?";
    for (const ask of ["Translate this", "Summarise:", "Is this a refund?"]) {
      expect(await toldLanguage(`${ask}\n\n${mail}`), ask).toEqual({ told: "fr", whole: false });
    }
    // An ask of 20 letters or more is read too: English over French, told apart. The handler's ownWordsIn says English.
    expect(await toldLanguage(`What does this customer want?\n\n${mail}`)).toEqual({ untold: true });
    expect(await toldLanguage(mail)).toEqual({ told: "fr", whole: true });
  });

  // Each floor, from just under to just over (23 Dec): 19 and 20 letters, 39 and 40, read by letters, not characters.
  it("reads from 20 letters, and is whole only from 40", async () => {
    expect(await toldLanguage("Remind me every Friday.")).toEqual({ short: true });                                  // 19
    expect(await toldLanguage("Remind me every Tuesday.")).toEqual({ told: "en", whole: false });                   // 20
    expect(await toldLanguage("Please check each new invoice today and tell me.")).toEqual({ told: "en", whole: false });  // 39
    expect(await toldLanguage("Please check every new invoice today and tell me.")).toEqual({ told: "en", whole: true });  // 40
    expect(await toldLanguage("Bitte prüfe meine neuen Rechnungen und sag mir.")).toEqual({ told: "de", whole: false });  // 39
    expect(await toldLanguage("Bitte prüfe jede neue Rechnung heute und sag mir.")).toEqual({ told: "de", whole: true });  // 40
  });
});

// 26 Dec: eld doesn't know Turkmen, and takes it for Turkish: 22 of our own Turkmen lines were told so.
describe("Turkmen", () => {
  const TURKMEN = "Programmalary birikdirmek bu hasap üçin bu telefondan gurnalmandyr, soňra ýene synap görüň.";
  const TURKISH = "Uygulamaları bağlamak bu hesap için bu telefonda ayarlanmamış, lütfen daha sonra yeniden dene.";
  afterEach(() => { vi.doUnmock("eld/small"); vi.doUnmock("franc"); vi.resetModules(); });

  it("isn't told as Turkish by two libraries that say so, and Turkish still is", async () => {
    vi.resetModules();
    vi.doMock("eld/small", () => ({ eld: { detect: () => ({ language: "tr", isReliable: () => true }) } }));
    vi.doMock("franc", () => ({ franc: () => "tur", francAll: () => [["tur", 1]] }));
    const told = await import("../src/cloud/words/told.js");
    for (const words of [TURKMEN, TURKMEN.toUpperCase(), TURKMEN.normalize("NFD")]) {
      expect(await told.toldLanguage(words), words).toEqual({ untold: true });
      expect(await told.ownWordsIn(words, ["tr"]), words).toBeUndefined();
    }
    expect(await told.toldLanguage(TURKISH)).toEqual({ told: "tr", whole: true });
    expect(await told.ownWordsIn(TURKISH, ["tr"])).toBe("tr");
  });

  it("isn't told as Turkish in the apps' own Turkmen lines, by the libraries themselves", async () => {
    const dir = new URL("../../app/strings/tk/", import.meta.url);
    const lines = readdirSync(dir).filter((f) => f.endsWith(".json"))
      .flatMap((f) => Object.values(JSON.parse(readFileSync(new URL(f, dir), "utf8")) as Record<string, unknown>))
      .filter((l): l is string => typeof l === "string" && !/[{%]/.test(l) && (l.match(/\p{L}/gu)?.length ?? 0) >= TOLD_MIN_LETTERS);
    expect(lines.length).toBeGreaterThan(400);
    const turkish: string[] = [];
    for (const l of lines) if ((await toldLanguage(l) as { told?: string }).told === "tr") turkish.push(l);
    // What's left has neither letter in it.
    expect(turkish.length, turkish.join("\n")).toBeLessThan(5);
  }, 60_000);
});

// 26 Dec: loaded when the first sentence had to be read, the libraries kept its person waiting for 3.0 seconds on every new
// copy of the server. They're loaded as a copy starts, before its first call, in eld's small size.
describe("when the two libraries are loaded", () => {
  const SENTENCE = "Bitte prüfe jede neue Rechnung heute und sag mir, wer noch nicht bezahlt hat.";
  const fresh = async (eld: (original: () => Promise<unknown>) => Promise<unknown>) => {
    vi.resetModules();
    vi.doMock("eld/small", eld as never);
    return import("../src/cloud/words/told.js");
  };
  /** The server's file, run as Lambda runs it when a copy starts: with its streaming global there. */
  const started = () => {
    vi.stubGlobal("awslambda", { streamifyResponse: (h: unknown) => h });
    return import("../src/cloud/lambda.js");
  };
  afterEach(() => { vi.doUnmock("eld/small"); vi.unstubAllGlobals(); vi.resetModules(); vi.restoreAllMocks(); });

  it("loads them as a copy of the server starts, before its first call, and never again for a sentence", async () => {
    let loads = 0;
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => { lines.push(String(line)); });
    const told = await fresh((original) => { loads++; return original(); });
    const { handler } = await started();
    // The module whole is what Lambda waits for before it hands over a call: by now they're loaded, and read.
    expect(handler).toEqual(expect.any(Function));
    expect(lines.filter((l) => l.includes("language_library")), "loaded and read before the first call").toHaveLength(1);
    expect(await told.toldLanguage(SENTENCE)).toEqual({ told: "de", whole: true });
    expect(await told.ownWordsIn(SENTENCE, ["de"])).toBe("de");
    expect(loads, "once for all of them").toBe(1);
    const said = lines.filter((l) => l.includes("language_library")).map((l) => JSON.parse(l) as object);
    expect(said).toEqual([{ event: "language_library", ms: expect.any(Number), mb_before: expect.any(Number), mb_after: expect.any(Number) }]);
  }, 60_000);

  it("starts the server when a library can't be loaded, says that the language isn't known, and never English", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const told = await fresh(async () => { throw new Error("no such file"); });
    expect((await started()).handler).toEqual(expect.any(Function));
    for (const s of [SENTENCE, "Please check every new invoice today and tell me who hasn't paid."]) {
      expect(await told.toldLanguage(s), s).toEqual({ untold: true });
      expect(await told.ownWordsIn(s, ["en", "de"]), s).toBeUndefined();
    }
    expect(await told.toldLanguage("yes"), "a short line needs no library").toEqual({ short: true });
  });
});
