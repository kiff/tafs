// The web's side of each module's comparison with the iPad: every main screen at the iPad's capture size (a 13-inch iPad
// in portrait, 1032 × 1376 at 2×, as ios.yml's screenshots), light and
// dark, against the local fake, saved where TAFS_WEB_CAPTURES points (the Web workflow uploads them). Nothing is asserted
// about the look here: the captures go beside the iPad's, for the owner's eye. A screen that doesn't open fails the test.

import { test, before, after } from "node:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { serve } from "../fake/server.mjs";

// The iPad's own sample (ios.yml's screenshots, `ipad-signed-in`), so the owner sees the same screen twice: five tafs, three
// of them waiting on a held call each, with the iPad's names, colours, Card counts and reasons (ios Words.Sample). Built
// from the Home contract's own taf entry, so every field the page reads stays in tafs cloud's shape.
const HOME = JSON.parse(readFileSync(new URL("../../contracts/home.json", import.meta.url), "utf8")).answer;
const SAMPLE = [
  // name, id, KIFF agent, colour (Theme.tafColors), waiting, Card calls used of limit
  ["Support replies", "taf-supp0000000000000000", "support", 4, true, 12, 40],
  ["Deploys", "taf-depl0000000000000000", "deploys", 1, true, 1, 10],
  ["Late parcels", "taf-parc0000000000000000", "parcels", 3, true, 1, 100],
  ["Lead follow-up", "taf-lead0000000000000000", "leads", 0, false, 2, 50],
  ["Access", "taf-accs0000000000000000", "access", 2, false, 1, 40],
];
// Your brief as the iPad's sample shows it (`-brief YES`): two decisions, what got done, the next move and the rest.
const sampleBrief = () => ({
  at: "2026-11-01T07:00:00.000Z", next_at: "2026-11-01T17:00:00.000Z",
  decisions: [
    { id: "d-parcels", question: "Send 3 delay messages for parcels due Friday?", answers: [{ words: "Send the 3", answer: "approve", recommended: true }, { words: "Not now", answer: "refuse", decline: true }],
      why: "All three are confirmed late by the carrier and were checked by Late parcels.", meanwhile: "other messages carry on; these three wait.", deadline_words: "by Fri 12:00",
      urgent: false, later: { words: "Later" }, note: "Send the 3 opens three approvals, one after the other.", ref: { kind: "hold", id: "h1", taf: "taf-parc0000000000000000" } },
    { id: "d-lead", question: "Offer Lumen & Co 15% off their quote?", answers: [{ words: "Send", answer: "approve", recommended: true }, { words: "Don't offer", answer: "refuse", decline: true }],
      why: "They asked for a better price, and the quote is 9 days old.", meanwhile: "the offer is held; nothing is sent.", urgent: false, later: { words: "Later" },
      ref: { kind: "hold", id: "h2", taf: "taf-lead0000000000000000" } },
  ],
  done: [
    { cases: [{ name: "Late parcels", words: "12 parcels tracked, 2 running late: 5120, 5134", state: "" }], value: "2 running late" },
    { cases: [{ name: "Studio Kaya, quote request", words: "replied Tuesday · waiting for their answer · next check Friday", state: "waiting" },
      { name: "Nord Atelier, call booked", words: "confirmed Thursday · closed", state: "closed" },
      { name: "Lumen & Co, discount asked", words: "waits for your yes · last checked Monday 14:00", state: "waiting" }] },
  ],
  next_move: { words: "Draft a second follow-up for these 3 leads with no reply after 7 days?", start: "Start", dismiss: "Dismiss" },
  rest: { count: 14, words: "14 things wait that need nothing from you now" },
  credits: { words: "Today: 38 credits, the lead's runs included." },
  labels: [{ id: "parcels", name: "Parcels", count: 5, waiting: 1 }, { id: "leads", name: "Leads", count: 2, waiting: 0 }],
  words: { title: "Your brief", when: "Morning brief · 08:00 · next at 18:00", all: "All", decisions: "Decisions · 2", done: "Done since last evening" },
});

