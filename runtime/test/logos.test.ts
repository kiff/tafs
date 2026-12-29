import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { setFlagsFromString } from "node:v8";
import type dns from "node:dns";
import { beforeEach, describe, expect, it } from "vitest";
import { drawingLibrary, fetchable, fetchSource, forgetRecorded, LOGO_PX, logoFor, logoKey, firstPageKey, logoPath, nameFirstPageLogos, nameLogos, NAMED_MAX, NEW_A_DAY, pngOK, publicAddress, publicLookup, reencode, render, type Source, unsafeSVG, withoutPublicDoctype } from "../src/cloud/logos.js";
import { memoryCoach } from "./fakes.js";
import { isAccountItem } from "../src/cloud/account.js";

const NOW = new Date("2026-11-11T08:00:00Z");
const URL_OK = "https://logos.composio.dev/api/stripe";
const STRIPE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#635BFF" d="M2 2h20v20H2z"/></svg>`;
const svg = (text: string): Source => ({ type: "image/svg+xml", bytes: new TextEncoder().encode(text) });

/** An 8-bit RGBA PNG's pixels, for checking what was drawn: its size, and the [r, g, b, a] at (x, y). */
function pixels(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const w = view.getUint32(16), h = view.getUint32(20);
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const len = view.getUint32(at), type = Buffer.from(png.subarray(at + 4, at + 8)).toString("ascii");
    if (type === "IDAT") idat.push(Buffer.from(png.subarray(at + 8, at + 8 + len)));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = w * 4, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]!;
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x]!, a = x >= 4 ? out[y * stride + x - 4]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0, c = x >= 4 && y > 0 ? out[(y - 1) * stride + x - 4]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? Math.floor((a + b) / 2) : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
      out[y * stride + x] = (v + pred) & 255;
    }
  }
  return { w, h, at: (x: number, y: number) => Array.from(out.subarray(y * stride + x * 4, y * stride + x * 4 + 4)) };
}

/** A w×h 8-bit RGBA PNG of one colour: a raster source with no tile of its own. */
function rawPNG(w: number, h: number, rgba: number[]): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "ascii");
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.from([0, ...Array.from({ length: w }, () => rgba).flat()])));
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]));
}

/** A store, a source fetcher that counts, and the real renderer unless a test swaps it. */
function setup(source: Source | Error = svg(STRIPE)) {
  const store = memoryCoach(() => NOW);
  const fetched: string[] = [];
  const fetchSource = async (url: string) => { fetched.push(url); if (source instanceof Error) throw source; return source; };
  return { store, fetched, deps: { fetchSource, now: () => NOW } };
}

