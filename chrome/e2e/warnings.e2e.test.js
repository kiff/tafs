// End to end: what Chrome warns about the manifest, as it computes it itself (chrome.management.getPermissionWarningsByManifest).
// An update whose warnings aren't all among the installed build's is disabled by Chrome until its owner accepts it again, so
// every install would stop. 0.2.37 moved the host permissions from https://*/* and wss://*/* to <all_urls> (Chrome captures a
// tab only for <all_urls> or activeTab); this checks that the move added no warning, against 0.2.36's list.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { playwright, start, inWorker } from "./harness.mjs";

const skip = !playwright;
let h;

// The warnings of 0.2.36, the last build on the store before <all_urls>, read from Chromium with its host list.
const PUBLISHED = ["Read and change all your data on all websites", "View and manage your tab groups"];

before(async () => {
  if (!skip) h = await start({ pair: false });
});

after(async () => {
  if (h) await h.close();
});

function warnings(manifest) {
  return inWorker(h, (text) => new Promise((ok, no) => chrome.management.getPermissionWarningsByManifest(text, (w) => (chrome.runtime.lastError ? no(new Error(chrome.runtime.lastError.message)) : ok(w)))), JSON.stringify(manifest));
}

test("the manifest warns of nothing 0.2.36 didn't, so an update is never disabled to ask again", { skip }, async () => {
  const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));
  const was = await warnings({ ...manifest, host_permissions: ["https://*/*", "wss://*/*"] });
  assert.deepEqual([...was].sort(), [...PUBLISHED].sort(), "Chromium reads 0.2.36's host list as it did");
  const now = await warnings(manifest);
  assert.deepEqual(now.filter((w) => !was.includes(w)), [], "a warning 0.2.36 didn't have");
  // The check itself: one more permission that warns is seen.
  const more = await warnings({ ...manifest, permissions: [...manifest.permissions, "history"] });
  assert.ok(more.some((w) => !was.includes(w)), JSON.stringify(more));
});
