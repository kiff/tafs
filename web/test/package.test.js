import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { outputOK } from "../scripts/package.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

test("the package's output is never the repository, a folder holding it, or another of its folders", () => {
  for (const out of [ROOT, join(ROOT, ".."), "/", join(ROOT, "web"), join(ROOT, "chrome"), join(ROOT, "web/src")]) {
    assert.equal(outputOK(out), false, out);
  }
  assert.equal(outputOK(join(ROOT, "..cache")), false, "a folder named ..cache is inside the repository");
  assert.equal(outputOK(join(ROOT, "web", "..dist")), false);
  assert.equal(outputOK(join(ROOT, "web/dist")), true);
  assert.equal(outputOK(join(tmpdir(), "tafs-web-package")), true);
});
