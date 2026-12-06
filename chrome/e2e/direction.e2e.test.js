// End to end: the side panel reads in its language's direction. Chromium is started in a right-to-left language and in a
// left-to-right one, and the panel's page takes the language of the catalog served and that language's direction, so its
// start and end sides follow. A language the extension doesn't ship gets the English catalog, and reads left to right.

import { test } from "node:test";
import assert from "node:assert/strict";
import { playwright, start } from "./harness.mjs";

const skip = !playwright;

// Persian isn't shipped: Chrome serves the English catalog, so the words, and so the page, are English, left to right.
for (const [lang, dir, words] of [["ar", "rtl", "ar"], ["he", "rtl", "he"], ["en-US", "ltr", "en"], ["fr", "ltr", "fr"], ["fa", "ltr", "en"]]) {
  test(`in ${lang}, the side panel reads ${dir}`, { skip, timeout: 60_000 }, async () => {
    const h = await start({ pair: false, lang });
    try {
      const got = await h.inPanel(`({ dir: document.documentElement.dir, lang: document.documentElement.lang, css: getComputedStyle(document.body).direction })`);
      assert.equal(got.dir, dir);
      assert.equal(got.css, dir, "the layout follows it");
      assert.equal(got.lang, words, "the page names its words' language");
    } finally {
      await h.close();
    }
  });
}
