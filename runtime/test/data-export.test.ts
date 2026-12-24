import { describe, expect, it } from "vitest";
import { asAtTap, exportEntries, fileNameOf, readmeLang, readmeText } from "../src/cloud/data-export.js";
import { en } from "../src/cloud/words/en.js";
import { FULL_LANGUAGES, LANGUAGES, WHOLE_PARTIAL_LANGUAGES, wordsIn, writtenIn } from "../src/cloud/words/index.js";
import { readableExport, type ExportData } from "../src/cloud/handler.js";
import { safeName, zip } from "../src/cloud/zip.js";

const chat = (text: string) => ({ session: "s1", kind: "chat" as const, started: "2026-12-07T09:00:00Z", updated: "2026-12-07T09:05:00Z", archived: false,
  messages: [{ id: "m1", at: "2026-12-07T09:00:00Z", from: "owner" as const, text }] });

describe("Download my data: tafs cloud's part", () => {
  it("gives each taf's chats readable and as JSON, the notes and items by taf, and README.txt first", () => {
    const data: ExportData = { exported_at: "2026-12-07T21:30:00Z", account: "t_acme", person: "u_ana", tafs: [
      { id: "taf-aaaa0000000000000000", name: "Refunds", chats: [chat("Refund order 42")], notes: [{ name: "style", text: "Short replies", updated: "2026-12-06T10:00:00Z" }] },
      { id: "taf-bbbb0000000000000000", name: "Coach", chats: [], notes: [], items: [{ id: "it_1", earlier: [] } as never] },
    ] };
    const files = exportEntries(data, readableExport);
    expect(files.map((f) => f.name)).toEqual(["README.txt", "tafs/chats/Refunds.txt", "tafs/chats/Refunds.json", "tafs/notes.json", "tafs/items.json"]);
    expect(String(files[0]!.data)).toBe(readmeText("en", "2026-12-07T21:30:00Z"));
    expect(String(files[0]!.data)).toContain("Exported 2026-12-07T21:30:00Z.");
    expect(String(files[0]!.data)).toContain("kiff.dev/privacy");
    expect(String(files[1]!.data)).toContain("Refund order 42");
    expect(JSON.parse(String(files[2]!.data))).toMatchObject({ taf: { id: "taf-aaaa0000000000000000", name: "Refunds" }, chats: [{ session: "s1" }] });
    expect(JSON.parse(String(files[3]!.data))).toEqual({ "taf-aaaa0000000000000000": { name: "Refunds", notes: [{ name: "style", text: "Short replies", updated: "2026-12-06T10:00:00Z" }] } });
    expect(Object.keys(JSON.parse(String(files[4]!.data)))).toEqual(["taf-bbbb0000000000000000"]);
    // It zips as it is.
    expect(zip(files).length).toBeGreaterThan(0);
  });

  it("never lets a taf's name make a path, and tells two tafs of one name apart", () => {
    for (const name of ["../../etc", "a/b\\c", ".hidden", "", "   ", "tab\there", "x".repeat(200)]) {
      const f = fileNameOf(name);
      expect(safeName(`tafs/chats/${f}.txt`), JSON.stringify(name)).toBe(true);
      expect([...f].length).toBeLessThanOrEqual(80);
    }
    const data: ExportData = { exported_at: "2026-12-07T21:30:00Z", account: "t", person: "u", tafs: [
      { id: "taf-aaaa0000000000000000", name: "Reminder", chats: [chat("one")], notes: [] },
      { id: "taf-bbbb0000000000000000", name: "Reminder", chats: [chat("two")], notes: [] },
    ] };
    const names = exportEntries(data, readableExport).map((f) => f.name);
    expect(names).toContain("tafs/chats/Reminder.txt");
    expect(names).toContain("tafs/chats/Reminder (taf-bbbb0000000000000000).txt");
  });

  it("keeps what they wrote to Coach for a taf up to the tap, once, beside the notes", () => {
    const wrote = (at: string, said: string) => ({ at, words: [{ said }] });
    const data: ExportData = { exported_at: "x", account: "t", person: "u", tafs: [{ id: "taf-a", name: "A", chats: [], notes: [], your_words: [wrote("2026-12-07T09:00:00Z", "Only the amount."), wrote("2026-12-08T09:00:00Z", "later")] }] };
    const out = asAtTap(data, "2026-12-07T22:00:00Z");
    expect(out.tafs[0]!.your_words).toEqual([wrote("2026-12-07T09:00:00Z", "Only the amount.")]);
    const files = exportEntries(out, readableExport).filter((f) => JSON.stringify(f).includes("Only the amount."));
    expect(files.map((f) => f.name)).toEqual(["tafs/notes.json"]);
  });

  it("leaves out an item or a door case whose time is missing or can't be read, never taking it as before the tap", () => {
    const item = (at: string, title: string) => ({ id: title, kind: "result", key: title, taf: "t", version: 1, fields: { title: { text: title }, state: { code: "done" } }, at, updated_at: at, earlier: [] });
    const data: ExportData = { exported_at: "x", account: "t", person: "u", tafs: [{ id: "taf-a", name: "A", chats: [], notes: [],
      items: [item("2026-12-07T09:00:00Z", "dated"), item("", "undated"), item("not a time", "unreadable")] as never,
      door_cases: [
        { id: "c1", door: "d", app: "email", from: "x", at: "2026-12-07T09:00:00Z", messages: [{ dir: "in", from: "x", to: "t", attachments: 0, at: "" }, { dir: "in", from: "x", to: "t", attachments: 0, text: "kept", at: "2026-12-07T09:01:00Z" }] },
        { id: "c2", door: "d", app: "email", from: "y", at: "", messages: [] },
      ] }] };
    const out = asAtTap(data, "2026-12-07T22:00:00Z").tafs[0]!;
    expect(out.items!.map((i) => i.id)).toEqual(["dated"]);
    expect(out.door_cases!.map((c) => c.id)).toEqual(["c1"]);
    expect(out.door_cases![0]!.messages.map((m) => m.text)).toEqual(["kept"]);
  });
});

