import { describe, expect, it } from "vitest";
import { asAtTap, exportEntries, fileNameOf, README_EN } from "../src/cloud/data-export.js";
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
    expect(String(files[0]!.data)).toContain(README_EN.split("\n")[0]!);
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
