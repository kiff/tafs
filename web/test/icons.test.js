// The web's brand (ui/brand.js): its line icons are Android's drawables path for path, every image it draws is in
// web/assets, and a taf's still and initial are the iPad's (`TafRowMascot.face`, `Taf.initial`).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

globalThis.document ??= { documentElement: { lang: "en" } };
const { ICONS, ASSET_FILES, face, initial } = await import("../src/ui/brand.js");

const DRAWABLES = { bell: "ic_bell", list: "ic_list", calendar: "ic_calendar", chart: "ic_chart", connect: "ic_connect", hand: "ic_hand", person: "ic_person", sparkle: "ic_sparkle",
  clock: "ic_item_clock", chevron: "ic_chevron_right", back: "ic_chevron_left", plane: "ic_item_plane", tick: "ic_tick" };

test("each icon is its Android drawable's paths and stroke widths, unchanged", () => {
  assert.deepEqual(Object.keys(ICONS).sort(), Object.keys(DRAWABLES).sort());
  for (const [name, file] of Object.entries(DRAWABLES)) {
    const xml = readFileSync(new URL(`../../android/app/src/main/res/drawable/${file}.xml`, import.meta.url), "utf8");
    const paths = [...xml.matchAll(/<path([\s\S]*?)\/>/g)].map((m) => {
      const a = Object.fromEntries([...m[1].matchAll(/android:(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
      return { d: a.pathData, w: Number(a.strokeWidth ?? 0), fill: "fillColor" in a };
    });
    assert.deepEqual(ICONS[name], paths, name);
  }
});

test("every image the page draws is in web/assets", () => {
  for (const f of ASSET_FILES) assert.ok(existsSync(new URL(`../assets/${f}`, import.meta.url)), f);
});

test("a taf's still is the iPad's for its state, and its initial is Taf.initial's", () => {
  assert.deepEqual(["working", "waiting", "paused", "halted", "", undefined].map(face), ["working", "needs-you", "idle", "idle", "idle", "idle"]);
  assert.equal(initial("rae"), "R");
  assert.equal(initial("istanbul"), "I", "Unicode's capitals, not the page's language's");
  assert.equal(initial("\u{1F469}\u200D\u{1F4BB} Dev"), "\u{1F469}\u200D\u{1F4BB}", "a whole grapheme");
  assert.equal(initial(""), "");
});

test("a taf's initial square takes any size, as TafAvatar: its side, 0.3 of it rounded, the letter at half", async () => {
  const made = [];
  globalThis.document.createElement = (tag) => { const el = { tag, style: {}, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); }, addEventListener() {} }; made.push(el); return el; };
  globalThis.document.createTextNode = (t) => ({ text: t });
  const { tafAvatar } = await import("../src/ui/brand.js");
  for (const size of [28, 30, 32, 34]) {
    const el = tafAvatar({ name: "rae", color: 1 }, size);
    assert.deepEqual(el.style, { width: `${size}px`, height: `${size}px`, borderRadius: `${size * 0.3}px`, fontSize: `${size * 0.5}px` });
    assert.equal(el.children[0].text, "R");
  }
});
