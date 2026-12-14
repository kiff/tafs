import { describe, expect, it } from "vitest";
import { csvCell, creditsCSV, creditsView, type KIFFCreditDays, type KIFFCredits, type KIFFRun, NOTE, opens, periodWords, runCredits, runWords, tafCreditsView, UNREADABLE } from "../src/cloud/credits.js";
import { handle, type HTTPEvent, type Taf } from "../src/cloud/handler.js";
import { paySource } from "../src/cloud/payoutcome.js";
import { handoffSource, retrySource } from "../src/cloud/runsource.js";
import { fakeAgents, memoryAccounts, memoryArchived, memoryClaims, memoryKeys, memoryNames, memoryRemovals, memorySlots, memoryTafs } from "./fakes.js";

const ME = { tenant_id: "t_acme", subject: "u_ana", api_key: false, capabilities: ["read", "cards.manage"] };
const REFUNDS = "taf-3f9a1c0b7d2e4a6f8b91";
const CHARGEBACKS = "taf-0b7c2e9d4a1f6e3b8c50";
const HIDDEN = "taf-ffff0000000000000000";
const NOW = new Date("2026-11-07T12:00:00Z");
const NOV = { start: "2026-11-01T00:00:00Z", end: "2026-12-01T00:00:00Z" };

const kiffCredits = (over: Partial<KIFFCredits> = {}): KIFFCredits => ({
  period: NOV, current: true, credits: 1240, runs: 61,
  by_agent: [
    { agent: "agt-chargebacks", runtime_agent: CHARGEBACKS, credits: 374, runs: 18 },
    { agent: "agt-refunds", runtime_agent: REFUNDS, credits: 820, runs: 41 },
  ],
  setup: { credits: 46, runs: 2 },
  free: { setup: 7, trial: 3, failed: 2 },
  ...over,
});

const tafs = [
  { id: REFUNDS, name: "Refunds", kiffAgent: "agt-refunds", opens: true },
  { id: CHARGEBACKS, name: "Chargebacks", kiffAgent: "agt-chargebacks", opens: true },
  { id: HIDDEN, name: "Payroll", kiffAgent: "agt-hidden", opens: false },
];