describe("Download my data: README.txt in the language of the tap", () => {
  const AT = "2026-12-07T21:30:00.000Z";
  // pt-BR reads as pt: its file leaves lines that state a privacy rule to the language reviewer (words/pt-BR.ts). A partial
  // language writes its most-seen lines first, so until then it reads as English, as its other lines do.
  const own = [...FULL_LANGUAGES.filter((l) => l !== "en" && l !== "pt-BR"), ...WHOLE_PARTIAL_LANGUAGES];

  it("is written in every full language but pt-BR and in each whole partial one, each line its own, not English", () => {
    for (const lang of own) {
      const w = (writtenIn(lang) as Partial<typeof en>).export_readme;
      expect(w, lang).toBeDefined();
      for (const [k, v] of Object.entries(en.export_readme)) {
        const line = (w as Record<string, string>)[k]!;
        expect(line, `${lang}.${k}`).toBeTruthy();
        if (k !== "exported") expect(line, `${lang}.${k}`).not.toBe(v);
      }
      expect(w!.exported, lang).toContain("{at}");
    }
    expect(wordsIn("pt-BR").export_readme).toEqual(wordsIn("pt").export_readme);
  });

  it("says in each language what the Privacy page says isn't in it: four hours, 30 days twice, the two addresses", () => {
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang).export_readme;
      expect(w.not_in.match(/30/g)?.length, lang).toBe(2);
      expect(w.not_in, lang).toContain("kiff.dev/subprocessors");
      expect(w.not_in, lang).not.toMatch(/\b(?:[1-35-9]|[12]\d|3[1-9])\b/);
      expect(w.contact, lang).toContain("kiff.dev/privacy");
    }
  });

  it("names each folder, then the words, the address and the tap's time, with nothing left to fill", () => {
    for (const lang of LANGUAGES) {
      const text = readmeText(lang, AT);
      const w = wordsIn(lang).export_readme;
      expect(text.split("\n")[0], lang).toBe(w.title);
      for (const [path, line] of [["tafs/chats/", w.chats], ["tafs/notes.json", w.notes], ["tafs/items.json", w.items], ["tafs/doors/", w.doors]])
        expect(text, lang).toContain(`${path}   ${line}`);
      expect(text, lang).toContain(w.exported.replace("{at}", AT));
      expect(text, lang).not.toContain("{at}");
    }
  });

  it("says planque's facts in each language as en does: the pictures' 30 days once, no other number, and planque named", () => {
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang).export_readme;
      expect(w.planque_pictures.match(/30/g)?.length, `${lang}.planque_pictures`).toBe(1);
      expect(w.planque_pictures, `${lang}.planque_pictures`).toContain("Chrom"); // cs, sl and hr inflect it
      for (const k of ["planque_mine", "planque_account", "mine_unsigned", "mine_unread", "account_unread", "pictures_unread", "pictures_truncated"] as const)
        expect(w[k], `${lang}.${k}`).not.toMatch(/\d/);
      for (const k of ["planque_mine", "planque_account", "mine_unsigned", "mine_unread", "account_unread"] as const)
        expect(w[k], `${lang}.${k}`).toContain("planque");
    }
  });

  // An app's session can't fetch the account's record at KIFF (KIFF's own export, an admin's): README.txt says where it
  // is instead, kiff.dev's dashboard, by the labels that page shows, in English as it shows them.
  it("says where the account's record at KIFF is exported, on kiff.dev, in each language, not that KIFF couldn't be read", () => {
    const where = "Settings → Data & deletion → Export my data";
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang).export_readme;
      expect(w.kiff_account_in_kiff, lang).toContain("kiff.dev");
      expect(w.kiff_account_in_kiff, lang).toContain(where);
      expect(w.kiff_account_in_kiff, lang).toContain("KIFF");
      expect(w.kiff_account_in_kiff, lang).not.toMatch(/\d/);
      expect(w.kiff_account_in_kiff, lang).not.toBe(w.kiff_account_unread);
    }
    expect(en.export_readme.kiff_account_in_kiff).not.toMatch(/couldn't be read|again/);
  });

  it("is in the job's recorded language, and in English for one tafs cloud doesn't have or a job from before", () => {
    expect(readmeLang({ lang: "ja" })).toBe("ja");
    expect(readmeLang({ lang: "pt-BR" })).toBe("pt-BR");
    expect(readmeLang({})).toBe("en");
    expect(readmeLang({ lang: "xx" })).toBe("en");
    expect(readmeLang({ lang: "constructor" })).toBe("en");
    const data: ExportData = { exported_at: AT, account: "t_acme", person: "u_ana", tafs: [] };
    expect(String(exportEntries(data, readableExport, "de")[0]!.data)).toBe(readmeText("de", AT));
    expect(String(exportEntries(data, readableExport, "de")[0]!.data)).toContain("Deine tafs-Daten");
  });
});