describe("logos", () => {
  beforeEach(() => forgetRecorded());

  it("names a logo by a path on tafs cloud, never a URL, and records only https URLs", async () => {
    const { store } = setup();
    const paths = await nameLogos(store, [URL_OK, "http://logos.composio.dev/api/x", "https://10.0.0.1/x.svg", "https://user:pw@host/x", undefined], NOW);
    expect([...paths.keys()]).toEqual([URL_OK]);
    const path = paths.get(URL_OK)!;
    expect(path).toBe(`/v1/logos/${logoKey(URL_OK)}`);
    expect(path).toMatch(/^\/v1\/logos\/[0-9a-f]{32}$/);
    expect(logoPath(logoKey(URL_OK))).toBe(path);
  });

  it("records the first page's logos from the account's last open while the page loads, and answers only the page's own", async () => {
    const { store } = setup();
    const OLD = "https://logos.composio.dev/api/old";
    const NEW = "https://logos.composio.dev/api/new";
    await store.put("t_a#logo#page", { icons: [URL_OK, OLD, "http://logos.composio.dev/api/plain", 7] }, new Date(NOW.getTime() + 3600_000));
    let answer!: (icons: Array<string | undefined>) => void;
    const page = new Promise<Array<string | undefined>>((r) => { answer = r; });
    const named = nameFirstPageLogos(store, "t_a", page, NOW);
    await new Promise((r) => setTimeout(r, 0));
    // Before the page is back: its last open's https logos are recorded, the plain-http one and the number never.
    expect(store.held.has(`logo#src#${logoKey(URL_OK)}`)).toBe(true);
    expect(store.held.has(`logo#src#${logoKey(OLD)}`)).toBe(true);
    expect(store.held.has(`logo#src#${logoKey("http://logos.composio.dev/api/plain")}`)).toBe(false);
    answer([URL_OK, NEW, undefined, URL_OK]);
    const paths = await named;
    // Only the page's own logos are named, the one it added included; the page's icons are kept for the next open.
    expect(Object.fromEntries(paths)).toEqual({ [URL_OK]: logoPath(logoKey(URL_OK)), [NEW]: logoPath(logoKey(NEW)) });
    expect(await store.get("t_a#logo#page")).toEqual({ icons: [URL_OK, NEW] });
  });

  // The kept icons are the account's: deleting the account deletes them, as every item under its prefix.
  it("keeps the first page's icons under the account's prefix, so deleting the account deletes them", () => {
    expect(firstPageKey("t_a")).toBe("t_a#logo#page");
    expect(isAccountItem(firstPageKey("t_a"), "t_a")).toBe(true);
    expect(isAccountItem(firstPageKey("t_a"), "t_b")).toBe(false);
  });

  it("keeps the first page's icons only when they change, and names the page's logos when nothing is kept or the read fails", async () => {
    const { store } = setup();
    const puts: string[] = [];
    const counted = { ...store, put: async (key: string, value: unknown, at: Date) => { puts.push(key); return store.put(key, value, at); } };
    expect(Object.fromEntries(await nameFirstPageLogos(counted, "t_a", Promise.resolve([URL_OK]), NOW))).toEqual({ [URL_OK]: logoPath(logoKey(URL_OK)) });
    expect(puts).toEqual([`logo#src#${logoKey(URL_OK)}`, "t_a#logo#page"]);
    puts.length = 0;
    await nameFirstPageLogos(counted, "t_a", Promise.resolve([URL_OK]), NOW);
    expect(puts).toEqual([]);
    const failing = { ...store, get: async () => { throw new Error("store down"); } };
    const many = Array.from({ length: NAMED_MAX + 5 }, (_, i) => `https://logos.composio.dev/api/app${i}`);
    expect((await nameFirstPageLogos(failing, "t_b", Promise.resolve(many), NOW)).size).toBe(NAMED_MAX);
    expect(await nameFirstPageLogos(undefined, "t_a", Promise.resolve([URL_OK]), NOW)).toEqual(new Map());
  });

  it("fetches a recorded logo once, draws it as a small PNG, and serves it from the store after", async () => {
    const { store, fetched, deps } = setup();
    await nameLogos(store, [URL_OK], NOW);
    const first = await logoFor(store, logoKey(URL_OK), deps);
    expect(first && pngOK(first.png)).toBe(true);
    const view = new DataView(first!.png.buffer, first!.png.byteOffset);
    expect(Math.max(view.getUint32(16), view.getUint32(20))).toBe(LOGO_PX);
    const again = await logoFor(store, logoKey(URL_OK), deps);
    expect(again?.png).toEqual(first!.png);
    expect(fetched).toEqual([URL_OK]);
  });

  it("serves nothing and fetches nothing for a key it didn't record, or one the catalog stopped naming", async () => {
    const { store, fetched, deps } = setup();
    expect(await logoFor(store, logoKey(URL_OK), deps)).toBeUndefined();
    expect(await logoFor(store, "not-a-key", deps)).toBeUndefined();
    await nameLogos(store, [URL_OK], NOW);
    await logoFor(store, logoKey(URL_OK), deps);
    // The record expires (30 days without the catalog naming it): the PNG kept isn't served any more.
    store.held.delete(`logo#src#${logoKey(URL_OK)}`);
    expect(await logoFor(store, logoKey(URL_OK), deps)).toBeUndefined();
    expect(fetched).toEqual([URL_OK]);
  });

  it("refuses a hostile SVG with a 404 and loads nothing it names: an external href, a huge or long viewBox, an entity bomb", async () => {
    const hostile = {
      "external image": `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><image xlink:href="https://evil.example/track.png" width="10" height="10"/></svg>`,
      "file image": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="file:///etc/passwd" width="10" height="10"/></svg>`,
      "external use": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><use href="https://evil.example/s.svg#a"/></svg>`,
      "external url()": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" style="fill:url(https://evil.example/p)"/></svg>`,
      "billion laughs": `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "lol"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>&c;</text></svg>`,
      "huge viewBox": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000000000 1000000000"><rect width="1000000000" height="1000000000"/></svg>`,
      "long viewBox": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100000 1"><rect width="100000" height="1"/></svg>`,
      "script": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>fetch("https://evil.example")</script></svg>`,
    };
    for (const [name, text] of Object.entries(hostile)) {
      forgetRecorded();
      const { store, deps } = setup(svg(text));
      const url = `https://logos.composio.dev/api/${name.replace(/\W/g, "")}`;
      await nameLogos(store, [url], NOW);
      expect(await logoFor(store, logoKey(url), deps), name).toBeUndefined();
    }
    // The checks before drawing name why.
    expect(unsafeSVG(hostile["external image"])).toBe("an href that points outside");
    expect(unsafeSVG(hostile["billion laughs"])).toBe("a DOCTYPE or an entity");
    expect(unsafeSVG(hostile["external url()"])).toBe("a url() that points outside");
    expect(unsafeSVG(STRIPE)).toBe("");
  });

  it("draws an SVG with the public SVG 1.1 DOCTYPE many editors write, and still refuses one that declares anything", async () => {
    const doctype = `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">`;
    const editor = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n${doctype}\n${STRIPE}`;
    const { store, deps } = setup(svg(editor));
    await nameLogos(store, [URL_OK], NOW);
    expect(pngOK((await logoFor(store, logoKey(URL_OK), deps))!.png)).toBe(true);
    expect(withoutPublicDoctype(editor)).not.toContain("DOCTYPE");
    // An internal subset is where entities are declared: it stays, and is refused.
    const subset = `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY a "x">]>${STRIPE}`;
    expect(unsafeSVG(withoutPublicDoctype(subset))).toBe("a DOCTYPE or an entity");
    expect(unsafeSVG(withoutPublicDoctype(`<!DOCTYPE svg SYSTEM "file:///etc/passwd">${STRIPE}`))).toBe("a DOCTYPE or an entity");
  });

  it("draws every logo centred on a light rounded tile, so a dark one reads on a dark screen", async () => {
    const black = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#000"/></svg>`;
    const img = pixels(await render(black));
    expect([img.w, img.h]).toEqual([LOGO_PX, LOGO_PX]);
    expect(img.at(0, 0)[3]).toBe(0); // a rounded corner
    expect(img.at(LOGO_PX / 2, 2)).toEqual([255, 255, 255, 255]); // the tile, around the logo
    expect(img.at(LOGO_PX / 2, LOGO_PX / 2)).toEqual([0, 0, 0, 255]); // the logo, in the middle
  });

  it("draws the same pictures as when each drawing compiled its own library", async () => {
    // Taken from the code before that. A new version of the library may draw otherwise: look at both, then change these.
    const sum = (png: Uint8Array) => createHash("sha256").update(png).digest("hex").slice(0, 16);
    const shaded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"><defs><linearGradient id="g"><stop offset="0" stop-color="#e91e63"/><stop offset="1" stop-color="#1b2a4a"/></linearGradient></defs><path d="M2 4 C 20 40 44 -8 62 28 Z" fill="url(#g)" opacity=".6"/><circle cx="32" cy="16" r="9" stroke="#0a0" stroke-width="1.5" fill="none"/></svg>`;
    const raster = rawPNG(24, 12, [200, 30, 90, 180]);
    expect([sum(await render(STRIPE)), sum(await render(shaded)), sum(await render({ png: raster })), sum(await reencode(raster, "image/png", { w: 48, h: 24 }))]).toEqual(["c03b42dadfac88d6", "58a0c26ee8a69dcd", "c6a65e17c0f1f8a9", "2f3a95af355bcef3"]);
  });

  it("keeps the drawing library on V8's quick compiler, and leaves the second one to every other library", async () => {
    const drawing = await drawingLibrary();
    expect(await drawingLibrary()).toBe(drawing); // compiled once
    // V8 says itself which of its two compilers made a function: Liftoff is the quick one.
    setFlagsFromString("--allow-natives-syntax");
    const quick = new Function("f", "return %IsLiftoffFunction(f)") as (f: unknown) => boolean;
    const nothing = Object.fromEntries(WebAssembly.Module.imports(drawing).map((i) => [i.name, () => 0]));
    const modules = new Set(WebAssembly.Module.imports(drawing).map((i) => i.module));
    const own = new WebAssembly.Instance(drawing, Object.fromEntries([...modules].map((m) => [m, nothing]))).exports.__wbindgen_add_to_stack_pointer as (n: number) => number;
    // (func (export "f") (param i32) (result i32) local.get 0, i32.const 1, i32.add), compiled after it.
    const other = new WebAssembly.Instance(await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 127, 1, 127, 3, 2, 1, 0, 7, 5, 1, 1, 102, 0, 0, 10, 9, 1, 7, 0, 32, 0, 65, 1, 106, 11]))).exports.f as (n: number) => number;
    own(0); other(0);
    expect([quick(own), quick(other)]).toEqual([true, true]);
    for (let turn = 0; turn < 100 && quick(other); turn++) {
      for (let i = 0; i < 300_000; i++) { own(0); other(0); }
      await new Promise((r) => setTimeout(r, 20));
    }
    expect([quick(own), quick(other)]).toEqual([true, false]);
  });

  it("stops a drawing that takes too long", async () => {
    const hang = join(tmpdir(), `logo-hang-${process.pid}.mjs`);
    writeFileSync(hang, "setInterval(() => {}, 1000);\n");
    await expect(render(STRIPE, { ms: 200, worker: pathToFileURL(hang) })).rejects.toThrow("took too long");
  });

  it("keeps a failed source for a day without trying again, and stores no more than a day's budget of new logos", async () => {
    const { store, fetched, deps } = setup(new Error("answered 500"));
    await nameLogos(store, [URL_OK], NOW);
    expect(await logoFor(store, logoKey(URL_OK), deps)).toBeUndefined();
    expect(await logoFor(store, logoKey(URL_OK), deps)).toBeUndefined();
    expect(fetched).toEqual([URL_OK]);

    forgetRecorded();
    const spent = setup();
    await spent.store.put(`logo#new#${NOW.toISOString().slice(0, 10)}`, { n: NEW_A_DAY }, new Date(NOW.getTime() + 86_400_000));
    await nameLogos(spent.store, [URL_OK], NOW);
    expect(await logoFor(spent.store, logoKey(URL_OK), spent.deps)).toBeUndefined();
    expect(spent.fetched).toEqual([]);
  });

  it("draws a PNG source on its tile too, and refuses one too big or not a PNG", async () => {
    // A raster logo as a vendor sends it, black to its edges, with no tile of its own.
    const png = rawPNG(16, 16, [0, 0, 0, 255]);
    expect(pixels(png).at(8, 0)).toEqual([0, 0, 0, 255]);
    const ok = setup({ type: "image/png", bytes: png });
    await nameLogos(ok.store, [URL_OK], NOW);
    const tiled = (await logoFor(ok.store, logoKey(URL_OK), ok.deps))!.png;
    expect(pngOK(tiled)).toBe(true);
    expect(pixels(tiled).w).toBe(LOGO_PX);
    expect(pixels(tiled).at(LOGO_PX / 2, 2)).toEqual([255, 255, 255, 255]);
    forgetRecorded();
    const fake = setup({ type: "image/png", bytes: new TextEncoder().encode("<svg/>") });
    await nameLogos(fake.store, [URL_OK], NOW);
    expect(await logoFor(fake.store, logoKey(URL_OK), fake.deps)).toBeUndefined();
    forgetRecorded();
    const other = setup({ type: "text/html", bytes: new TextEncoder().encode("<html>") });
    await nameLogos(other.store, [URL_OK], NOW);
    expect(await logoFor(other.store, logoKey(URL_OK), other.deps)).toBeUndefined();
  });

  it("reaches only public addresses, judged after the name resolves", async () => {
    for (const ip of ["10.0.0.1", "127.0.0.1", "169.254.169.254", "172.16.5.4", "192.168.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fd00:ec2::254", "::ffff:169.254.169.254", "64:ff9b::a9fe:a9fe", "2001:db8::1"]) {
      expect(publicAddress(ip), ip).toBe(false);
    }
    for (const ip of ["104.18.12.34", "8.8.8.8", "2606:4700::6810:84e5", "::ffff:8.8.8.8"]) expect(publicAddress(ip), ip).toBe(true);
    const resolver = (answers: dns.LookupAddress[]) => ((_h: string, _o: unknown, cb: (e: null, a: dns.LookupAddress[]) => void) => cb(null, answers)) as unknown as typeof dns.lookup;
    const ask = (answers: dns.LookupAddress[]) => new Promise<string>((done) =>
      publicLookup(resolver(answers))("logos.example", {}, (err, address) => done(err ? `refused: ${(err as NodeJS.ErrnoException).code}` : String(address))));
    expect(await ask([{ address: "104.18.12.34", family: 4 }])).toBe("104.18.12.34");
    expect(await ask([{ address: "169.254.169.254", family: 4 }])).toBe("refused: ENOTPUBLIC");
    // One private answer among public ones refuses the name: a rebinding name can't slip one in.
    expect(await ask([{ address: "104.18.12.34", family: 4 }, { address: "10.0.0.7", family: 4 }])).toBe("refused: ENOTPUBLIC");
  });

  it("fetches only https on the default port to a host name, and a name resolving inside fails before any request", async () => {
    expect(fetchable(URL_OK)).toBe(true);
    for (const bad of ["http://logos.composio.dev/x", "https://logos.composio.dev:8443/x", "https://127.0.0.1/x", "https://[::1]/x", "https://u:p@logos.composio.dev/x", "file:///etc/passwd", "not a url"]) {
      expect(fetchable(bad), bad).toBe(false);
    }
    await expect(fetchSource("http://logos.composio.dev/x")).rejects.toThrow("not a URL we fetch");
    const inside = ((_h: string, _o: unknown, cb: (e: null, a: dns.LookupAddress[]) => void) => cb(null, [{ address: "169.254.169.254", family: 4 }])) as unknown as typeof dns.lookup;
    await expect(fetchSource("https://metadata.example/latest", inside)).rejects.toThrow("isn't public");
  });
});