describe("the period's credits, in words", () => {
  it("says what the period used and when it ends, or the last one's dates", () => {
    expect(periodWords({ period: NOV, current: true, credits: 1240 })).toBe("This period: 1,240 credits used · ends on 30 Nov");
    expect(periodWords({ period: NOV, current: true, credits: 0 })).toBe("This period: no credits used yet · ends on 30 Nov");
    expect(periodWords({ period: { start: "2026-10-01T00:00:00Z", end: "2026-11-01T00:00:00Z" }, current: false, credits: 1 }))
      .toBe("Last period: 1 credit used · 1 Oct to 31 Oct");
    expect(periodWords({ period: { start: "2026-10-01T00:00:00Z", end: "2026-11-01T00:00:00Z" }, current: false, credits: 0 }))
      .toBe("Last period: no credits used · 1 Oct to 31 Oct");
  });

  it("names its days as KIFF bounds the period (UTC), whatever the account's zone", async () => {
    // In Paris, the instant before 1 Dec 00:00 UTC is already 1 Dec: the day before the end's date is 30 Nov.
    const r = await get(world(kiff({ credits: kiffCredits({ credits: 0, by_agent: [] }), me: { ...ME, time_zone: "Europe/Paris" } })), "/v1/usage/credits");
    expect(r.body.words).toBe("This period: no credits used yet · ends on 30 Nov");
    const west = await get(world(kiff({ credits: kiffCredits({ current: false, credits: 0, by_agent: [], period: { start: "2026-10-01T00:00:00Z", end: "2026-11-01T00:00:00Z" } }),
      me: { ...ME, time_zone: "America/New_York" } })), "/v1/usage/credits", "period=previous");
    expect(west.body.words).toBe("Last period: no credits used · 1 Oct to 31 Oct");
    // A period bounded mid-day (Stripe's, or a store's at the time it was bought) still runs on its end's
    // date, the day the store's sheet says it renews.
    expect(periodWords({ period: { start: "2026-10-20T09:12:00Z", end: "2026-11-20T09:12:00Z" }, current: true, credits: 3 }))
      .toBe("This period: 3 credits used · ends on 20 Nov");
    expect(periodWords({ period: { start: "2026-10-27T19:50:00Z", end: "2026-11-27T19:50:00Z" }, current: true, credits: 0 }))
      .toBe("This period: no credits used yet · ends on 27 Nov");
    expect(periodWords({ period: { start: "2026-10-27T19:50:00Z", end: "2026-11-27T19:50:00Z" }, current: false, credits: 1 }))
      .toBe("Last period: 1 credit used · 27 Oct to 27 Nov");
  });

  it("names each taf that used credits, most first, Coach past what's included, and what wasn't counted", () => {
    expect(creditsView(kiffCredits(), tafs)).toEqual({
      period: { ...NOV, current: true },
      credits: 1240, runs: 61,
      words: "This period: 1,240 credits used · ends on 30 Nov",
      tafs: [
        { taf: REFUNDS, credits: 820, runs: 41, words: "Refunds · 820 credits · 41 runs" },
        { taf: CHARGEBACKS, credits: 374, runs: 18, words: "Chargebacks · 374 credits · 18 runs" },
      ],
      coach: { credits: 46, runs: 2, words: "Coach, past what's included · 46 credits · 2 runs" },
      not_counted: {
        runs: 12, words: "Not counted: 12 runs",
        lines: [
          { why: "coach", runs: 7, words: "Coach, included · 7 runs" },
          { why: "trial", runs: 3, words: "Trials of a new version · 3 runs" },
          { why: "failed", runs: 2, words: "Failed on our side · 2 runs" },
        ],
      },
      note: NOTE,
    });
  });

  // A taf's runs counted on two
  // lines (by its runtime agent and by its KIFF agent alone) are one row, all its runs.
  it("gives a taf one row with all its runs, however KIFF splits them", () => {
    const k = kiffCredits({ by_agent: [
      { agent: "agt-refunds", runtime_agent: REFUNDS, credits: 30, runs: 2 },
      { agent: "agt-refunds", runtime_agent: "", credits: 12, runs: 1 },
    ] });
    expect(creditsView(k, tafs).tafs).toEqual([{ taf: REFUNDS, credits: 42, runs: 3, words: "Refunds · 42 credits · 3 runs" }]);
  });

  it("puts a taf the person doesn't see, and one removed since, on one row that doesn't open", () => {
    const k = kiffCredits({ by_agent: [
      { agent: "agt-refunds", runtime_agent: REFUNDS, credits: 10, runs: 1 },
      { agent: "agt-hidden", runtime_agent: HIDDEN, credits: 30, runs: 2 },
      { agent: "agt-gone", runtime_agent: "taf-0000aaaa0000aaaa0000", credits: 5, runs: 1 },
    ] });
    expect(creditsView(k, tafs).tafs).toEqual([
      { taf: REFUNDS, credits: 10, runs: 1, words: "Refunds · 10 credits · 1 run" },
      { taf: null, credits: 35, runs: 3, words: "Other tafs · 35 credits · 3 runs" },
    ]);
    // Only removed ones: said so.
    const gone = kiffCredits({ by_agent: [{ agent: "agt-gone", runtime_agent: "taf-0000aaaa0000aaaa0000", credits: 5, runs: 1 }] });
    expect(creditsView(gone, tafs).tafs).toEqual([{ taf: null, credits: 5, runs: 1, words: "Removed tafs · 5 credits · 1 run" }]);
    // A taf named by its KIFF agent alone is still found.
    const byAgent = kiffCredits({ by_agent: [{ agent: "agt-refunds", runtime_agent: "", credits: 2, runs: 1 }] });
    expect(creditsView(byAgent, tafs).tafs[0]).toMatchObject({ taf: REFUNDS });
  });

  it("says nothing went uncounted, and no Coach row, when that's so", () => {
    const v = creditsView(kiffCredits({ setup: { credits: 0, runs: 0 }, free: { setup: 0, trial: 0, failed: 0 } }), tafs);
    expect(v.coach).toBeNull();
    expect(v.not_counted).toEqual({ runs: 0, words: "Not counted: none", lines: [] });
  });
});

const run = (over: Partial<KIFFRun> = {}): KIFFRun => ({
  run: "4f0c2a9e", trigger: "schedule", ended: "2026-11-07T08:00:41Z", counted: true, credits: 6, refused: 0, declined: 0, ...over,
});

