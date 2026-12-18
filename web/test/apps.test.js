import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readApps, morePage, statusOf, buttonKey } from "../src/apps.js";

const contract = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}.json`, import.meta.url), "utf8")).answer;

test("tafs cloud's page reads as Yours then Discover, each row's status and button as the Mac's", () => {
  const page = readApps(contract("connect-apps"));
  assert.deepEqual(page.yours.map((r) => r.title), ["Gmail", "Stripe", "Pipedrive"]);
  assert.deepEqual(page.discover.map((r) => r.title), ["GitHub issues: reads and drafts", "Notion: pages and databases", "Example CRM", "Typeform"]);
  assert.deepEqual(page.next, { cursor: "cur_2", provider: "p" });
  assert.equal(page.byKey, true);
  const [gmail, stripe, pipedrive] = page.yours;
  assert.deepEqual([statusOf(gmail).key, buttonKey(gmail), gmail.asksCoach], ["connect.sign_in_again", "connect.sign_in_again", true]);
  assert.deepEqual([statusOf(stripe).key, stripe.asksCoach], ["connect.status.connected", false]);
  assert.deepEqual([statusOf(pipedrive).key, buttonKey(pipedrive)], ["connect.signed_in_row", "coach.ask"]);
  const crm = page.discover.find((r) => r.title === "Example CRM");
  assert.deepEqual([statusOf(crm).text, crm.asksCoach], ["Needs setting up first. Ask tafs to enable it.", false]);
  assert.equal(statusOf(page.discover[0]), undefined);
});

test("the next page goes under it, an app already shown kept once; a page with no apps or no title reads empty", () => {
  const first = readApps(contract("connect-apps"));
  const both = morePage(first, readApps(contract("connect-apps-next")));
  assert.equal(both.discover.filter((r) => r.title === "Notion: pages and databases").length, 1);
  assert.ok(both.discover.some((r) => r.title === "Slack"));
  assert.equal(both.next, undefined);
  assert.deepEqual(readApps({ apps: [{ state: "available" }, null] }), { yours: [], discover: [], byKey: false, next: undefined });
  assert.deepEqual(readApps(null).yours, []);
});
