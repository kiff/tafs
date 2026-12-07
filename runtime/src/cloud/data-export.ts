/**
 * "Download my data" (work#554, the owner's yes on 7 Dec): one .zip of everything tafs, KIFF and planque keep about a
 * person. Step 1 is tafs cloud's own part, under `tafs/`, with README.txt saying what each folder is and what isn't there.
 * KIFF's (`kiff/`) and planque's (`planque/`) parts come from their own exports in step 2.
 */
import type { ExportData } from "./handler.js";
import { safeName, type ZipEntry } from "./zip.js";

/**
 * A taf's name as a file or folder name: its own words, with what a path can't hold ("/", "\", control characters, a
 * leading dot) replaced, at most 80 characters, and never empty. Two tafs with one name are told apart by their ids.
 */
export function fileNameOf(name: string): string {
  const cleaned = name.normalize("NFC").replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  return [...cleaned].slice(0, 80).join("").trim() || "taf";
}

/** What README.txt says, in English until its words are written in every language (legal-i18n). */
export const README_EN = [
  "Your tafs data",
  "",
  "tafs/chats/   each chat with each taf, readable (.txt) and as JSON (.json)",
  "tafs/notes.json   your notes, by taf",
  "tafs/items.json   the items you can see, each with its earlier versions",
  "tafs/doors/   the cases at the doors of the tafs you manage",
  "",
  "Not in this download: keys, tokens and secrets; sealed chat reads, which end within 4 hours; logs, kept 30 days with no",
  "message bodies; and our AI provider's own copy, kept under its own terms (see /subprocessors).",
  "For anything not in this download, write to the privacy contact on kiff.dev/privacy.",
].join("\n");

/** tafs cloud's part of the download, as the zip's files, from a person's exportData. */
export function exportEntries(data: ExportData, readable: (data: ExportData) => string): ZipEntry[] {
  const out: ZipEntry[] = [{ name: "README.txt", data: `${README_EN}\n\nExported ${data.exported_at}.\n` }];
  const used = new Map<string, number>();
  const folderOf = (taf: { id: string; name: string }): string => {
    const base = fileNameOf(taf.name);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base} (${taf.id})`;
  };
  const notes: Record<string, unknown> = {};
  const items: Record<string, unknown> = {};
  for (const taf of data.tafs) {
    const name = folderOf(taf);
    if (taf.chats.length) {
      const one: ExportData = { ...data, tafs: [{ ...taf, notes: [], door_cases: undefined, items: undefined }] };
      out.push({ name: `tafs/chats/${name}.txt`, data: readable(one) });
      out.push({ name: `tafs/chats/${name}.json`, data: JSON.stringify({ taf: { id: taf.id, name: taf.name }, chats: taf.chats }, null, 2) });
    }
    if (taf.notes.length) notes[taf.id] = { name: taf.name, notes: taf.notes };
    if (taf.items?.length) items[taf.id] = { name: taf.name, items: taf.items };
    if (taf.door_cases?.length) out.push({ name: `tafs/doors/${name}.json`, data: JSON.stringify({ taf: { id: taf.id, name: taf.name }, cases: taf.door_cases }, null, 2) });
  }
  out.push({ name: "tafs/notes.json", data: JSON.stringify(notes, null, 2) });
  out.push({ name: "tafs/items.json", data: JSON.stringify(items, null, 2) });
  for (const e of out) if (!safeName(e.name)) throw new Error(`data export: not a safe name: ${e.name}`);
  return out;
}
