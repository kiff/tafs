import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A tint's share is a percentage of 0 to 100: a larger one is invalid CSS, and the browser drops the whole colour.
test("every color-mix share in app.css is 100% or less", () => {
  const css = readFileSync(new URL("../app.css", import.meta.url), "utf8");
  const shares = [...css.matchAll(/color-mix\(in srgb, [^,]+? (\d+(?:\.\d+)?)%/g)].map((m) => Number(m[1]));
  assert.ok(shares.length > 0);
  assert.deepEqual(shares.filter((n) => n > 100), []);
});