describe("a run, in words", () => {
  it("says where it came from and what it used, as the request view says it", () => {
    expect(runWords(run())).toBe("Its schedule · 6 credits");
    expect(runWords(run({ trigger: "owner", requester_kind: "member", credits: 1 }))).toBe("From its chat · 1 credit");
    expect(runWords(run({ trigger: "event", requester_kind: "door", source: "email" }))).toBe("By email · 6 credits");
    expect(runWords(run({ trigger: "owner" }))).toBe("Run now · 6 credits");
    // Usage has no taf names for a hand-off, Coach's task, a delivery tried again or a purchase's outcome: none says Run now.
    expect(runWords(run({ trigger: "api", source: handoffSource("taf-0123456789abcdef0123", "k") }))).toBe("Handed by another taf · 6 credits");
    expect(runWords(run({ trigger: "api", requester_kind: "agent" }))).toBe("Handed by Coach · 6 credits");
    expect(runWords(run({ trigger: "api", source: retrySource("run_1", "drive:Invoices") }))).toBe("Retried by tafs · 6 credits");
    expect(runWords(run({ trigger: "api", source: paySource("prop_1") }))).toBe("After a purchase · 6 credits");
  });

  it("says what was blocked beside what it used, which it doesn't change", () => {
    expect(runWords(run({ refused: 1 }))).toBe("Its schedule · 6 credits · 1 action refused by KIFF");
    expect(runWords(run({ refused: 2 }))).toBe("Its schedule · 6 credits · 2 actions refused by KIFF");
    expect(runWords(run({ declined: 1 }))).toBe("Its schedule · 6 credits · 1 action declined on approval");
    expect(runWords(run({ refused: 1, declined: 2 }))).toBe("Its schedule · 6 credits · 1 action refused by KIFF, 2 declined on approval");
  });

  it("says why one wasn't counted", () => {
    expect(runWords(run({ trigger: "trial", counted: false, free: "trial", credits: 0 }))).toBe("A trial of a new version · not counted");
    expect(runWords(run({ counted: false, free: "failed", credits: 0 }))).toBe("Its schedule · failed on our side, not counted");
  });

  it("opens its request while kiff/agents keeps it, never a trial's", () => {
    expect(opens(run(), NOW)).toBe(true);
    expect(opens(run({ kept_until: "2026-11-14T08:00:41Z" }), NOW)).toBe(true);
    expect(opens(run({ kept_until: "2026-11-07T11:59:59Z" }), NOW)).toBe(false);
    expect(opens(run({ trigger: "trial", free: "trial", counted: false }), NOW)).toBe(false);
  });

  it("lists one taf's runs with its line from the period", () => {
    const v = tafCreditsView(kiffCredits(), { items: [run({ refused: 1 }), run({ run: "0a9e77d1", trigger: "trial", counted: false, free: "trial", credits: 0 })], next: "abc" },
      tafs[0]!, NOW);
    expect(v).toEqual({
      period: { ...NOV, current: true }, taf: REFUNDS, credits: 820, runs: 41, words: "Refunds · 820 credits · 41 runs this period",
      items: [
        { run: "4f0c2a9e", at: "2026-11-07T08:00:41Z", credits: 6, counted: true, why: null, words: "Its schedule · 6 credits · 1 action refused by KIFF", opens: true },
        { run: "0a9e77d1", at: "2026-11-07T08:00:41Z", credits: 0, counted: false, why: "trial", words: "A trial of a new version · not counted", opens: false },
      ],
      next: "abc",
    });
    expect(tafCreditsView(kiffCredits({ current: false, by_agent: [] }), { items: [] }, tafs[0]!, NOW))
      .toMatchObject({ credits: 0, runs: 0, words: "Refunds · 0 credits · 0 runs last period", items: [] });
  });
});

