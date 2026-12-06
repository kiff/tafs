// End to end: the side panel reads in its language's direction. Chromium is started in a right-to-left language and in a
// left-to-right one, and the panel's page takes the direction Chrome gives the extension's words (`@@bidi_dir`) and the
// language they're in, so its start and end sides follow.

import { test } from "node:test";
import assert from "node:assert/strict";
import { playwright, start } from "./harness.mjs";

const skip = !playwright;

for (const [lang, dir] of [["ar", "rtl"], ["he", "rtl"], ["en-US", "ltr"], ["fr", "ltr"]]) {
  test(`in ${lang}, the side panel reads ${dir}`, { skip, timeout: 60_000 }, async () => {
    const h = await start({ pair: false, lang });
    try {
      const got = await h.inPanel(`({ dir: document.documentElement.dir, lang: document.documentElement.lang, css: getComputedStyle(document.body).direction })`);
      assert.equal(got.dir, dir);
      assert.equal(got.css, dir, "the layout follows it");
      assert.equal(got.lang.split("-")[0], lang.split("-")[0], "the page names its language");
    } finally {
      await h.close();
    }
  });
}