const sampleTafs = () => SAMPLE.map(([name, id, agent, color, waiting, used, limit]) => {
  const base = structuredClone(HOME.tafs[0]);
  const card = base.card.cards[0];
  delete card.total;
  card.calls = { ...card.calls, limit, used };
  base.card.cards = [card];
  return { ...base, id, name, kiff_agent: agent, color, state: waiting ? "waiting" : "working", waiting: waiting ? 1 : 0,
    work: { status: waiting ? "waiting" : "idle", line: "", needs_you: waiting ? 1 : 0, attention: false }, health: undefined,
    relevant_now: waiting, next_run_words: undefined, next_run: undefined };
});
const sampleHolds = () => {
  const later = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const hold = (id, subject, title, reason) => ({ id, subject, title, reason_text: reason, created_at: "2026-12-19T09:00:00Z", expires_at: later,
    accounting_version: 1, askable: false, askable_reason: "phone_only" });
  return [
    hold("exc_deploy", "deploys", "Run migration 0042_orders_index", "Schema migrations: always asks you"),
    hold("exc_parcel", "parcels", "Send a new parcel for order #5098", "Reships: always asks you"),
    hold("exc_promise", "support", "Promise a replacement on ticket #7802", "Promises: always asks you"),
  ];
};

const out = process.env.TAFS_WEB_CAPTURES;
let browser, fake;
before(async () => {
  fake = await serve(0);
  // The iPad's sample is its account's owner, who may use Coach: so is this one, or Your brief's next move has no Start.
  fake.state.access = { agents: { ...fake.state.access?.agents, setup: { use: true, oversee: false, manage: false } } };
  fake.state.homeNeeds = { tafs: sampleTafs(), needs_you: { count: 3, words: "3 need you." } };
  fake.state.holds = sampleHolds();
  // Connect apps as the iPad's capture shows it: tafs cloud's own sample answer (Gmail and Zendesk connected and used by
  // two tafs, four apps to connect), the one the store's captures serve, so the two pages can be held row by row.
  fake.state.appsAnswer = JSON.parse(readFileSync(new URL("../../contracts/connect-apps-sample/en.json", import.meta.url), "utf8")).answer;
  // Setup's job and notes, as the iPad's sample has them for Support replies; the others' jobs by name.
  fake.state.tafsList = { removing: [], tafs: SAMPLE.map(([name, id]) => ({ id, name, job: name === "Support replies"
    ? "Answer support tickets the same day. Promises of a refund, a discount or a replacement wait for you. Never send a customer's details to anyone else."
    : `${name}, within its Card.` })) };
  fake.state.knobs = Object.fromEntries(SAMPLE.map(([, id]) => [id, { wakes: [
    { id: "trg_schedule_1", kind: "schedule", label: "Weekdays 09:00", words: "Every weekday at 09:00" },
    { id: "trg_event_1", kind: "app_event", label: "New ticket", words: "When a ticket comes in on Zendesk" },
    { id: "trg_follow_1", kind: "follow_up", label: "Check again", words: "Check ticket #4825 again", expires: "2026-11-04T09:00:00.000Z" }], setting: { wakes: [], busy: "skip", results: [] } }]));
  fake.state.setups = Object.fromEntries(SAMPLE.map(([, id]) => [id, { memory: { count: 3, title: "3 notes", latest: "You'd rather I explain a decision in one line than in a paragraph." },
    connections: [{ id: "grt_zendesk", name: "Zendesk", status: "connected", reconnect: false, action_count: 3, action_words: "3 actions", running: false },
      { id: "grt_slack", name: "Slack", status: "connected", reconnect: false, action_count: 1, action_words: "1 action", running: true }],
    workflow: { title: "Workflow", summary: "Reads new tickets, drafts replies, asks before promises", steps: [
      { number: 1, label: "Read new tickets", words: "", app: "Zendesk", running: false }, { number: 2, label: "Reply", words: "Promises wait for you", app: "Zendesk", running: true },
      { number: 3, label: "Tell the team", words: "", app: "Slack", running: false }] } }]));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  fake?.server.close();
});