describe("a run's credits, as a person asks about them", () => {
  it("never counts a run a trial started, even when KIFF's record counts it", () => {
    const r = run({ trigger: "trial", counted: true, credits: 6 });
    expect(runWords(r)).toBe("A trial of a new version · not counted");
    expect(runCredits(r)).toEqual({ credits: 0, counted: false, words: "A trial of a new version · not counted" });
    expect(opens(r, NOW)).toBe(false);
  });

  it("shows no credits on a run that wasn't counted, whatever KIFF says it would have used", () => {
    const v = tafCreditsView(kiffCredits(), { items: [run({ run: "f1", counted: false, free: "failed", credits: 5 })] }, tafs[0]!, NOW);
    expect(v.items[0]).toMatchObject({ credits: 0, counted: false, why: "failed", words: "Its schedule · failed on our side, not counted" });
    expect(runCredits(run({ counted: false, free: "failed", credits: 5 }))).toMatchObject({ credits: 0, counted: false });
  });

  it("says a run Coach made while setting up wasn't counted because it was Coach's", () => {
    const v = tafCreditsView(kiffCredits(), { items: [run({ run: "s1", counted: false, free: "setup", credits: 0 })] }, tafs[0]!, NOW);
    expect(v.items[0]).toMatchObject({ credits: 0, counted: false, why: "coach" });
  });

  it("keeps a run's request open when KIFF's keep date can't be read", () => {
    expect(opens(run({ kept_until: "soon" }), NOW)).toBe(true);
  });
});

