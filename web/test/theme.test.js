// Account's Theme (ui/theme.js): Light, Dark or System, kept in this browser; System sets nothing, so the system rules.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readTheme, applyTheme, chooseTheme, THEME_KEY } from "../src/ui/theme.js";

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

test("System is the default, and anything else stored reads as System", () => {
  assert.equal(readTheme(store()), "system");
  const s = store(); s.setItem(THEME_KEY, "purple");
  assert.equal(readTheme(s), "system");
  assert.equal(readTheme({ getItem: () => { throw new Error("blocked"); } }), "system");
});

test("Light and Dark set the page's data-theme; System clears it", () => {
  const root = { dataset: {} };
  applyTheme(root, "dark");
  assert.equal(root.dataset.theme, "dark");
  applyTheme(root, "system");
  assert.equal("theme" in root.dataset, false);
});

test("a choice is kept and applied; an unknown one changes nothing", () => {
  const s = store(), root = { dataset: {} };
  chooseTheme(s, root, "light");
  assert.equal(readTheme(s), "light");
  assert.equal(root.dataset.theme, "light");
  chooseTheme(s, root, "neon");
  assert.equal(readTheme(s), "light");
});
