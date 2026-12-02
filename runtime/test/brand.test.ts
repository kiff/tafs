import { createHash, randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { contrast, jcs, jpegSize, kitFieldsOf, kitSHA256, kitForm, linkAllowed, pngSize, type KitFields } from "../src/cloud/brand.js";
import { type Deps, handle, type HTTPEvent } from "../src/cloud/handler.js";
import { LANGUAGES } from "../src/cloud/words/index.js";
import { memoryCoach, memoryTafs } from "./fakes.js";
import { contract } from "./contract.js";

// A 40x20 PNG with a text chunk and bytes after its end, a 40x20 JPEG, and a 1200x600 PNG: the uploads a person makes.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAF3RFWHRDb21tZW50AHNlY3JldC1tZXRhZGF0YdMrJuAAAAAnSURBVHicY/w/S4phIADTgNg6avGoxaMWj1o8avGoxaMWj1o8IAAA1Q8B2xLlxt4AAAAASUVORK5CYIJBUFBFTkRFRC1TRUNSRVQ=", "base64");
const JPG = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAUACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDuKKKK/Ij9GCiiigAooooAKKKKACiiigAooooA/9k=", "base64");
const BIG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAABLAAAAJYCAIAAAD9hIhNAAANTklEQVR4nO3XMQ0AIADAMMAB4cG/UmRwrFWwd3OfOwAAAOhZvwMAAAD4wxACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiDKEAAAAUYYQAAAgyhACAABEGUIAAIAoQwgAABBlCAEAAKIMIQAAQJQhBAAAiHrtVQTs6+HduwAAAABJRU5ErkJggg==", "base64");

const OWNER = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"], email: "ana@acme.example" };
const VIEWER = { ...OWNER, subject: "u_vi", capabilities: ["read"] };
// A second manager on another domain: the kit's links still come from the account's doors, never from who signs.
const OTHER_DOMAIN = { ...OWNER, subject: "u_ot", email: "ot@elsewhere.example" };

/** A kit as an app sends it, its fields only. */
const KIT = {
  name: "Acme support", signature: "Acme support",
  company: { legal_name: "Acme Ltd", registry: "12345678", address: "1 Main St, Tallinn, Estonia", vat: "EE100000000" },
  footer: { en: "Reply to this email to write back.", fr: "Répondez à cet e-mail pour nous écrire." },
  colours: { accent: "#FF9A1A", ink: "#111318" },
  links: [{ label: "Privacy", url: "https://acme.example/privacy" }, { label: "App", url: "https://play.google.com/store/apps/details?id=example.acme" }],
  logo_sha256: "",
};

/** A PNG of raw RGB rows, as an encoder writes one: signature, IHDR, one IDAT, IEND. */
function pngOf(w: number, h: number, rgb: Buffer): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.concat(Array.from({ length: h }, (_, y) => Buffer.concat([Buffer.from([0]), rgb.subarray(y * w * 3, (y + 1) * w * 3)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

function world(opts: { sign?: "ok" | "critical_key_required"; doorOwner?: string | null } = {}) {
  const coach = memoryCoach();
  // The account's taf with an email door, paired with its owner (the doors' ownerHosts source).
  const tafs = memoryTafs();
  const held = new Map<string, unknown>();
  const owner = opts.doorOwner === undefined ? "ana@acme.example" : opts.doorOwner;
  if (owner !== null) {
    tafs.held.set("t_acme#taf-support", { id: "taf-support", name: "Support", job: "support", kiffAgent: "support", nameClaim: "c", created: "2026-11-01T00:00:00Z" } as never);
    held.set("t_acme#doors#taf-support", { doors: [{ id: "email", kind: "email", app: "email", address: "support@tafs.example", open: true, keys: [{ id: owner, auto: true, added: "2026-11-01T00:00:00Z" }] }] });
  }
  const doorStore = { get: async (k: string) => structuredClone(held.get(k)) };
  const asked: Array<Record<string, unknown>> = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    const u = String(url);
    const token = String((init?.headers as Record<string, string>).authorization ?? "").replace("Bearer ", "");
    if (u.endsWith("/v1/me/device-signature")) {
      asked.push(JSON.parse(String(init?.body)));
      // The device key's signature, or the approval key's: KIFF says which.
      return new Response(JSON.stringify({ signed: true, key: opts.sign === "critical_key_required" ? "device" : "critical" }), { status: 200 });
    }
    const me = ({ ana: OWNER, vi: VIEWER, ot: OTHER_DOMAIN } as Record<string, object>)[token];
    return me ? new Response(JSON.stringify(me), { status: 200 }) : new Response("{}", { status: 401 });
  }) as typeof fetch;
  const deps = { coach, fetch, tafs, doors: { store: doorStore }, now: () => new Date("2026-12-01T12:00:00Z") } as unknown as Deps;
  const call = async (method: string, path: string, body?: unknown, o: { token?: string; signed?: boolean; lang?: string } = {}) => {
    const event: HTTPEvent = { rawPath: path, requestContext: { http: { method } },
      headers: { Authorization: `Bearer ${o.token ?? "ana"}`, ...(o.signed ? { "kiff-device-signature": "t=2026-12-01T12:00:00Z,v1=sig" } : {}), ...(o.lang ? { "accept-language": o.lang } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
    const r = await handle(event, deps);
    let parsed: unknown;
    try { parsed = JSON.parse(r.body); } catch { parsed = r.body; }
    return { status: r.statusCode, body: parsed as Record<string, any>, raw: r };
  };
  return { coach, asked, call };
}

describe("a brand kit's fields", () => {
  const own = ["acme.example"];
  const ok = (b: Record<string, unknown>) => kitFieldsOf(b, own, LANGUAGES);
  it("keeps plain text, lower-case colours, and links on the account's own site or a store page", () => {
    const out = ok(KIT);
    expect("fields" in out && out.fields.colours).toEqual({ accent: "#ff9a1a", ink: "#111318" });
    expect(linkAllowed("https://help.acme.example/x", own)).toBeUndefined();
    expect(linkAllowed("https://apps.apple.com/fr/app/acme/id1", own)).toBeUndefined();
  });
  it("strips what would break the From line out of the sender name", () => {
    const out = ok({ ...KIT, name: 'Acme <support@evil.example> "x"' });
    expect("fields" in out && out.fields.name).toBe("Acme supportevil.example x");
  });
  it("refuses each field that isn't data a mail may carry, with a code", () => {
    const RLO = String.fromCharCode(0x202e), ZWSP = String.fromCharCode(0x200b), NL = String.fromCharCode(10);
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ ...KIT, name: "" }, "field_missing"],
      [{ ...KIT, name: "x".repeat(41) }, "too_long"],
      [{ ...KIT, signature: `Acme${RLO}gnp.exe` }, "hidden_characters"],
      [{ ...KIT, company: { ...KIT.company, vat: `EE1${ZWSP}00` } }, "hidden_characters"],
      [{ ...KIT, footer: { en: `line${NL}two` } }, "hidden_characters"],
      // Tag characters spell words a model reads and a person can't see.
      [{ ...KIT, signature: `Acme${String.fromCodePoint(0xe0049, 0xe0067, 0xe006e)}` }, "hidden_characters"],
      [{ ...KIT, signature: `Ac${String.fromCharCode(0x034f)}me` }, "hidden_characters"],
      [{ ...KIT, signature: `Acme${String.fromCharCode(0x3164)}` }, "hidden_characters"],
      [{ ...KIT, signature: `Acme${String.fromCharCode(0xfff9)}x${String.fromCharCode(0xfffb)}` }, "hidden_characters"],
      [{ ...KIT, colours: { accent: "orange", ink: "#111318" } }, "colour"],
      [{ ...KIT, colours: { accent: "#777777", ink: "#888888" } }, "contrast"],
      [{ ...KIT, links: Array(5).fill(KIT.links[0]) }, "too_many_links"],
      [{ ...KIT, links: [{ label: "x", url: "http://acme.example" }] }, "link"],
      [{ ...KIT, links: [{ label: "x", url: "https://u:p@acme.example" }] }, "link"],
      [{ ...KIT, links: [{ label: "x", url: "https://acme.example:8443/" }] }, "link"],
      [{ ...KIT, links: [{ label: "x", url: "https://evil.example/" }] }, "link_host"],
      [{ ...KIT, links: [{ label: "x", url: "https://acme.example.evil.example/" }] }, "link_host"],
      [{ ...KIT, links: [{ label: "x", url: "https://evilacme.example/" }] }, "link_host"],
      [{ ...KIT, links: [{ label: "x", url: "https://play.google.com/store/search?q=x" }] }, "link_host"],
      [{ ...KIT, links: [{ label: "", url: "https://acme.example/" }] }, "field_missing"],
      [{ ...KIT, footer: { xx: "hi" } }, "footer_language"],
    ];
    for (const [b, code] of cases) {
      const out = ok(b);
      expect("refused" in out && out.refused.code, JSON.stringify(b).slice(0, 120)).toBe(code);
    }
  });
  it("keeps the joiners some scripts need", () => {
    const ZWNJ = String.fromCharCode(0x200c), ZWJ = String.fromCharCode(0x200d);
    expect("fields" in ok({ ...KIT, footer: { en: `mi${ZWNJ}khaham`, ar: `KI${ZWJ}FF` } })).toBe(true);
  });
  it("refuses a single direction mark, which the apps take out before they draw and never sign", () => {
    for (const mark of [0x200e, 0x200f, 0x061c]) {
      const c = String.fromCharCode(mark);
      for (const [b, field] of [
        [{ ...KIT, company: { ...KIT.company, legal_name: `${c}Acme` } }, "company.legal_name"],
        [{ ...KIT, footer: { ...KIT.footer, ar: `KIFF${c}` } }, "footer.ar"],
        [{ ...KIT, links: [{ label: `Pri${c}vacy`, url: "https://acme.example/privacy" }] }, "links.0.label"],
        [{ ...KIT, links: [{ label: "Privacy", url: `https://acme.example/pri${c}vacy` }] }, "links.0.url"],
      ] as const) {
        const out = ok(b);
        expect("refused" in out && out.refused, `U+${mark.toString(16)} in ${field}`).toEqual({ code: "hidden_characters", field });
      }
    }
  });
  it("hashes the JCS form, keys sorted and nothing the server adds, so every app gets the same hash", () => {
    const out = ok(KIT);
    if (!("fields" in out)) throw new Error("refused");
    const f: KitFields = out.fields;
    const form = jcs(kitForm(f));
    expect(form.startsWith('{"colours":{"accent":"#ff9a1a","ink":"#111318"},"company":{"address":')).toBe(true);
    expect(form).not.toMatch(/\s"|":\s/);
    expect(kitSHA256(f)).toBe(createHash("sha256").update(form, "utf8").digest("hex"));
    // Order in the request changes nothing; any change of a byte changes the hash.
    const shuffled = ok({ logo_sha256: "", links: KIT.links, colours: KIT.colours, footer: { fr: KIT.footer.fr, en: KIT.footer.en }, company: KIT.company, signature: KIT.signature, name: KIT.name });
    expect("fields" in shuffled && kitSHA256(shuffled.fields)).toBe(kitSHA256(f));
    const other = ok({ ...KIT, signature: "Acme support." });
    expect("fields" in other && kitSHA256(other.fields)).not.toBe(kitSHA256(f));
  });
  it("reads a PNG's and a JPEG's size from their bytes, and measures contrast as WCAG does", () => {
    expect(pngSize(PNG)).toEqual({ w: 40, h: 20 });
    expect(jpegSize(JPG)).toEqual({ w: 40, h: 20 });
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
  });
});

describe("Account > Brand", () => {
  it("reads no kit until one is signed, with the limits and every word the screen draws", async () => {
    const w = world();
    const r = await w.call("GET", "/v1/brand");
    expect(r.status).toBe(200);
    expect(r.body.kit).toBeNull();
    expect(r.body.own_hosts).toEqual(["acme.example"]);
    expect(r.body.limits.logo).toEqual({ types: ["image/png", "image/jpeg"], max_bytes: 1048576, max_px: 512, source_max_px: 4096, drawn_max_bytes: 307200 });
    expect(r.body.words.fields.vat).toBe("VAT number");
    // Whoever reads it, the account's own site is its door owner's domain, not theirs.
    expect((await w.call("GET", "/v1/brand", undefined, { token: "ot" })).body.own_hosts).toEqual(["acme.example"]);
    // A shared mail host is no one's own site, and with no email door there's none: no link but a store page.
    expect((await world({ doorOwner: "ana@gmail.com" }).call("GET", "/v1/brand")).body.own_hosts).toEqual([]);
    expect((await world({ doorOwner: null }).call("GET", "/v1/brand")).body.own_hosts).toEqual([]);
  });

  it("refuses a second manager's own site as a link, and agrees with the first on the same kit's hash", async () => {
    const w = world();
    const theirs = await w.call("POST", "/v1/brand/check", { ...KIT, links: [{ label: "x", url: "https://elsewhere.example/" }] }, { token: "ot" });
    expect(theirs).toMatchObject({ status: 400, body: { code: "brand_link_host" } });
    const a = (await w.call("POST", "/v1/brand/check", KIT)).body;
    const b = (await w.call("POST", "/v1/brand/check", KIT, { token: "ot" })).body;
    expect(b).toEqual(a);
  });

  it("checks a kit, gives the hash to sign and the prompt naming its hosts, and keeps nothing", async () => {
    const w = world();
    // A quote and a backslash in one field, so every app's JCS is proven on escaped characters.
    const vector = { ...KIT, signature: 'Acme "support" \\ team' };
    const r = await w.call("POST", "/v1/brand/check", vector);
    expect(r.body.jcs).toContain('"signature":"Acme \\"support\\" \\\\ team"');
    expect(r.body.signed_form.signature).toBe('Acme "support" \\ team');
    expect(r.status).toBe(200);
    expect(r.body.hosts_ascii).toEqual(["acme.example", "play.google.com"]);
    // The vector every app recomputes: these fields, their exact JCS form, and its hash.
    expect(r.body.kit_sha256).toBe(createHash("sha256").update(r.body.jcs, "utf8").digest("hex"));
    contract("brand-kit-check", "POST /v1/brand/check: the request's fields, then the answer: the signed form (exactly the object hashed), its exact JCS form, which each app rebuilds from what it drew, its SHA-256 to sign, the hosts and the prompt.", { request: vector, answer: r.body });
    expect(r.body.prompt).toBe('Use this brand kit? Mail from your tafs will come from "Acme support", with these links of its own: acme.example, play.google.com.');
    const out = kitFieldsOf(vector, ["acme.example"], LANGUAGES);
    expect("fields" in out && r.body.kit_sha256).toBe("fields" in out ? kitSHA256(out.fields) : "");
    expect((await w.call("GET", "/v1/brand")).body.kit).toBeNull();
  });

  it("keeps a kit only signed with the approval key, over the hash of exactly what was sent", async () => {
    const w = world();
    const sha = (await w.call("POST", "/v1/brand/check", KIT)).body.kit_sha256 as string;
    // Unsigned: refused, nothing kept.
    const unsigned = await w.call("PUT", "/v1/brand", { ...KIT, kit_sha256: sha });
    expect(unsigned).toMatchObject({ status: 403, body: { code: "signature_required" } });
    // A hash of other fields: what the app drew isn't what it sends.
    const changed = await w.call("PUT", "/v1/brand", { ...KIT, signature: "Acme", kit_sha256: sha }, { signed: true });
    expect(changed).toMatchObject({ status: 409, body: { code: "brand_changed" } });
    // The fields under a wrapper: one shape only, the members at the top level, so this reads as a kit with no name.
    const wrapped = await w.call("PUT", "/v1/brand", { fields: KIT, kit_sha256: sha }, { signed: true });
    expect(wrapped).toMatchObject({ status: 400, body: { code: "brand_field_missing", field: "name" } });
    expect(w.asked).toHaveLength(0);
    const put = await w.call("PUT", "/v1/brand", { ...KIT, kit_sha256: sha }, { signed: true });
    expect(put.status).toBe(200);
    // KIFF was asked whether the approval key signed this method, path and body.
    expect(w.asked).toEqual([expect.objectContaining({ method: "PUT", uri: "/v1/brand", signature: "t=2026-12-01T12:00:00Z,v1=sig" })]);
    const read = (await w.call("GET", "/v1/brand")).body;
    expect(read.kit).toMatchObject({ version: 1, name: "Acme support", kit_sha256: sha, signed: { at: "2026-12-01T12:00:00.000Z", words: "Signed Dec 1, 2026 · version 1" }, logo: null });
    // Every button and line the screen draws comes with the read, so no app writes its own.
    expect(read.words.actions.check).toBe("Check and sign");
    expect(read.words.unread).toMatch(/still uses the last one you signed/);
    expect(read.words.check_unread).toMatch(/nothing was signed/);
    expect((await w.call("GET", "/v1/brand", undefined, { lang: "fr" })).body.kit.signed.words).toMatch(/^.+ 1 déc\. 2026 · .+ 1$/);
    expect(read.kit.links[0]).toEqual({ label: "Privacy", url: "https://acme.example/privacy", host_ascii: "acme.example", host: "acme.example" });
    contract("brand-kit", "GET /v1/brand once a kit is signed (Account > Brand). The logo's url is a tafs cloud route, read with the session's bearer token like every route, never a plain image URL.", read);
  });

  it("refuses a kit the device key signed, as KIFF says", async () => {
    const w = world({ sign: "critical_key_required" });
    const sha = (await w.call("POST", "/v1/brand/check", KIT)).body.kit_sha256 as string;
    expect(await w.call("PUT", "/v1/brand", { ...KIT, kit_sha256: sha }, { signed: true })).toMatchObject({ status: 403, body: { code: "critical_key_required" } });
    expect((await w.call("GET", "/v1/brand")).body.kit).toBeNull();
  });

  it("lets only the people who manage the account's tafs change it, in their language", async () => {
    const w = world();
    expect(await w.call("POST", "/v1/brand/check", KIT, { token: "vi" })).toMatchObject({ status: 403, body: { code: "brand_manage" } });
    expect(await w.call("POST", "/v1/brand/logo", { data: PNG.toString("base64") }, { token: "vi" })).toMatchObject({ status: 403, body: { code: "brand_manage" } });
    // A valid signature proves a person, not that they may manage: still refused, and KIFF isn't even asked.
    const sha = (await w.call("POST", "/v1/brand/check", KIT)).body.kit_sha256 as string;
    expect(await w.call("PUT", "/v1/brand", { ...KIT, kit_sha256: sha }, { token: "vi", signed: true })).toMatchObject({ status: 403, body: { code: "brand_manage" } });
    expect(w.asked).toHaveLength(0);
    expect((await w.call("GET", "/v1/brand")).body.kit).toBeNull();
    expect((await w.call("GET", "/v1/brand", undefined, { token: "vi" })).status).toBe(200);
    const fr = await w.call("POST", "/v1/brand/check", { ...KIT, links: [{ label: "x", url: "https://evil.example/" }] }, { lang: "fr" });
    expect(fr.status).toBe(400);
    expect(fr.body.code).toBe("brand_link_host");
    expect(fr.body.error).toContain("evil.example");
  });

  it("draws an uploaded logo again as a PNG of its pixels only, fitted to 512 a side", async () => {
    const w = world();
    const png = await w.call("POST", "/v1/brand/logo", { data: PNG.toString("base64") });
    expect(png.status).toBe(200);
    expect(png.body).toMatchObject({ width: 40, height: 20, url: `/v1/brand/logo/${png.body.sha256}` });
    const got = await w.call("GET", png.body.url as string);
    expect(got.raw.headers?.["content-type"]).toBe("image/png");
    const bytes = Buffer.from(got.raw.body, "base64");
    expect(pngSize(bytes)).toEqual({ w: 40, h: 20 });
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(png.body.sha256);
    expect(bytes.toString("latin1")).not.toContain("secret-metadata");
    expect(bytes.toString("latin1")).not.toContain("APPENDED-SECRET");
    const jpg = await w.call("POST", "/v1/brand/logo", { data: JPG.toString("base64") });
    expect(jpg.body).toMatchObject({ width: 40, height: 20 });
    const big = await w.call("POST", "/v1/brand/logo", { data: BIG.toString("base64") });
    expect(big.body).toMatchObject({ width: 512, height: 256 });
  }, 20_000);

  it("draws a logo too heavy at 512 px again smaller, under what the mail provider carries, never refusing it for its size alone", async () => {
    const w = world();
    // 512 x 512 of noise: under the upload's 1 MB, but drawn again at 512 it can't be compressed below 300 KB (a site's own
    // detailed logo, 2 Dec, was refused this way). At 384 it is still too heavy; at 256 it fits.
    const noisy = pngOf(512, 512, randomBytes(512 * 512 * 3));
    expect(noisy.length).toBeLessThan(1024 * 1024);
    const r = await w.call("POST", "/v1/brand/logo", { data: noisy.toString("base64") });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ width: 256, height: 256 });
    const got = await w.call("GET", `/v1/brand/logo/${r.body.sha256}`);
    const bytes = Buffer.from(got.raw.body, "base64");
    expect(pngSize(bytes)).toEqual({ w: 256, h: 256 });
    expect(bytes.length).toBeLessThanOrEqual(300 * 1024);
  }, 30_000);

  it("refuses an upload that isn't a PNG or a JPEG, or is too heavy, and a logo the account didn't upload", async () => {
    const w = world();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const refusedLogo = await w.call("POST", "/v1/brand/logo", { data: svg.toString("base64") });
    expect(refusedLogo).toMatchObject({ status: 400, body: { code: "brand_logo_type" } });
    const refusedField = await w.call("POST", "/v1/brand/check", { ...KIT, colours: { accent: "#777777", ink: "#888888" } });
    expect(refusedField).toMatchObject({ status: 400, body: { code: "brand_contrast" } });
    contract("brand-kit-refused", "Two refusals as the apps show them: a kit's field (POST /v1/brand/check) and a logo (POST /v1/brand/logo), each an error line in the person's language and its code.", { field: refusedField.body, logo: refusedLogo.body });
    expect(await w.call("POST", "/v1/brand/logo", { data: Buffer.alloc(1024 * 1024 + 1).toString("base64") })).toMatchObject({ status: 400, body: { code: "brand_logo_bytes", error: "The logo is larger than 1 MB." } });
    const unknown = { ...KIT, logo_sha256: "a".repeat(64) };
    const sha = (await w.call("POST", "/v1/brand/check", unknown)).body.kit_sha256 as string;
    expect(await w.call("PUT", "/v1/brand", { ...unknown, kit_sha256: sha }, { signed: true })).toMatchObject({ status: 400, body: { code: "brand_logo_unknown" } });
    expect((await w.call("GET", `/v1/brand/logo/${"a".repeat(64)}`)).status).toBe(404);
  });

  it("keeps a signed kit's logo with it, and serves it to the account only", async () => {
    const w = world();
    const logo = (await w.call("POST", "/v1/brand/logo", { data: PNG.toString("base64") })).body;
    const kit = { ...KIT, logo_sha256: logo.sha256 };
    const sha = (await w.call("POST", "/v1/brand/check", kit)).body.kit_sha256 as string;
    const put = await w.call("PUT", "/v1/brand", { ...kit, kit_sha256: sha }, { signed: true });
    expect(put.body.kit.logo).toEqual({ sha256: logo.sha256, url: logo.url });
    // Kept past the day an unsigned upload is.
    const held = w.coach.held.get(`t_acme#brand#logo#${logo.sha256}`)!;
    expect(held.until).toBeGreaterThan(new Date("2027-12-01T00:00:00Z").getTime());
  }, 20_000);
});