/** KIFF as the routes read it: who the token is, what they may use, and the credits reads. */
function kiff(opts: { credits?: object; status?: number; accessStatus?: number; runs?: object; asked?: string[]; me?: object; days?: object; daysStatus?: number } = {}) {
  return (async (url: string, init?: RequestInit) => {
    const token = String((init?.headers as Record<string, string>).authorization).replace("Bearer ", "");
    if (token !== "ana") return new Response("{}", { status: 401 });
    const u = new URL(url);
    opts.asked?.push(u.pathname + u.search);
    if (u.pathname === "/v1/me") return new Response(JSON.stringify(opts.me ?? ME), { status: 200 });
    if (u.pathname === "/v1/me/access") {
      if (opts.accessStatus) return new Response("{}", { status: opts.accessStatus });
      return new Response(JSON.stringify({ agents: { "agt-refunds": { use: true }, "agt-chargebacks": { oversee: true } } }), { status: 200 });
    }
    if (u.pathname === "/v1/me/usage/credits") {
      return opts.status ? new Response("{}", { status: opts.status }) : new Response(JSON.stringify(opts.credits ?? kiffCredits()), { status: 200 });
    }
    if (u.pathname === "/v1/me/usage/credits/runs") return new Response(JSON.stringify(opts.runs ?? { items: [run()] }), { status: 200 });
    if (u.pathname === "/v1/me/usage/credits/days") {
      return opts.daysStatus ? new Response("{}", { status: opts.daysStatus }) : new Response(JSON.stringify(opts.days ?? kiffDays()), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
}

function world(fetcher: typeof fetch) {
  const agents = fakeAgents(() => NOW);
  const held = memoryTafs();
  for (const [id, name, agent] of [[REFUNDS, "Refunds", "agt-refunds"], [CHARGEBACKS, "Chargebacks", "agt-chargebacks"], [HIDDEN, "Payroll", "agt-hidden"]] as const) {
    const taf: Taf = { id, name, job: "refunds", kiffAgent: agent, nameClaim: "c", created: "2026-10-15T09:00:00Z" };
    held.held.set(`t_acme#${id}`, taf);
  }
  return {
    agents: agents.api, keys: memoryKeys(), accounts: memoryAccounts(), tafs: held,
    names: memoryNames(), slots: memorySlots(), claims: memoryClaims(), removals: memoryRemovals(), archived: memoryArchived(),
    push: { get: async () => ({ devices: [], secrets: [] }), addDevice: async () => undefined, removeDevice: async () => undefined, addSecret: async () => undefined },
    apns: { send: async () => "sent" as const },
    forward: async () => undefined,
    fetch: fetcher,
    now: () => NOW,
  };
}

function event(path: string, query = ""): HTTPEvent {
  return { rawPath: path, rawQueryString: query, requestContext: { http: { method: "GET" } }, headers: { Authorization: "Bearer ana" } } as HTTPEvent;
}

async function get(deps: ReturnType<typeof world>, path: string, query = "") {
  const r = await handle(event(path, query), deps);
  return { status: r.statusCode, body: JSON.parse(r.body) };
}

describe("GET /v1/usage/credits", () => {
  it("answers the period in words, a taf the person doesn't see on the row that doesn't open", async () => {
    const credits = kiffCredits({ by_agent: [...kiffCredits().by_agent, { agent: "agt-hidden", runtime_agent: HIDDEN, credits: 9, runs: 1 }] });
    const r = await get(world(kiff({ credits })), "/v1/usage/credits");
    expect(r.status).toBe(200);
    expect(r.body.words).toBe("This period: 1,240 credits used · ends on 30 Nov");
    expect(r.body.tafs.map((t: { taf: string | null }) => t.taf)).toEqual([REFUNDS, CHARGEBACKS, null]);
    expect(r.body.tafs[2].words).toBe("Other tafs · 9 credits · 1 run");
    expect(JSON.stringify(r.body)).not.toContain("Payroll");
  });

  it("offers the export, in words, only to whoever manages billing, who the export route answers", async () => {
    const r = await get(world(kiff({ me: BILLING })), "/v1/usage/credits");
    expect(r.status).toBe(200);
    expect(r.body.export).toEqual({ label: "Export", periods: [{ period: "current", label: "This period" }, { period: "previous", label: "Last period" }] });
    // Each period it offers is one the route answers.
    for (const p of r.body.export.periods as Array<{ period: string }>) {
      expect((await handle(event("/v1/usage/credits.csv", `period=${p.period}`), world(kiff({ me: BILLING })))).statusCode).toBe(200);
    }
    // Anyone else: no export, and the route refuses them.
    const other = await get(world(kiff()), "/v1/usage/credits");
    expect(other.status).toBe(200);
    expect(other.body).not.toHaveProperty("export");
    expect((await handle(event("/v1/usage/credits.csv"), world(kiff()))).statusCode).toBe(403);
  });

  it("asks KIFF for the period before with ?period=previous", async () => {
    const asked: string[] = [];
    await get(world(kiff({ asked })), "/v1/usage/credits", "period=previous");
    expect(asked).toContain("/v1/me/usage/credits?period=previous");
  });

  it("answers 503 with words when KIFF can't be read", async () => {
    for (const status of [500, 503, 404]) {
      const r = await get(world(kiff({ status })), "/v1/usage/credits");
      expect(r.status).toBe(503);
      expect(r.body.words).toBe(UNREADABLE);
    }
  });

  it("answers the same 503 when what the person may use can't be read, on both reads", async () => {
    for (const path of ["/v1/usage/credits", `/v1/usage/credits/tafs/${REFUNDS}`]) {
      const r = await get(world(kiff({ accessStatus: 502 })), path);
      expect(r.status).toBe(503);
      expect(r.body.words).toBe(UNREADABLE);
    }
  });
});

describe("GET /v1/usage/credits/tafs/{id}", () => {
  it("has no page for Setup's own taf, whose runs are Coach's line, and still answers an ordinary taf on the same agent", async () => {
    const SETUP = "taf-5e7a000000000000aaaa";
    const deps = world(kiff());
    // Setup's taf on an agent the person may see, so only the Setup check refuses it.
    deps.tafs.held.set(`t_acme#${SETUP}`, { id: SETUP, name: "Setup", job: "setup", kiffAgent: "agt-refunds", nameClaim: "c", created: "2026-10-15T09:00:00Z" });
    const r = await get(deps, `/v1/usage/credits/tafs/${SETUP}`);
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.body)).not.toContain("Setup ·");
    // The screen doesn't name it either: its runs are on Coach's line.
    expect(JSON.stringify((await get(deps, "/v1/usage/credits")).body)).not.toContain(SETUP);
    expect((await get(deps, `/v1/usage/credits/tafs/${REFUNDS}`)).status).toBe(200);
  });

  it("answers one taf's runs, asking KIFF for that taf's, with the page after", async () => {
    const asked: string[] = [];
    const r = await get(world(kiff({ asked, runs: { items: [run()], next: "c2" } })), `/v1/usage/credits/tafs/${REFUNDS}`, "after=c1&period=previous");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ taf: REFUNDS, credits: 820, words: "Refunds · 820 credits · 41 runs this period", next: "c2" });
    expect(r.body.items[0]).toMatchObject({ run: "4f0c2a9e", words: "Its schedule · 6 credits", opens: true });
    expect(asked).toContain(`/v1/me/usage/credits/runs?runtime_agent=${REFUNDS}&period=previous&cursor=c1`);
  });

  it("is a 404 for a taf the person doesn't see, or one that isn't one", async () => {
    expect((await get(world(kiff()), `/v1/usage/credits/tafs/${HIDDEN}`)).status).toBe(404);
    expect((await get(world(kiff()), "/v1/usage/credits/tafs/not-a-taf")).status).toBe(404);
  });
});

