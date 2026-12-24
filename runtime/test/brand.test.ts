import { createHash, randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { contrast, jcs, jpegSize, kitFieldsOf, kitHosts, kitSHA256, kitForm, linkAllowed, pngSize, type Kit, type KitFields } from "../src/cloud/brand.js";
import { type Deps, handle, type HTTPEvent, previewMail } from "../src/cloud/handler.js";
import { replyMail, urlsIn } from "../src/cloud/mail.js";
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
    // KIFF is asked only how this could go on, with nothing signed.
    expect(w.asked.splice(0)).toEqual([{ method: "PUT", uri: "/v1/brand", body_sha256: expect.any(String) }]);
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

/** A shape 2 kit as an app built for named links sends it. */
const KIT2 = {
  ...KIT,
  links: { website: "https://acme.example", privacy: "https://acme.example/privacy", terms: "https://acme.example/terms",
    support: "https://help.acme.example", support_email: "Support@ACME.example", other: { label: "Status", url: "https://status.acme.example" } },
};
const SLOT_NAMES = ["Website", "Privacy policy", "Terms", "Support page", "Support email", "Other link", "Datenschutz", "Confidentialité"];

describe("a brand kit's named links (shape 2)", () => {
  const own = ["acme.example"];
  const ok = (b: Record<string, unknown>) => kitFieldsOf(b, own, LANGUAGES, SLOT_NAMES);
  const links = (b: Record<string, unknown>) => { const o = ok(b); return "fields" in o ? o.fields.links : o.refused; };

  it("keeps each slot that's filled, the support email's domain lower case, and names their hosts in slot order", () => {
    const out = ok(KIT2);
    if (!("fields" in out)) throw new Error(JSON.stringify(out));
    expect(out.fields.links).toEqual({ website: "https://acme.example", privacy: "https://acme.example/privacy", terms: "https://acme.example/terms",
      support: "https://help.acme.example", support_email: "Support@acme.example", other: { label: "Status", url: "https://status.acme.example" } });
    expect(kitHosts(out.fields)).toEqual(["acme.example", "help.acme.example", "status.acme.example"]);
    // Empty slots are absent, never "".
    expect(links({ ...KIT, links: { website: "", privacy: "https://acme.example/privacy", other: { label: "", url: "" } } })).toEqual({ privacy: "https://acme.example/privacy" });
  });

  it("keeps a list of links as shape 1, never turning it into slots", () => {
    const out = ok(KIT);
    expect("fields" in out && Array.isArray(out.fields.links)).toBe(true);
  });

  // Invariant: a named link opens only the account's own site, a store page only as its website or its other link, and the support
  // email is an address on the domain of one of the account's email doors.
  // Category: authority
  // Attack: another company's privacy page, or any app's store listing, under "Privacy policy" in the account's mail; a support
  // address on a domain the account doesn't own
  it("refuses a slot off the account's own site, a store page outside website and other, and a support email on another domain", () => {
    const play = "https://play.google.com/store/apps/details?id=example.acme";
    expect(links({ ...KIT, links: { privacy: "https://evil.example/privacy" } })).toEqual({ code: "slot", slot: "privacy" });
    expect(links({ ...KIT, links: { terms: play } })).toEqual({ code: "slot", slot: "terms" });
    expect(links({ ...KIT, links: { support: "http://acme.example/help" } })).toEqual({ code: "slot", slot: "support" });
    expect(links({ ...KIT, links: { website: play } })).toEqual({ website: play });
    expect(links({ ...KIT, links: { other: { label: "Our app", url: play } } })).toEqual({ other: { label: "Our app", url: play } });
    expect(links({ ...KIT, links: { support_email: "help@evil.example" } })).toEqual({ code: "support_email" });
    expect(links({ ...KIT, links: { support_email: "help@mail.acme.example" } })).toEqual({ code: "support_email" });
    expect(links({ ...KIT, links: { support_email: "not an address" } })).toEqual({ code: "support_email" });
    expect(links({ ...KIT, links: { support_email: "a@acme.example?subject=x" } })).toEqual({ code: "support_email" });
    // Only a local part mail will link: never one it would draw as text.
    for (const local of ["a#b", "a%40b", "a=b", "a/b", "a&b"]) expect(links({ ...KIT, links: { support_email: `${local}@acme.example` } }), local).toEqual({ code: "support_email" });
    expect(links({ ...KIT, links: { support_email: "first.last+help@acme.example" } })).toEqual({ support_email: "first.last+help@acme.example" });
  });

  // Invariant: the other link's label says what it is, never a web address and never another slot's name, so it can't pose as
  // the site it doesn't open or as a named link.
  // Category: authority
  // Attack: "kiff.dev" over a link to another page of the account's site, or "Privacy policy" as the other link's label
  it("refuses an other link whose label reads as an address, a host, or a slot's name in any language", () => {
    for (const label of ["kiff.dev", "https://acme.example", "www.acme", "help@acme.example", "Visit acme.example now", "status.acme.example/x"]) {
      expect(links({ ...KIT, links: { other: { label, url: "https://status.acme.example" } } }), label).toEqual({ code: "label_host" });
    }
    // A host drawn with a look-alike dot reads as a host all the same: the fullwidth, ideographic, one dot leader and small full stops.
    for (const dot of [0xff0e, 0x3002, 0x2024, 0xfe52]) {
      const label = `kiff${String.fromCharCode(dot)}dev`;
      expect(links({ ...KIT, links: { other: { label, url: "https://status.acme.example" } } }), label).toEqual({ code: "label_host" });
    }
    // A fullwidth at sign, and fullwidth letters NFKC reads as ASCII.
    expect(links({ ...KIT, links: { other: { label: `help${String.fromCharCode(0xff20)}acme`, url: "https://status.acme.example" } } })).toEqual({ code: "label_host" });
    for (const label of ["Privacy policy", "privacy POLICY", "Datenschutz", "Confidentialité"]) {
      expect(links({ ...KIT, links: { other: { label, url: "https://status.acme.example" } } }), label).toEqual({ code: "label_slot" });
    }
    expect(links({ ...KIT, links: { other: { label: "Status", url: "" } } })).toEqual({ code: "field_missing", field: "links.other.url" });
    expect(links({ ...KIT, links: { other: { label: "", url: "https://status.acme.example" } } })).toEqual({ code: "field_missing", field: "links.other.label" });
    const RLO = String.fromCharCode(0x202e);
    expect(links({ ...KIT, links: { other: { label: `St${RLO}atus`, url: "https://status.acme.example" } } })).toEqual({ code: "hidden_characters", field: "links.other.label" });
  });

  it("draws the slots in mail by their names in the reader's language, the support email as its address, and one mailto alone", () => {
    const out = ok(KIT2);
    if (!("fields" in out)) throw new Error("refused");
    const kit: Kit = { ...kitForm(out.fields), version: 2, kit_sha256: kitSHA256(out.fields), signed: { at: "2026-12-02T08:00:00Z", by: "u_ana" } };
    const m = replyMail(kit, "en", { disclosure: "Written by an AI agent.", body: "Hello.", live: own });
    expect(m.text).toContain("Website: https://acme.example · Privacy policy: https://acme.example/privacy · Terms: https://acme.example/terms · Support page: https://help.acme.example · Support email: Support@acme.example · Status: https://status.acme.example");
    const hrefs = urlsIn(m.html!).filter((u) => u.attr === "href").map((u) => u.value);
    expect(hrefs.filter((h) => h.startsWith("mailto:"))).toEqual(["mailto:Support@acme.example"]);
    for (const h of hrefs.filter((h) => !h.startsWith("mailto:"))) expect(new URL(h).hostname.endsWith("acme.example")).toBe(true);
    expect(m.html).toContain(">Privacy policy</a>");
    expect(m.html).toContain(">Support@acme.example</a>");
  });
});

describe("Account > Brand, named links and the preview", () => {
  it("checks and signs a shape 2 kit, reads it back with each link's host, and a shape 1 kit stays shape 1", async () => {
    const w = world();
    const check = await w.call("POST", "/v1/brand/check", KIT2);
    expect(check.status).toBe(200);
    expect(check.body.hosts_ascii).toEqual(["acme.example", "help.acme.example", "status.acme.example"]);
    expect(check.body.prompt).toContain("help.acme.example");
    expect(check.body.signed_form.links.support_email).toBe("Support@acme.example");
    contract("brand-kit-v2-check", "POST /v1/brand/check with named links (a kit's shape 2): the request, then the answer. Each slot is absent when empty; hosts_ascii lists every URL's host and the support email's domain, once each, in slot order.", { request: KIT2, answer: check.body });
    const put = await w.call("PUT", "/v1/brand", { ...check.body.signed_form, kit_sha256: check.body.kit_sha256 }, { signed: true });
    expect(put.status).toBe(200);
    const read = (await w.call("GET", "/v1/brand")).body;
    expect(read.kit.shape).toBe(2);
    expect(read.kit.links.support_email).toEqual({ address: "Support@acme.example", host_ascii: "acme.example", host: "acme.example" });
    expect(read.kit.links.website).toEqual({ url: "https://acme.example", host_ascii: "acme.example", host: "acme.example" });
    expect(read.words.slots.privacy).toBe("Privacy policy");
    expect(read.words.where.slots.privacy).toBe("In the footer of every mail, as 'Privacy policy'.");
    expect(read.words.where.accent).toMatch(/line above the footer/);
    expect(read.words.preview).toEqual({ title: "How your mail looks", note: "A preview: nothing is sent or kept." });
    expect(read.words.reshape).toMatch(/signed in the earlier form/);
    contract("brand-kit-v2", "GET /v1/brand once a shape 2 kit (named links) is signed: kit.shape 2, kit.links by slot with each URL's host in both forms, and the words the screen draws beside each field and slot.", read);
    // A shape 1 body from a build out now is signed as shape 1: the server never turns a list into slots.
    const one = await w.call("POST", "/v1/brand/check", KIT);
    expect(Array.isArray(one.body.signed_form.links)).toBe(true);
    expect((await w.call("PUT", "/v1/brand", { ...one.body.signed_form, kit_sha256: one.body.kit_sha256 }, { signed: true })).status).toBe(200);
    expect((await w.call("GET", "/v1/brand")).body.kit.shape).toBe(1);
  });

  it("words each new refusal, with its code", async () => {
    const w = world();
    const call = (links: unknown) => w.call("POST", "/v1/brand/check", { ...KIT, links });
    expect((await call({ privacy: "https://evil.example/p" })).body).toMatchObject({ code: "brand_slot", error: "Privacy policy isn't a link tafs can use: it must start with https:// and be on your own site." });
    expect((await call({ website: "https://evil.example" })).body.error).toBe("Website isn't a link tafs can use: it must start with https:// and be on your own site or an app store page.");
    expect((await call({ support_email: "a@evil.example" })).body).toMatchObject({ code: "brand_support_email", error: "The support email must be on the domain of one of your email doors." });
    expect((await call({ other: { label: "acme.example", url: "https://acme.example/x" } })).body).toMatchObject({ code: "brand_label_host" });
    expect((await call({ other: { label: "Terms", url: "https://acme.example/x" } })).body).toMatchObject({ code: "brand_label_slot" });
  });

  // Invariant: the preview is the draft drawn as real mail is, for the people who manage the account only, never kept or cached,
  // its logo only one uploaded to this account and inlined, so the apps' view loads nothing; a burst is refused.
  // Category: authority
  // Attack: a preview used to fetch a remote image, to draw another account's logo, as a cached page, or as a free renderer at volume
  it("previews a draft as real mail, never kept, its logo inlined from this account's uploads only, 30 a minute", async () => {
    const w = world();
    const logo = (await w.call("POST", "/v1/brand/logo", { data: PNG.toString("base64") })).body;
    const draft = { ...KIT2, logo_sha256: logo.sha256 };
    const r = await w.call("POST", "/v1/brand/preview", draft);
    expect(r.status).toBe(200);
    expect(r.raw.headers?.["cache-control"]).toBe("no-store");
    const { reply, owner } = r.body as { reply: { html: string; text: string }; owner: { html: string; text: string } };
    // Every src is a data: URI; every href the kit's own or the one mailto.
    for (const u of [...urlsIn(reply.html), ...urlsIn(owner.html)]) {
      if (u.attr === "src") expect(u.value.startsWith("data:image/png;base64,")).toBe(true);
      else expect(u.value.startsWith("mailto:") || new URL(u.value).hostname.endsWith("acme.example")).toBe(true);
    }
    // The same HTML real mail carries, the logo's part named in place of cid:logo and nothing else.
    const out = kitFieldsOf(draft, ["acme.example"], LANGUAGES);
    if (!("fields" in out)) throw new Error("refused");
    const kit: Kit = { ...kitForm(out.fields), version: 0, kit_sha256: kitSHA256(out.fields), signed: { at: "2026-12-01T12:00:00.000Z", by: "u_ana" } };
    const real = replyMail(kit, "en", { disclosure: "Written by an AI agent on behalf of Acme support.", body: "Hello,\n\nThanks for your message. Here is the answer to your question.", live: ["acme.example"] });
    expect(reply.html.split(`src="data:image/png;base64,`).length).toBe(2);
    expect(reply.html.replace(/src="data:image\/png;base64,[^"]+"/, 'src="cid:logo"')).toBe(real.html);
    expect(previewMail({ text: "t", html: '<img src="cid:logo" width="36">x' }, undefined)).toEqual({ html: "x", text: "t" });
    // Nothing kept: no kit after a preview.
    expect((await w.call("GET", "/v1/brand")).body.kit).toBeNull();
    // A logo this account didn't upload is refused, as on sign.
    expect((await w.call("POST", "/v1/brand/preview", { ...KIT2, logo_sha256: "c".repeat(64) })).body).toMatchObject({ code: "brand_logo_unknown" });
    // Only those who manage the account's tafs.
    expect((await w.call("POST", "/v1/brand/preview", KIT2, { token: "vi" })).status).toBe(403);
    // 30 a minute per account.
    let last = 0;
    for (let i = 0; i < 30; i++) last = (await w.call("POST", "/v1/brand/preview", KIT2)).status;
    expect(last).toBe(429);
  }, 30_000);

  // Invariant: the preview's limit fails closed: a store that can't count refuses the preview, never draws it unlimited.
  // Category: authority
  // Attack: previews drawn at volume while the store is unhealthy, each a mail rendered with a logo inlined
  it("refuses a preview when the store can't count it", async () => {
    for (const fail of ["append", "get"] as const) {
      const w = world();
      // The store fails on the preview's count alone (a store down altogether fails the route's first read, refusing too).
      const c = w.coach as unknown as Record<string, (k: string, ...rest: unknown[]) => Promise<unknown>>;
      const real = c[fail]!.bind(w.coach);
      c[fail] = async (k: string, ...rest: unknown[]) => { if (k.includes("#brand-preview#")) throw new Error("store down"); return real(k, ...rest); };
      const r = await w.call("POST", "/v1/brand/preview", KIT2);
      expect(r, fail).toMatchObject({ status: 503, body: { code: "brand_preview_unavailable", error: "tafs couldn't draw the preview here. Try again later." } });
    }
  });
});
