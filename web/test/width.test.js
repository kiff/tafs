import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (f) => readFileSync(new URL(`../src/ui/${f}`, import.meta.url), "utf8");
const css = readFileSync(new URL("../app.css", import.meta.url), "utf8");

// The web uses the width a window has: a list or a table begins beside the sidebar and takes it;
// what's read or written keeps a line that can be read.
test("each list or table page is wide, and a page that's read or written isn't", () => {
  for (const [file, cls] of [["home.js", '"wide"'], ["record.js", '"record wide"'], ["apps.js", '"apps wide"'],
    ["needsyou.js", '"needs-you-screen wide"'], ["calendar.js", '"calendar wide"'], ["usage.js", '"usage wide"']]) {
    assert.ok(src(file).includes(`h("main", { class: ${cls}`), `${file}: its page is wide`);
    assert.ok(!/h\("main", \{\}/.test(src(file)), `${file}: no page of it keeps the read line`);
  }
  for (const file of ["chat.js", "account.js", "onboarding.js", "signin.js"]) {
    assert.ok(!/h\("main", \{[^}]*\bwide\b/.test(src(file)), `${file}: what's read or written keeps main's line`);
  }
});

test("a wide page starts beside the sidebar and ends past 1600; the plain one keeps 960, centred", () => {
  const wide = css.match(/main\.wide \{([^}]*)\}/)?.[1] ?? "";
  assert.match(wide, /max-width: 1680px/);
  assert.match(wide, /margin: 0;/, "beside the sidebar, not centred in the window");
  assert.match(css, /main \{ max-width: 960px; margin: 0 auto;/);
});

test("on the Overview a taf's name stays on one line, and narrower, a column goes before it breaks", () => {
  assert.match(css, /\.overview \.taf-cell \.name \{ white-space: nowrap;/);
  assert.match(css, /@media \(max-width: 1180px\) \{ \.overview th:nth-child\(4\), \.overview td:nth-child\(4\) \{ display: none; \} \}/);
  assert.match(css, /@media \(max-width: 560px\) \{ \.overview th:nth-child\(3\), \.overview td:nth-child\(3\) \{ display: none; \} \}/);
});

test("the first page keeps one column, centred, whatever the window's width", () => {
  const welcome = css.match(/\.sign-in\.welcome \{([^}]*)\}/)?.[1] ?? "";
  assert.match(welcome, /max-width: 560px/);
  assert.match(welcome, /margin: 0 auto/);
});

test("in a short window the first page's drawing is smaller, so Continue stands in view", () => {
  const short = css.match(/@media \(max-height: 760px\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.match(short, /\.welcome \.first-run-art \{ max-width: 104px;/);
  assert.match(short, /\.sign-in\.welcome \{ padding-top: 16px; gap: 10px; \}/);
});