const BILLING = { ...ME, capabilities: ["read", "cards.manage", "members.manage", "billing.manage"] };

const kiffDays = (over: Partial<KIFFCreditDays> = {}): KIFFCreditDays => ({
  period: { start: "2026-10-31T23:00:00Z", end: "2026-11-30T23:00:00Z" }, current: true, time_zone: "Europe/Paris",
  days: [
    { day: "2026-11-03", agent: "agt-refunds", runtime_agent: REFUNDS, name: "Refunds", setup: false, credits: 40, runs: 3 },
    { day: "2026-11-03", agent: "agt-coach", runtime_agent: "taf-coach", setup: true, credits: 5, runs: 1 },
    { day: "2026-11-04", agent: "agt-gone", runtime_agent: "taf-gone", name: "Old", setup: false, credits: 7, runs: 2 },
    { day: "2026-11-04", agent: "agt-chargebacks", runtime_agent: CHARGEBACKS, setup: false, credits: 12, runs: 1 },
  ],
  ...over,
});

describe("a cell of the credits export", () => {
  it("is never read as a formula, and is quoted when it holds a comma, a quote or a line break", () => {
    for (const lead of ["=", "+", "-", "@", "\t", "\r"]) expect(csvCell(`${lead}SUM(A1)`).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("Refunds, EU")).toBe(`"Refunds, EU"`);
    expect(csvCell("two\nlines")).toBe(`"two\nlines"`);
    expect(csvCell("Refunds")).toBe("Refunds");
    // A number is a number, a negative one included: only a name is guarded.
    expect(csvCell(40)).toBe("40");
    expect(csvCell("2026-11-03")).toBe("2026-11-03");
  });
});

