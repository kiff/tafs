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

import { mkdtempSync, symlinkSync, rmSync } from "node:fs";

test("a link into the repository is the repository: the package never empties it through one", () => {
  const dir = mkdtempSync(join(tmpdir(), "tafs-web-link-"));
  try {
    symlinkSync(ROOT, join(dir, "repo"));
    symlinkSync(join(ROOT, "chrome"), join(dir, "chrome"));
    assert.equal(outputOK(join(dir, "repo")), false);
    assert.equal(outputOK(join(dir, "chrome")), false);
    assert.equal(outputOK(join(dir, "repo", "web", "dist")), true, "web/dist through a link is still web/dist");
    assert.equal(outputOK(join(dir, "out")), true, "a new folder beside the links");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
