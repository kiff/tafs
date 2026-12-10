import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ITEM_ID, served, type StoredItem } from "../src/cloud/items.js";

// vectors/item-preview.json: which picture previews every app fetches, and where it then reads the picture. tafs cloud
// must only ever serve a src the vector takes, so an app that keeps to the vector draws every picture tafs cloud has.
const vector = JSON.parse(readFileSync(new URL("../../vectors/item-preview.json", import.meta.url), "utf8")) as {
  about: string;
  most_bytes: number;
  paths: { id: string; src: string; fetch: boolean }[];
  answers: { id: string; body: string; url: string | null }[];
};

/** The vector's `about`, as code: the path rule the apps keep. */
function fetches(src: string): boolean {
  const parts = src.startsWith("/v1/tafs/") ? src.slice("/v1/tafs/".length).split("/") : [];
  if (parts.length !== 4 || parts[1] !== "items" || parts[3] !== "preview") return false;
  const [taf, , item] = parts as [string, string, string, string];
  if (!/^[A-Za-z0-9-]{1,64}$/.test(taf) || !/^[A-Za-z0-9%_.~-]{1,512}$/.test(item)) return false;
  if (/%(?![0-9A-Fa-f]{2})/.test(item)) return false;
  let d: string;
  try {
    d = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(item.replace(/%([0-9A-Fa-f]{2})|(.)/gs, (_, h, c) => String.fromCharCode(h ? parseInt(h, 16) : c.charCodeAt(0))), (c) => c.charCodeAt(0)));
  } catch {
    return false;
  }
  return d !== "." && d !== ".." && !/[/\\?#\p{Cc}]/u.test(d);
}

/** The answer rule: the `url` read bare, https with a host and no user or password, else none. */
function urlOf(body: string): string | null {
  let v: unknown;
  try {
    v = JSON.parse(body);
  } catch {
    return null;
  }
  const s = v && typeof v === "object" && !Array.isArray(v) ? (v as { url?: unknown }).url : undefined;
  if (typeof s !== "string" || !URL.canParse(s)) return null;
  const u = new URL(s);
  return u.protocol === "https:" && u.hostname !== "" && u.username === "" && u.password === "" ? u.href : null;
}

describe("a picture preview, as every app reads it (vectors/item-preview.json)", () => {
  it.each(vector.paths.map((c) => [c.id, c] as const))("path %s", (_, c) => {
    expect(fetches(c.src)).toBe(c.fetch);
  });

  it.each(vector.answers.map((c) => [c.id, c] as const))("answer %s", (_, c) => {
    expect(urlOf(c.body)).toBe(c.url);
  });

  it("has each id once, and cases both ways", () => {
    for (const xs of [vector.paths, vector.answers]) expect(new Set(xs.map((c) => c.id)).size).toBe(xs.length);
    expect(vector.paths.some((c) => c.fetch) && vector.paths.some((c) => !c.fetch)).toBe(true);
    expect(vector.answers.some((c) => c.url) && vector.answers.some((c) => !c.url)).toBe(true);
  });

  // One ceiling for a picture's bytes in every app: what a file a taf delivers may weigh, so an app neither refuses a
  // picture the taf could deliver nor reads one past it. The number and the `about`'s words say the same.
  it("reads a picture's bytes at most most_bytes: 10 MiB, what a delivered file may weigh", () => {
    expect(vector.most_bytes).toBe(10 * 1024 * 1024);
    expect(Number.isSafeInteger(vector.most_bytes)).toBe(true);
    expect(vector.about).toContain("`most_bytes`");
    expect(vector.about).toContain(`(${vector.most_bytes / (1024 * 1024)} MiB)`);
  });
});

describe("every picture src tafs cloud serves is one the vector fetches", () => {
  const at = "2026-12-10T10:00:00.000Z";
  const viewer = { lang: "en" as const, zone: "Europe/Paris", taf: "Desk", apps: () => undefined };
  const srcOf = (taf: string, id: string) => {
    const item: StoredItem = {
      id, key: "k", kind: "chart", taf, version: 1, at, updated_at: at,
      fields: { title: "t", state: { code: "done" }, preview: { type: "chart", file: "fil_1", alt: "a chart" } } as unknown as StoredItem["fields"],
    };
    return (served(item, viewer).preview as { src: string }).src;
  };

  it("for every id the item rule takes: each character an id may hold, at every length", () => {
    // ITEM_ID: a kind of a-z, 0-9 and _, then `:`, then a key of letters, digits and `.`, `_`, `:`, `-`.
    const kindChars = "abcdefghijklmnopqrstuvwxyz0123456789_", keyChars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:-";
    const ids = [`a:${keyChars}`, `z${kindChars.slice(0, 31)}:${keyChars.slice(0, 64)}`, "a:.", "a:..", "a:-", "a::", "a:_.:-"];
    for (const c of keyChars) ids.push(`a:${c}`, `a:${c.repeat(64)}`);
    for (const c of kindChars) ids.push(`a${c}:x`);
    const taf = `taf-${"0123456789abcdef".repeat(2).slice(0, 20)}`; // as handler.ts mints one: taf- and 10 random bytes in hex
    let n = 0;
    for (const id of ids) {
      if (!ITEM_ID.test(id)) continue;
      n++;
      const src = srcOf(taf, id);
      expect(fetches(src), src).toBe(true);
      // And the route reads back the same id from it.
      expect(decodeURIComponent(src.split("/")[5]!)).toBe(id);
    }
    expect(n).toBeGreaterThan(150);
  });

  it("for the picture in contracts/items-fixtures.json, and the vector's own served cases", () => {
    const fixtures = readFileSync(new URL("../../contracts/items-fixtures.json", import.meta.url), "utf8");
    const srcs = [...fixtures.matchAll(/"src": "([^"]*)"/g)].map((m) => m[1]!);
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) expect(fetches(src), src).toBe(true);
    for (const c of vector.paths.filter((p) => p.id.startsWith("served-"))) {
      const [, , , taf, , item] = c.src.split("/");
      expect(srcOf(taf!, decodeURIComponent(item!))).toBe(c.src);
    }
  });
});