// The iPad's capture size, a 13-inch iPad in portrait at 2×, unless a size is given (a laptop's, below).
async function signedIn(colorScheme, size = { viewport: { width: 1032, height: 1376 }, deviceScaleFactor: 2 }) {
  const ctx = await browser.newContext({ locale: "en-US", colorScheme, ...size });
  const p = await ctx.newPage();
  await p.goto(`${fake.url}/web/?fake`);
  // The welcome, before signing in: the iPad's first screen (`ipad-1-welcome`).
  if (out && !size.laptop) { await p.waitForSelector("#continue"); await p.screenshot({ path: join(out, `web-welcome-${colorScheme}.png`) }); }
  await p.check("#consent");
  await p.click("#continue");
  await p.click("#approve");
  await p.click("#lets-go");
  await p.click("#onboarding-skip");
  await p.waitForSelector("tr[data-taf]");
  return { ctx, p };
}

for (const scheme of ["light", "dark"]) {
  test(`the main screens, ${scheme}: Overview, Needs you, a taf, Coach, Account`, { skip: !out }, async () => {
    mkdirSync(out, { recursive: true });
    const { ctx, p } = await signedIn(scheme);
    const shot = (name) => p.screenshot({ path: join(out, `web-${name}-${scheme}.png`) });
    // Close what's new, if it's over Home, so the Overview itself is captured.
    if (await p.locator("#consent-not-now").count()) await p.click("#consent-not-now");
    await shot("overview");
    await p.click("#side-needsYou");
    await p.waitForSelector(".needs-you-screen");
    await shot("needs-you");
    await p.click("#side-overview");
    await p.waitForSelector("tr[data-taf]");
    await p.click("tr[data-taf]");
    await p.waitForSelector(".taf-tabs, [role='tablist']");
    await shot("taf");
    await p.click("#tab-card");
    await p.waitForSelector("#card-rules");
    await shot("card");
    await p.click("#tab-setup");
    await p.waitForSelector("#setup-memory");
    await shot("setup");
    await p.click("#setup-starts");
    await p.waitForSelector("#starts-schedule");
    await shot("starts-when");
    await p.click("#setup-back");
    await p.click("#side-coach");
    await p.waitForSelector(".chat-title");
    await shot("coach");
    await p.click("#side-account");
    await p.waitForTimeout(300);
    await shot("account");
    // The sidebar's own screens, beside the iPad's signed-in ones: Calendar, Plan & usage, Connect apps; then Your brief,
    // with a brief like the iPad's sample (Needs you was shot above, with none served).
    await p.click("#side-calendar");
    await p.waitForSelector("main.calendar");
    await shot("calendar");
    await p.click("#side-usage");
    await p.waitForTimeout(600);
    await shot("usage");
    await p.click("#side-connectApps");
    await p.waitForTimeout(600);
    await shot("connect-apps");
    fake.state.brief = sampleBrief();
    await p.click("#side-needsYou");
    await p.waitForSelector("main.brief");
    await shot("brief");
    fake.state.brief = undefined;
    await ctx.close();
  });
}

// The web as a person reads it on a laptop's browser, 1440 × 900 at 1×, beside the iPad's frame above: the type at the size
// it's drawn, not a tablet's frame doubled. Light only, the two screens shown to the owner first.
test("the Overview and Connect apps at a laptop's size, as a person reads them", { skip: !out }, async () => {
  mkdirSync(out, { recursive: true });
  const { ctx, p } = await signedIn("light", { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, laptop: true });
  if (await p.locator("#consent-not-now").count()) await p.click("#consent-not-now");
  await p.screenshot({ path: join(out, "web-laptop-overview-light.png") });
  await p.click("#side-connectApps");
  await p.waitForTimeout(600);
  await p.screenshot({ path: join(out, "web-laptop-connect-apps-light.png") });
  await ctx.close();
});
