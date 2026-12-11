import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { type Deps, handle, type HTTPEvent } from "../src/cloud/handler.js";
import { tagMatches, WORDS_LANGUAGES, wordsLanguage, type WordsPack } from "../src/cloud/app-words.js";
import { isHeld, packOf, writePacks } from "../scripts/app-words.mjs";
import { contract } from "./contract.js";

const STRINGS = fileURLToPath(new URL("../../app/strings", import.meta.url));
const held = JSON.parse(readFileSync(join(STRINGS, "held.json"), "utf8")) as { files: string[]; prefixes: string[]; keys: string[] };
let out = "";
let built: { version: string; languages: Record<string, string> };
beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "app-words-"));
  built = writePacks(STRINGS, out);
});
const packIn = (lang: string): WordsPack => JSON.parse(readFileSync(join(out, `${lang}.json`), "utf8"));

/** GET /v1/app/words with no session, the packs read from what the bundle step wrote. */
async function get(query: string, headers: Record<string, string> = {}, appWords?: Deps["appWords"]) {
  const read = vi.fn(appWords ?? (async (lang: string) => packIn(lang)));
  const event: HTTPEvent = { rawPath: "/v1/app/words", rawQueryString: query, requestContext: { http: { method: "GET" } }, headers };
  const r = await handle(event, { appWords: read } as unknown as Deps);
  return { status: r.statusCode, headers: r.headers ?? {}, body: r.body ? JSON.parse(String(r.body)) : undefined, read };
}

describe("the apps' served words", () => {
  it("builds a pack for every shipped language, each with English's keys but the held ones", () => {
    const en = packIn("en");
    expect(Object.keys(built.languages).sort()).toEqual([...WORDS_LANGUAGES].sort());
    expect(Object.keys(en.lines).length).toBeGreaterThan(1000);
    for (const lang of WORDS_LANGUAGES) {
      const p = packIn(lang);
      expect(p.lang).toBe(lang);
      expect(Object.keys(p.lines)).toEqual(Object.keys(en.lines));
      expect(p.version).toBe(createHash("sha256").update(JSON.stringify({ lang, lines: p.lines })).digest("hex"));
    }
  });

  it("never carries a held key: a held file, a held prefix or a held key", () => {
    for (const lang of ["en", "fr", "ar", "pt-BR"]) {
      const keys = Object.keys(packIn(lang).lines);
      expect(keys.filter((k) => isHeld(k, held))).toEqual([]);
    }
    const keys = Object.keys(packIn("en").lines);
    for (const k of ["onboarding.consent_tick", "settings.delete_account.download_first", "settings.devices.pair_yes", "chrome.release_allow", "extension.page_consent_title"]) {
      expect(keys).not.toContain(k);
    }
    expect(keys.some((k) => k.startsWith("approval.") || k.startsWith("billing.") || k.startsWith("sign_in."))).toBe(false);
    expect(keys).toContain("common.try_again");
    for (const k of ["needs_you.approve_once", "voice.call.line", "taf.remove_body", "connect.v2.key_kept"]) expect(keys).not.toContain(k);
  });

  it("serves a regional variant as its base's lines with its own on top", () => {
    const pt = packIn("pt").lines, br = packIn("pt-BR").lines;
    const own = JSON.parse(readFileSync(join(STRINGS, "pt-BR", "common.json"), "utf8")) as Record<string, unknown>;
    const [key, line] = Object.entries(own).find(([k]) => !isHeld(k, held))!;
    expect(br[key]).toEqual(line);
    expect(Object.keys(br).filter((k) => br[k] === pt[k]).length).toBeGreaterThan(0);
  });

  it("answers a shipped language with no session, its version as the ETag, public and asked again each time", async () => {
    const r = await get("lang=fr");
    expect(r.status).toBe(200);
    expect(r.body).toEqual(packIn("fr"));
    expect(r.headers.etag).toBe(`"${packIn("fr").version}"`);
    expect(r.headers["cache-control"]).toBe("public, no-cache");
    expect(r.headers.vary).toBeUndefined();
    expect((await get("lang=pt-br")).body.lang).toBe("pt-BR");
    expect((await get("lang=EN")).body.lang).toBe("en");
  });

  it("answers 304 to a conditional GET with its tag, weak or in a list, and the pack again to any other", async () => {
    const tag = `"${packIn("de").version}"`;
    for (const inm of [tag, `W/${tag}`, `"old", ${tag}`, "*"]) {
      const r = await get("lang=de", { "if-none-match": inm });
      expect(r.status).toBe(304);
      expect(r.headers.etag).toBe(tag);
    }
    expect((await get("lang=de", { "if-none-match": `"${packIn("fr").version}"` })).status).toBe(200);
    expect(tagMatches(undefined, tag)).toBe(false);
  });

  it("refuses a lang the apps don't ship before any pack is read: none, empty, a path, a long value, an unshipped one", async () => {
    for (const q of ["", "lang=", "lang=../", "lang=..%2F..%2Fetc%2Fpasswd", "lang=en/../fr", `lang=${"e".repeat(200)}`, "lang=el", "lang=xx", "lang=en%00", "lang=held"]) {
      const r = await get(q);
      expect(r.status, q).toBe(400);
      expect(r.body.code).toBe("words_language");
      expect(r.read).not.toHaveBeenCalled();
    }
    expect(wordsLanguage("x".repeat(17))).toBeUndefined();
  });

  it("is 503 when the build has no pack, and the app keeps its own lines", async () => {
    const r = await get("lang=fr", {}, async () => undefined);
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("words_unavailable");
  });

  it("answers only a GET", async () => {
    const event: HTTPEvent = { rawPath: "/v1/app/words", rawQueryString: "lang=en", requestContext: { http: { method: "POST" } }, headers: {} };
    expect((await handle(event, { appWords: async () => packIn("en") } as unknown as Deps)).statusCode).toBe(404);
  });

  it("is the answer the apps read", async () => {
    const pack = packOf(STRINGS, "en");
    const lines = Object.fromEntries(["common.try_again", "work.requests_need_you", "common.didnt_go_through"].filter((k) => k in pack.lines).map((k) => [k, pack.lines[k]]));
    const sample = { lang: "en", version: createHash("sha256").update(JSON.stringify({ lang: "en", lines })).digest("hex"), lines };
    const r = await get("lang=en", {}, async () => sample);
    contract("app-words", "GET /v1/app/words?lang=<a shipped language> (no session): the apps' served words for that language, from app/strings at the tafs commit tafs cloud runs, every held key left out (app/strings/held.json). `version` is the sha256 of {lang, lines} and the answer's ETag; a conditional GET with it is 304. Each line is in app/strings' own form ({name}, {name|possessive}, a count's plural forms), and each app shows it only where vectors/served-words.json says it may. A lang the apps don't ship is 400 words_language; a build with no pack is 503 words_unavailable. Here, three lines of English's pack.", r.body);
  });
});