describe("GET /v1/usage/credits.csv", () => {
  const csv = async (deps: ReturnType<typeof world>, query = "") => {
    const r = await handle(event("/v1/usage/credits.csv", query), deps);
    return { status: r.statusCode, headers: r.headers ?? {}, body: r.body };
  };

  it("is a row per day and taf for whoever manages billing, each taf by its own name, Coach and removed tafs apart", async () => {
    const asked: string[] = [];
    const r = await csv(world(kiff({ me: BILLING, asked })));
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("text/csv; charset=utf-8");
    // Named by the period's first day in the account's zone, not UTC's.
    expect(r.headers["content-disposition"]).toBe('attachment; filename="tafs-credits-2026-11-01.csv"');
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.body).toBe([
      "date,taf,taf_id,credits,runs",
      `2026-11-03,Refunds,${REFUNDS},40,3`,
      "2026-11-03,Coach,,5,1",
      "2026-11-04,Removed tafs,,7,2",
      `2026-11-04,Chargebacks,${CHARGEBACKS},12,1`,
    ].join("\r\n") + "\r\n");
    expect(asked).toContain("/v1/me/usage/credits/days");
    // Nothing about who started a run.
    expect(r.body).not.toMatch(/u_ana|@|subject/);
  });

  it("puts every credit KIFF counted in exactly one row, a taf the person doesn't see and Coach's included", async () => {
    const base = kiffDays();
    const days = kiffDays({ days: [...base.days,
      { day: "2026-11-04", agent: "agt-hidden", runtime_agent: HIDDEN, name: "Payroll", setup: false, credits: 9, runs: 1 },
      { day: "2026-11-04", agent: "agt-refunds", runtime_agent: REFUNDS, name: "Refunds", setup: false, credits: 6, runs: 2 },
      { day: "2026-11-04", agent: "agt-gone-2", runtime_agent: "taf-gone-2", name: "Older", setup: false, credits: 4, runs: 1 },
    ] });
    const r = await csv(world(kiff({ me: BILLING, days })));
    expect(r.status).toBe(200);
    const rows = r.body.trim().split("\r\n").slice(1).map((l) => l.split(","));
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    // The file's credits and runs are KIFF's, all of them: none dropped, none counted twice.
    expect(sum(rows.map((c) => Number(c[3])))).toBe(sum(days.days.map((d) => d.credits)));
    expect(sum(rows.map((c) => Number(c[4])))).toBe(sum(days.days.map((d) => d.runs)));
    // The hidden taf is on its day's "Other tafs" row, never named.
    expect(r.body).not.toContain("Payroll");
  });

  it("guards a taf's name a spreadsheet would read as a formula", async () => {
    const deps = world(kiff({ me: BILLING }));
    const t = deps.tafs.held.get(`t_acme#${REFUNDS}`)!;
    deps.tafs.held.set(`t_acme#${REFUNDS}`, { ...t, name: "=cmd|' /C calc'!A0" });
    const r = await csv(deps);
    expect(r.body.split("\r\n")[1]).toBe(`2026-11-03,'=cmd|' /C calc'!A0,${REFUNDS},40,3`);
  });

  it("reads the period before, and refuses any other period", async () => {
    const asked: string[] = [];
    expect((await csv(world(kiff({ me: BILLING, asked })), "period=previous")).status).toBe(200);
    expect(asked).toContain("/v1/me/usage/credits/days?period=previous");
    expect((await csv(world(kiff({ me: BILLING })), "period=current")).status).toBe(200);
    for (const p of ["2026-09-01T00:00:00Z", "older", "previous&period=x"]) {
      const usage = () => asked.filter((a) => a.startsWith("/v1/me/usage")).length;
      const before = usage();
      const r = await csv(world(kiff({ me: BILLING, asked })), `period=${p}`);
      expect(r.status, p).toBe(p.startsWith("previous&") ? 200 : 400);
      if (r.status === 400) expect(usage(), p).toBe(before);
    }
  });

  it("is refused to anyone who doesn't manage billing, before KIFF is asked", async () => {
    const asked: string[] = [];
    const r = await csv(world(kiff({ asked })));
    expect(r.status).toBe(403);
    expect(asked.filter((a) => a.startsWith("/v1/me/usage"))).toEqual([]);
  });

  it("is unreadable, never a shorter file, when KIFF can't say", async () => {
    expect((await csv(world(kiff({ me: BILLING, daysStatus: 500 })))).status).toBe(503);
    expect((await csv(world(kiff({ me: BILLING, days: { period: NOV } })))).status).toBe(503);
    expect((await csv(world(kiff({ me: BILLING, days: kiffDays({ days: [{ day: "3 Nov" } as never] }) })))).status).toBe(503);
  });

  it("names only the tafs the person may see, as the screen does, and adds up a taf's lines on a day", async () => {
    const asked: string[] = [];
    const days = kiffDays({ days: [
      { day: "2026-11-05", agent: "agt-refunds", runtime_agent: REFUNDS, setup: false, credits: 10, runs: 1 },
      // The same taf counted under its KIFF agent alone: one row with the line above.
      { day: "2026-11-05", agent: "agt-refunds", runtime_agent: "", setup: false, credits: 6, runs: 2 },
      // Payroll is held here, but /v1/me/access gives neither use nor oversee: never named, never its id.
      { day: "2026-11-05", agent: "agt-hidden", runtime_agent: HIDDEN, name: "Payroll", setup: false, credits: 9, runs: 1 },
      { day: "2026-11-05", agent: "agt-gone", runtime_agent: "taf-gone", setup: false, credits: 1, runs: 1 },
      { day: "2026-11-06", agent: "agt-gone", runtime_agent: "taf-gone", setup: false, credits: 2, runs: 1 },
    ] });
    const r = await csv(world(kiff({ me: BILLING, asked, days })));
    expect(r.status).toBe(200);
    expect(r.body).toBe([
      "date,taf,taf_id,credits,runs",
      `2026-11-05,Refunds,${REFUNDS},16,3`,
      "2026-11-05,Other tafs,,10,2",
      "2026-11-06,Removed tafs,,2,1",
    ].join("\r\n") + "\r\n");
    expect(r.body).not.toContain("Payroll");
    expect(r.body).not.toContain(HIDDEN);
    expect(asked).toContain("/v1/me/access");
  });

  it("is unreadable when what the person may see can't be read", async () => {
    expect((await csv(world(kiff({ me: BILLING, accessStatus: 502 })))).status).toBe(503);
  });

  it("builds the same file from KIFF's days without the route", () => {
    expect(creditsCSV(kiffDays({ days: [] }), [])).toBe("date,taf,taf_id,credits,runs\r\n");
  });
});
