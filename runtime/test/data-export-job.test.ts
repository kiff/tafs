import { describe, expect, it, vi } from "vitest";
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { dataExportStatus, type DataExportDeps, isDataExportJob, KIFF_ANSWER_MAX, KIFF_READ_MS, packKiff, planqueParts, planqueSignatures, readKiffParts, runDataExport, startDataExport, unpackKiff } from "../src/cloud/data-export-job.js";
import { DATA_EXPORT_STALE_MS, jobIdKey, jobKey, jobKiffKey, type KiffParts } from "../src/cloud/data-export.js";
import { readableExport, type ExportData } from "../src/cloud/handler.js";
import type { KIFFIdentity } from "../src/cloud/kiff.js";
import { memoryCoach } from "./fakes.js";
import AGENTS_EXPORT_CREATE from "./fixtures/agents-export-create.json" with { type: "json" };
import PLANQUE from "./fixtures/planque-export.json" with { type: "json" };

const TAP = "2026-12-07T22:00:00.000Z";
const ana: KIFFIdentity = { tenantID: "t_acme", subject: "u_ana", apiKey: false, agentID: "", capabilities: ["cards.use"] };

function setup(at = TAP) {
  let now = new Date(at);
  const store = memoryCoach(() => now);
  const invoked: unknown[] = [];
  const puts: Array<{ url: string; body: Uint8Array; headers: unknown }> = [];
  // kiff/agents' own answer (server/exports.go, store/s3 PresignPut): the size and checksum it signs are the job's own.
  const createExport = vi.fn(async (_t: string, _s: string, f: { size: number; sha256: string; asked: string }) => {
    const real = structuredClone(AGENTS_EXPORT_CREATE);
    real.export.size = f.size;
    real.upload.headers["Content-Length"] = String(f.size);
    real.upload.headers["X-Amz-Checksum-Sha256"] = Buffer.from(f.sha256, "hex").toString("base64");
    return real;
  });
  const exportDownload = vi.fn(async (_t: string, _s: string, _id: string) => ({ url: "https://s3.example/get", url_expires: "2026-12-07T22:11:00Z" }));
  const seenAccess: unknown[] = [];
  const exportData = vi.fn(async (me: KIFFIdentity, accessOf: () => Promise<Map<string, unknown>>): Promise<ExportData> => {
    seenAccess.push([...await accessOf()]);
    const v = (version: number, at: string, updated_at: string, title: string) =>
      ({ id: `it_${title.split(" ")[0]}`, kind: "result", key: title, taf: "taf-a", version, fields: { title }, at, updated_at });
    return { exported_at: "later", account: me.tenantID, person: me.subject, tafs: [{ id: "taf-a", name: "Refunds",
      notes: [{ name: "style", text: "note before the tap", updated: "2026-12-07T21:30:00Z" }, { name: "tone", text: "note after the tap", updated: "2026-12-07T22:01:00Z" }],
      items: [
        { ...v(2, "2026-12-07T20:00:00Z", "2026-12-07T22:02:00Z", "kept version after the tap"), earlier: [v(1, "2026-12-07T20:00:00Z", "2026-12-07T20:00:00Z", "kept version at the tap")] },
        { ...v(1, "2026-12-07T22:03:00Z", "2026-12-07T22:03:00Z", "new item after the tap"), earlier: [] },
      ] as never,
      door_cases: [
        { id: "c1", door: "d1", app: "email", from: "x@example.com", at: "2026-12-07T21:00:00Z",
          messages: [{ dir: "in", from: "x@example.com", to: "taf", text: "case before the tap", attachments: 0, at: "2026-12-07T21:00:00Z" },
            { dir: "out", from: "taf", to: "x@example.com", text: "case reply after the tap", attachments: 0, at: "2026-12-07T22:05:00Z" }],
          proposal: { kind: "reply", reason: "proposal after the tap", at: "2026-12-07T22:05:30Z" },
          closed: { at: "2026-12-07T22:06:00Z", how: "close" } },
        { id: "c2", door: "d1", app: "email", from: "y@example.com", at: "2026-12-07T22:07:00Z", messages: [] },
      ],
      chats: [{
      session: "s1", kind: "chat", started: "2026-12-07T21:00:00Z", updated: "2026-12-07T22:05:00Z", archived: false,
      messages: [
        { id: "m1", at: "2026-12-07T21:00:00Z", from: "owner", text: "before the tap" },
        { id: "m2", at: "2026-12-07T22:04:00Z", from: "owner", text: "after the tap" },
      ] }] }] };
  });
  const logs: Array<Record<string, unknown>> = [];
  const deps: DataExportDeps = {
    store, agents: { createExport, exportDownload }, invoke: async (p) => { invoked.push(p); }, exportData, readable: readableExport,
    fetch: (async (url: string, init: RequestInit) => { puts.push({ url, body: init.body as Uint8Array, headers: init.headers }); return new Response(null, { status: 200 }); }) as unknown as typeof fetch,
    now: () => now, log: (l) => logs.push(l),
  };
  return { deps, store, invoked, puts, createExport, exportDownload, exportData, seenAccess, logs, later: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

/** The files in a zip, by name. */
function files(buf: Uint8Array): Map<string, string> {
  const b = Buffer.from(buf);
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const out = new Map<string, string>();
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    const method = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), n = b.readUInt16LE(at + 28), local = b.readUInt32LE(at + 42);
    const name = b.subarray(at + 46, at + 46 + n).toString();
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const body = b.subarray(start, start + size);
    out.set(name, (method === 8 ? inflateRawSync(body) : body).toString());
    at += 46 + n;
  }
  return out;
}

describe("Download my data: the job", () => {
  it("writes README.txt in the language of the tap, which the job records", async () => {
    const t = setup();
    expect(await startDataExport(ana, new Map(), t.deps, "fr")).toEqual({ status: "preparing", at: TAP });
    const payload = t.invoked[0] as never;
    expect(await runDataExport(payload, t.deps)).toEqual({ done: true });
    const readme = files(t.puts[0]!.body).get("README.txt")!;
    expect(readme.split("\n")[0]).toBe("Vos données tafs");
    expect(readme).toContain(`Date de l'export : ${TAP}.`);
  });

  it("runs from the tap's record: the access kept then, nothing after the tap, to the person's own export", async () => {
    const t = setup();
    const access = new Map([["agent_1", { use: true, oversee: false, manage: true }]]);
    expect(await startDataExport(ana, access, t.deps)).toEqual({ status: "preparing", at: TAP });
    expect(t.invoked).toHaveLength(1);
    const payload = t.invoked[0] as { data_export_job: { tenant: string; id: string } };
    // The payload names the account and the job, nothing else: no token, no person, no access.
    expect(Object.keys(payload.data_export_job).sort()).toEqual(["id", "tenant"]);
    expect(isDataExportJob(payload)).toBe(true);

    t.later(30_000);
    expect(await runDataExport(payload as never, t.deps)).toEqual({ done: true });
    expect(t.seenAccess).toEqual([[["agent_1", { use: true, oversee: false, manage: true }]]]);
    // by=member:<subject> is the record's, never a request's.
    expect(t.createExport).toHaveBeenCalledWith("t_acme", "u_ana", expect.objectContaining({ size: t.puts[0]!.body.length }));
    const sha = createHash("sha256").update(t.puts[0]!.body).digest("hex");
    expect(t.createExport.mock.calls[0]![2].sha256).toBe(sha);
    // kiff/agents counts the download's 24 hours from the tap, as the record does (its Declared.asked).
    expect(t.createExport.mock.calls[0]![2].asked).toBe(TAP);
    // The PUT goes to agents' presigned URL with every header it signed, unchanged: S3 refuses one missing or changed.
    expect(t.puts[0]!.url).toBe(AGENTS_EXPORT_CREATE.upload.url);
    expect(t.puts[0]!.headers).toEqual({ "Content-Length": String(t.puts[0]!.body.length), "Content-Type": "application/zip",
      "X-Amz-Checksum-Sha256": createHash("sha256").update(t.puts[0]!.body).digest("base64") });
    const zipped = files(t.puts[0]!.body);
    expect(zipped.get("tafs/chats/Refunds.txt")).toContain("before the tap");
    expect(zipped.get("tafs/chats/Refunds.txt")).not.toContain("after the tap");
    expect(zipped.get("README.txt")).toContain(`Exported ${TAP}.`);
    // Notes, items and cases as they were at the tap too: an item at its version then, nothing first written after it, and
    // a case's messages and closing after the tap left out.
    expect(zipped.get("tafs/notes.json")).toContain("note before the tap");
    expect(zipped.get("tafs/notes.json")).not.toContain("note after the tap");
    const items = JSON.parse(zipped.get("tafs/items.json")!)["taf-a"].items as Array<{ fields: { title: string }; earlier: unknown[] }>;
    expect(items.map((i) => i.fields.title)).toEqual(["kept version at the tap"]);
    expect(items[0]!.earlier).toEqual([]);
    const cases = JSON.parse(zipped.get("tafs/doors/Refunds.json")!).cases as Array<{ id: string; messages: Array<{ text: string }>; closed?: unknown }>;
    expect(cases.map((c) => c.id)).toEqual(["c1"]);
    expect(cases[0]!.messages.map((m) => m.text)).toEqual(["case before the tap"]);
    expect(cases[0]).not.toHaveProperty("closed");
    expect(cases[0]).not.toHaveProperty("proposal");

    expect(await dataExportStatus(ana, t.deps)).toEqual({ status: "ready", at: TAP, size: t.puts[0]!.body.length, url: "https://s3.example/get", expires: "2026-12-07T22:11:00Z" });
    expect(t.exportDownload).toHaveBeenCalledWith("t_acme", "u_ana", AGENTS_EXPORT_CREATE.export.id);
  });

  it("answers failed, never ready, for a download link that isn't https or carries a user or password", async () => {
    for (const url of ["http://files.example/x.zip", "https://user:pw@files.example/x.zip", "https://user@files.example/x.zip", "https://:pw@files.example/x.zip", "ftp://files.example/x.zip", "not a link", ""]) {
      const t = setup();
      t.exportDownload.mockResolvedValue({ url, url_expires: "2026-12-07T22:11:00Z" });
      await startDataExport(ana, new Map(), t.deps);
      await runDataExport(t.invoked[0] as never, t.deps);
      expect(await dataExportStatus(ana, t.deps)).toEqual({ status: "failed", at: TAP });
      expect(t.logs).toContainEqual({ event: "data_export_link_refused" });
    }
  });

  it("keeps a download 24 hours from the tap, then answers none, by the clock and by the store", async () => {
    const t = setup();
    await startDataExport(ana, new Map(), t.deps);
    await runDataExport(t.invoked[0] as never, t.deps);
    t.later(24 * 3600_000 - 60_000);
    expect((await dataExportStatus(ana, t.deps)).status).toBe("ready");
    // The status says none at 24 hours even if the store still answers the record.
    const kept = await t.store.get(jobKey("t_acme", "u_ana"));
    t.later(60_000);
    expect(await t.store.get(jobKey("t_acme", "u_ana"))).toBeUndefined();
    await t.store.put(jobKey("t_acme", "u_ana"), kept, new Date(Date.parse(TAP) + 48 * 3600_000));
    expect(await dataExportStatus(ana, t.deps)).toEqual({ status: "none" });
    expect(t.exportDownload).toHaveBeenCalledTimes(1);
  });

  it("keeps the record of a tap whose job never ran 24 hours too", async () => {
    const t = setup();
    await startDataExport(ana, new Map(), t.deps);
    t.later(24 * 3600_000 - 60_000);
    expect(await t.store.get(jobKey("t_acme", "u_ana"))).toBeDefined();
    t.later(60_000);
    expect(await t.store.get(jobKey("t_acme", "u_ana"))).toBeUndefined();
    expect(await dataExportStatus(ana, t.deps)).toEqual({ status: "none" });
  });

  it("gives the download only to its own person's session", async () => {
    const t = setup();
    await startDataExport(ana, new Map(), t.deps);
    await runDataExport(t.invoked[0] as never, t.deps);
    expect(await dataExportStatus({ ...ana, subject: "u_bo" }, t.deps)).toEqual({ status: "none" });
    expect(await dataExportStatus({ ...ana, tenantID: "t_other" }, t.deps)).toEqual({ status: "none" });
    expect(t.exportDownload).not.toHaveBeenCalled();
  });

  it("runs once, and refuses a missing, replaced, finished or stale record, saying which", async () => {
    const t = setup();
    await startDataExport(ana, new Map(), t.deps);
    const first = t.invoked[0] as { data_export_job: { tenant: string; id: string } };
    expect(await runDataExport({ data_export_job: { tenant: "t_acme", id: "00000000-0000-4000-8000-000000000000" } }, t.deps)).toEqual({ refused: "no_record" });
    expect(await runDataExport({ data_export_job: { tenant: "t_other", id: first.data_export_job.id } }, t.deps)).toEqual({ refused: "no_record" });
    expect(await runDataExport(first as never, t.deps)).toEqual({ done: true });
    expect(await runDataExport(first as never, t.deps)).toEqual({ refused: "finished" });

    // A tap while a job is preparing gets that one; a new tap after it's done replaces it, and the old id is refused.
    t.later(60_000);
    await startDataExport(ana, new Map(), t.deps);
    const second = t.invoked[1] as { data_export_job: { tenant: string; id: string } };
    expect(await startDataExport(ana, new Map(), t.deps)).toMatchObject({ status: "preparing" });
    expect(t.invoked).toHaveLength(2);
    await t.store.put(jobIdKey("t_acme", first.data_export_job.id), { subject: "u_ana" }, new Date(Date.now() + 1e10));
    expect(await runDataExport(first as never, t.deps)).toEqual({ refused: "replaced" });

    // Two runs of one job: the second is refused even with the record still preparing.
    const raced = setup();
    await startDataExport(ana, new Map(), raced.deps);
    const p = raced.invoked[0] as never;
    const both = await Promise.all([runDataExport(p, raced.deps), runDataExport(p, raced.deps)]);
    expect(both).toContainEqual({ done: true });
    expect(both).toContainEqual({ refused: "ran" });

    const late = setup();
    await startDataExport(ana, new Map(), late.deps);
    late.later(11 * 60_000);
    expect(await runDataExport(late.invoked[0] as never, late.deps)).toEqual({ refused: "stale" });
    expect(late.logs).toContainEqual({ event: "data_export_refused", why: "stale" });
    expect(late.createExport).not.toHaveBeenCalled();
    void second;
  });

  it("makes one job of two taps at once, so one person never has two exports made", async () => {
    const t = setup();
    const both = await Promise.all([startDataExport(ana, new Map(), t.deps), startDataExport(ana, new Map(), t.deps)]);
    expect(both).toEqual([{ status: "preparing", at: TAP }, { status: "preparing", at: TAP }]);
    expect(t.invoked).toHaveLength(1);
    // And again after a job is done: two new taps at once, still one more job.
    await runDataExport(t.invoked[0] as never, t.deps);
    t.later(60_000);
    await Promise.all([startDataExport(ana, new Map(), t.deps), startDataExport(ana, new Map(), t.deps)]);
    expect(t.invoked).toHaveLength(2);
    await Promise.all(t.invoked.map((p) => runDataExport(p as never, t.deps)));
    expect(t.createExport).toHaveBeenCalledTimes(2);
  });

  it("takes only Lambda's own invoke: an event from the function URL with the job's body is refused", () => {
    const body = { data_export_job: { tenant: "t_acme", id: "00000000-0000-4000-8000-000000000000" } };
    expect(isDataExportJob(body)).toBe(true);
    expect(isDataExportJob({ ...body, requestContext: { http: { method: "POST" } }, body: JSON.stringify(body) })).toBe(false);
    expect(isDataExportJob({ requestContext: {}, ...body })).toBe(false);
    expect(isDataExportJob({ data_export_job: { tenant: "t#x", id: body.data_export_job.id } })).toBe(false);
    expect(isDataExportJob({ data_export_job: { tenant: "t_acme", id: "not-an-id" } })).toBe(false);
    expect(isDataExportJob({ data_export_job: { tenant: "t_acme", id: body.data_export_job.id, token: 1 }, sweep: 1 })).toBe(true);
  });

  it("marks a job failed with a fixed code, never the error's words, when the read or the store fails", async () => {
    const t = setup();
    t.exportData.mockRejectedValueOnce(new Error("secret words from a chat"));
    await startDataExport(ana, new Map(), t.deps);
    expect(await runDataExport(t.invoked[0] as never, t.deps)).toEqual({ failed: "read" });
    expect(JSON.stringify(t.logs)).not.toContain("secret words");
    expect(await dataExportStatus(ana, t.deps)).toEqual({ status: "failed", at: TAP });
    expect((await t.store.get(jobKey("t_acme", "u_ana")) as { failed?: string }).failed).toBe("read");

    // Past the cap (kiff/agents' 1 GiB, smaller here): failed as too big, and nothing is handed to kiff/agents.
    const big = setup();
    big.deps.maxBytes = 10;
    await startDataExport(ana, new Map(), big.deps);
    expect(await runDataExport(big.invoked[0] as never, big.deps)).toEqual({ failed: "too_big" });
    expect(big.createExport).not.toHaveBeenCalled();

    const s = setup();
    s.deps.fetch = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
    await startDataExport(ana, new Map(), s.deps);
    expect(await runDataExport(s.invoked[0] as never, s.deps)).toEqual({ failed: "store" });
  });
});

// Download my data's planque part: the phone signs planque's exports at the tap, the record keeps the signatures only
// until the run claims the job, and the run reads planque once with each, as planque's own answers come back.
describe("Download my data: planque's part", () => {
  // The phones' own form (Android Planque.kt `t=$at,v1=…,d=$device`, `at` from SigningTime: yyyy-MM-dd'T'HH:mm:ss.SSS'Z'),
  // signed two seconds before the tap.
  const SIG_MINE = "t=2026-12-07T21:59:58.123Z,v1=MEUCIQ" + "A".repeat(88) + "==,d=dev_1";
  const SIG_ACCOUNT = "t=2026-12-07T21:59:58.456Z,v1=MEUCIQ" + "B".repeat(88) + "==,d=dev_1";
  // Inside an approval window (planque docs/api.md: `t=<signed_at>,v2=<sig>,w=<window id>`).
  const SIG_WINDOW = "t=2026-12-07T21:59:58.789Z,v2=MEUCIQ" + "C".repeat(88) + "==,w=win_7f3a";
  function withPlanque(answers: { mine?: number; account?: number } = {}) {
    const t = setup();
    const asked: Array<{ url: string; headers: Record<string, string> }> = [];
    const kiffFetch = t.deps.fetch!;
    t.deps.planque = { base: "https://planque.example/" };
    t.deps.fetch = (async (url: string, init?: RequestInit) => {
      if (!String(url).startsWith("https://planque.example/")) return kiffFetch(url as never, init as never);
      asked.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string> });
      const path = String(url).replace("https://planque.example/v1/accounts/t_acme/export", "");
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      if (path === "/mine") return json(answers.mine ?? 200, PLANQUE.mine);
      if (path === "") return json(answers.account ?? 200, PLANQUE.account);
      if (path === "/pictures/st_1") return json(200, PLANQUE.picture);
      if (path === "/pictures/st_bad") return json(200, PLANQUE.picture_bad);
      return json(404, { error: "no such picture" });
    }) as unknown as typeof fetch;
    return { ...t, asked };
  }

  it("reads planque once with each signature, after taking them out of the record, and zips planque's own answers", async () => {
    const t = withPlanque();
    await startDataExport(ana, new Map(), t.deps, "en", { mine: SIG_MINE, account: SIG_ACCOUNT });
    expect((await t.store.get(jobKey("t_acme", "u_ana")) as { planque?: unknown }).planque).toEqual({ mine: SIG_MINE, account: SIG_ACCOUNT });
    expect(await runDataExport(t.invoked[0] as never, t.deps)).toEqual({ done: true });
    // The signatures left the record before planque was read, and never came back.
    expect(await t.store.get(jobKey("t_acme", "u_ana"))).not.toHaveProperty("planque");
    expect(t.asked.map((a) => [a.url, a.headers["Planque-Device-Signature"] ?? a.headers["Planque-Export-Token"]])).toEqual([
      ["https://planque.example/v1/accounts/t_acme/export/mine", SIG_MINE],
      ["https://planque.example/v1/accounts/t_acme/export", SIG_ACCOUNT],
      ["https://planque.example/v1/accounts/t_acme/export/pictures/st_bad", "pt_fixture_token_value"],
      ["https://planque.example/v1/accounts/t_acme/export/pictures/st_1", "pt_fixture_token_value"],
    ]);
    // The picture token goes in its header, never in an address.
    expect(t.asked.some((a) => a.url.includes("pt_fixture"))).toBe(false);
    const zipped = files(t.puts[0]!.body);
    expect(JSON.parse(zipped.get("planque/approvals.json")!)).toEqual(PLANQUE.mine);
    expect(JSON.parse(zipped.get("planque/account.json")!)).toEqual(PLANQUE.account);
    // The picture whose bytes match its SHA-256 is in; the one that doesn't isn't, and README.txt says so.
    expect(Buffer.from(zipped.get("planque/pictures/st_1.webp")!, "binary").length).toBeGreaterThan(0);
    expect(zipped.has("planque/pictures/st_bad.webp")).toBe(false);
    const readme = zipped.get("README.txt")!;
    expect(readme).toContain("planque/approvals.json");
    expect(readme).toContain("planque/account.json");
    expect(readme).toContain("Some of the pictures couldn't be read");
  });

  it("says in README.txt what planque didn't give, and never asks planque without a signature", async () => {
    const unsigned = withPlanque();
    await startDataExport(ana, new Map(), unsigned.deps);
    await runDataExport(unsigned.invoked[0] as never, unsigned.deps);
    expect(unsigned.asked).toEqual([]);
    expect(files(unsigned.puts[0]!.body).get("README.txt")).toContain("they need your device's signature");
    // planque refused (a signature past its 5 minutes, or used already): left out, said, and the download still made.
    const refused = withPlanque({ mine: 401, account: 403 });
    await startDataExport(ana, new Map(), refused.deps, "en", { mine: SIG_MINE, account: SIG_ACCOUNT });
    expect(await runDataExport(refused.invoked[0] as never, refused.deps)).toEqual({ done: true });
    const z = files(refused.puts[0]!.body);
    expect(z.has("planque/approvals.json")).toBe(false);
    expect(z.get("README.txt")).toContain("Your approvals at planque aren't in this download: planque couldn't be read for it");
    expect(z.get("README.txt")).toContain("The account's record at planque isn't in this download");
  });

  it("keeps a signature as the phones send it, and nothing that couldn't cross a header", () => {
    expect(planqueSignatures({ planque_signatures: { mine: SIG_MINE, account: SIG_ACCOUNT } })).toEqual({ mine: SIG_MINE, account: SIG_ACCOUNT });
    expect(planqueSignatures({ planque_signatures: { mine: SIG_WINDOW } })).toEqual({ mine: SIG_WINDOW });
    // A line break (a second header), a space, a non-ASCII character, too long, or not starting with t=: none kept.
    for (const bad of [`${SIG_ACCOUNT}\nX-Other: 1`, `${SIG_ACCOUNT}\r\n`, "t=2026-12-07T21:59:58Z, v1=x,d=d", "t=2026-12-07T21:59:58Z,v1=é,d=d", `t=${"A".repeat(600)}`, `v1=x,${SIG_MINE}`]) {
      expect(planqueSignatures({ planque_signatures: { mine: bad } }), JSON.stringify(bad)).toBeUndefined();
    }
    expect(planqueSignatures({ planque_signatures: { mine: SIG_MINE, extra: "x" } })).toEqual({ mine: SIG_MINE });
    expect(planqueSignatures({})).toBeUndefined();
  });

  it("doesn't spend a signature planque would refuse as too old, and says the part couldn't be read", async () => {
    const t = withPlanque();
    await startDataExport(ana, new Map(), t.deps, "en", { mine: SIG_MINE, account: SIG_ACCOUNT });
    // The run starts 5 minutes after the tap: within the job's own 10, past planque's 5 for a signature.
    t.later(5 * 60_000);
    expect(await runDataExport(t.invoked[0] as never, t.deps)).toEqual({ done: true });
    expect(t.asked).toEqual([]);
    const readme = files(t.puts[0]!.body).get("README.txt")!;
    expect(readme).toContain("Your approvals at planque aren't in this download: planque couldn't be read for it");
    expect(readme).toContain("The account's record at planque isn't in this download");
    expect(t.logs).toContainEqual(expect.objectContaining({ event: "data_export_planque", expired: ["mine", "account"] }));
  });

  it("never follows a planque redirect, so a signature or picture token never goes where the answer pointed", async () => {
    // Real fetch and real servers: planque's address answers its record, but sends approvals and pictures elsewhere.
    const elsewhere: IncomingHttpHeaders[] = [];
    const other = createServer((req, res) => { elsewhere.push(req.headers); res.end("{}"); });
    await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
    const away = `http://127.0.0.1:${(other.address() as AddressInfo).port}/took`;
    const planque = createServer((req, res) => {
      if (req.url === "/v1/accounts/t_acme/export") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(PLANQUE.account)); return; }
      res.writeHead(req.url?.includes("/pictures/") ? 307 : 302, { location: away }).end();
    });
    await new Promise<void>((done) => planque.listen(0, "127.0.0.1", done));
    try {
      const logs: Array<Record<string, unknown>> = [];
      const parts = await planqueParts(`http://127.0.0.1:${(planque.address() as AddressInfo).port}`, "t_acme", { mine: SIG_MINE, account: SIG_ACCOUNT },
        fetch, (l) => logs.push(l), new Date("2026-12-07T22:00:00.000Z"));
      expect(elsewhere).toEqual([]);
      expect(parts.mine).toBeUndefined();
      expect(parts.account).toEqual(PLANQUE.account);
      expect(parts.pictures).toEqual([]);
      expect(parts.leftOut).toEqual(["mine_unread", "pictures_unread"]);
      expect(logs).toEqual([{ event: "data_export_planque", mine: false, account: true, pictures: 0, left_out: ["mine_unread", "pictures_unread"],
        unread: { mine: "redirect", pictures: { redirect: 2 } } }]);
    } finally {
      await Promise.all([planque, other].map((s) => new Promise((done) => s.close(done))));
    }
  });

  it("logs why each planque part wasn't read, in fixed codes", async () => {
    const refused = withPlanque({ mine: 401, account: 403 });
    await startDataExport(ana, new Map(), refused.deps, "en", { mine: SIG_MINE, account: SIG_ACCOUNT });
    await runDataExport(refused.invoked[0] as never, refused.deps);
    expect(refused.logs).toContainEqual(expect.objectContaining({ event: "data_export_planque", unread: { mine: "status", account: "status" } }));
    // One picture's bytes don't match its SHA-256: logged as that, never with planque's words.
    const t = withPlanque();
    await startDataExport(ana, new Map(), t.deps, "en", { mine: SIG_MINE, account: SIG_ACCOUNT });
    await runDataExport(t.invoked[0] as never, t.deps);
    expect(t.logs).toContainEqual(expect.objectContaining({ event: "data_export_planque", unread: { pictures: { sha256: 1 } } }));
  });
});

// KIFF's part (kiff.export.mine.v1 and the account's export), as KIFF writes them: synthetic, with a marker that must never
// reach a log line.
const MINE = '{\n  "schema_version": "kiff.export.mine.v1",\n  "subject": "u_ana",\n  "answers": [{ "hold_id": "h_marker_7f3", "answer": "approve" }],\n  "devices": []\n}\n';
const ACCOUNT = '{\n  "schema_version": "kiff.export.v1",\n  "tenant": "t_acme",\n  "note": "account_marker_9c1"\n}\n';
const admin: KIFFIdentity = { ...ana, capabilities: ["cards.use", "account.export"] };

describe("Download my data: KIFF's part", () => {
  it("is read at the tap, kept beside the job, put in the zip as KIFF wrote it, and gone once the run claims the job", async () => {
    const t = setup();
    const read = vi.fn(async (): Promise<KiffParts> => ({ mine: MINE, leftOut: [] }));
    await startDataExport(ana, new Map(), t.deps, "en", undefined, read);
    expect(read).toHaveBeenCalledTimes(1);
    const { id } = (t.invoked[0] as { data_export_job: { id: string } }).data_export_job;
    expect(await t.store.get(jobKey("t_acme", "u_ana"))).toMatchObject({ kiff: true });
    expect(await t.store.get(jobKiffKey("t_acme", id))).toMatchObject({ subject: "u_ana", mine: expect.any(String), leftOut: [] });
    expect(await runDataExport(t.invoked[0] as never, t.deps)).toEqual({ done: true });
    const zip = files(t.puts[0]!.body);
    expect(zip.get("kiff/my-answers.json")).toBe(MINE);
    expect(zip.has("kiff/account.json")).toBe(false);
    expect(zip.get("README.txt")).toContain("kiff/my-answers.json   the held calls you answered and your approval devices, as KIFF keeps them");
    expect(await t.store.get(jobKiffKey("t_acme", id))).toBeUndefined();
  });

  it("puts the account's part in for someone whose session may export the account, in the language of the tap", async () => {
    const t = setup();
    await startDataExport(admin, new Map(), t.deps, "de", undefined, async () => ({ mine: MINE, account: ACCOUNT, leftOut: [] }));
    await runDataExport(t.invoked[0] as never, t.deps);
    const zip = files(t.puts[0]!.body);
    expect(zip.get("kiff/account.json")).toBe(ACCOUNT);
    expect(zip.get("README.txt")).toContain("kiff/account.json   der Eintrag des Kontos bei KIFF");
  });

  it("is removed when the run claims the job even when the run then fails, and an unclaimed job's part goes with its ttl", async () => {
    const t = setup();
    t.exportData.mockRejectedValueOnce(new Error("busy"));
    await startDataExport(ana, new Map(), t.deps, "en", undefined, async () => ({ mine: MINE, leftOut: [] }));
    const { id } = (t.invoked[0] as { data_export_job: { id: string } }).data_export_job;
    expect(await runDataExport(t.invoked[0] as never, t.deps)).toEqual({ failed: "read" });
    expect(await t.store.get(jobKiffKey("t_acme", id))).toBeUndefined();

    const idle = setup();
    await startDataExport(ana, new Map(), idle.deps, "en", undefined, async () => ({ mine: MINE, leftOut: [] }));
    const left = (idle.invoked[0] as { data_export_job: { id: string } }).data_export_job.id;
    idle.later(DATA_EXPORT_STALE_MS - 1000);
    expect(await idle.store.get(jobKiffKey("t_acme", left))).toBeDefined();
    idle.later(2000);
    expect(await idle.store.get(jobKiffKey("t_acme", left))).toBeUndefined();
  });

  it("is removed at once when the job can't be started, since no run will read it", async () => {
    const t = setup();
    t.deps.invoke = async () => { throw new Error("invoke refused"); };
    await expect(startDataExport(ana, new Map(), t.deps, "en", undefined, async () => ({ mine: MINE, leftOut: [] }))).rejects.toThrow("invoke refused");
    const job = await t.store.get(jobKey("t_acme", "u_ana")) as { id: string; status: string };
    expect(job.status).toBe("failed");
    expect(await t.store.get(jobKiffKey("t_acme", job.id))).toBeUndefined();
    expect([...t.store.held.keys()].some((k) => k.includes("#data-export-kiff#"))).toBe(false);
  });

  it("isn't read for a tap while a download is being made", async () => {
    const t = setup();
    const read = vi.fn(async (): Promise<KiffParts> => ({ mine: MINE, leftOut: [] }));
    await startDataExport(ana, new Map(), t.deps, "en", undefined, read);
    expect(await startDataExport(ana, new Map(), t.deps, "en", undefined, read)).toMatchObject({ status: "preparing" });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("logs sizes and codes only, never what KIFF's parts hold", async () => {
    const t = setup();
    await startDataExport(admin, new Map(), t.deps, "en", undefined, async () => ({ mine: MINE, account: ACCOUNT, leftOut: [] }));
    await runDataExport(t.invoked[0] as never, t.deps);
    expect(t.logs.find((l) => l.event === "data_export_kiff")).toEqual({ event: "data_export_kiff", mine: MINE.length, account: ACCOUNT.length, left_out: [] });
    expect(JSON.stringify(t.logs)).not.toMatch(/marker/);
    // A part KIFF didn't give: the log says why (its status, or what stopped the read), never what it answered,
    // and the code goes no further than the log: not in the part kept beside the job, not in the zip.
    const refused = setup();
    await startDataExport(admin, new Map(), refused.deps, "en", undefined, async () => ({ mine: MINE, leftOut: ["kiff_account_unread"], failed: { account: 403 } }));
    expect(refused.logs.find((l) => l.event === "data_export_kiff")).toEqual({ event: "data_export_kiff", mine: MINE.length, left_out: ["kiff_account_unread"], failed: { account: 403 } });
    const { id } = (refused.invoked[0] as { data_export_job: { id: string } }).data_export_job;
    expect(JSON.stringify(await refused.store.get(jobKiffKey("t_acme", id)))).not.toContain("403");
    await runDataExport(refused.invoked[0] as never, refused.deps);
    expect(files(refused.puts[0]!.body).get("README.txt")).not.toContain("403");
  });

  it("says in README.txt what's left out and why, and never puts in half a part", async () => {
    const t = setup();
    await startDataExport(admin, new Map(), t.deps, "en", undefined, async () => ({ mine: MINE, leftOut: ["kiff_account_too_big"] }));
    await runDataExport(t.invoked[0] as never, t.deps);
    const zip = files(t.puts[0]!.body);
    expect(zip.has("kiff/account.json")).toBe(false);
    expect(zip.get("README.txt")).toContain("The account's record at KIFF isn't in this download: it's too large to include.");
    // A part that doesn't fit beside the job is left out whole: the first that doesn't fit, and anything after it that doesn't.
    expect(packKiff({ mine: MINE, account: ACCOUNT, leftOut: [] }, 10).kept).toEqual({ leftOut: ["kiff_mine_too_big", "kiff_account_too_big"] });
    // Each fits alone, the two together don't: the account's is left out, whole.
    const mz = packKiff({ mine: MINE, leftOut: [] }).kept.mine!.length;
    const az = packKiff({ account: ACCOUNT, leftOut: [] }).kept.account!.length;
    const max = Math.max(mz, az);
    expect(packKiff({ account: ACCOUNT, leftOut: [] }, max).kept.account).toBeDefined();
    const both = packKiff({ mine: MINE, account: ACCOUNT, leftOut: [] }, max).kept;
    expect(both.mine).toBeDefined();
    expect(both.account).toBeUndefined();
    expect(both.leftOut).toEqual(["kiff_account_too_big"]);
  });

  it("says when KIFF stopped the person's answers at its cap, and only when their part is in the zip", async () => {
    const CUT = JSON.stringify({ answers: [{ hold_id: "h1" }], devices: [], truncated: { answers: true, limit: 1 } });
    const net = (async (url: string) => new Response(new URL(url).pathname === "/v1/me/export/mine" ? CUT : "{}")) as unknown as typeof fetch;
    const read = await readKiffParts("tok", ["read"], net, "https://api.example");
    expect(read).toEqual({ mine: CUT, leftOut: ["kiff_mine_truncated"] });
    // A `truncated` that isn't KIFF's answers being cut says nothing.
    for (const other of [{ truncated: { answers: false } }, { truncated: true }, { truncated: { devices: true } }, null]) {
      const n = (async () => new Response(JSON.stringify(other))) as unknown as typeof fetch;
      expect((await readKiffParts("tok", ["read"], n, "https://api.example")).leftOut).toEqual([]);
    }
    const t = setup();
    await startDataExport(ana, new Map(), t.deps, "en", undefined, async () => read);
    await runDataExport(t.invoked[0] as never, t.deps);
    const zip = files(t.puts[0]!.body);
    expect(zip.get("kiff/my-answers.json")).toBe(CUT);
    expect(zip.get("README.txt")).toContain("Only your newest answers at KIFF are in this download.");
    // Left out whole, the part's README line says why, not that only the newest are here.
    expect(packKiff(read, 10).kept).toEqual({ leftOut: ["kiff_mine_too_big"] });
    expect(unpackKiff({ subject: "u_ana", leftOut: ["kiff_mine_truncated"] }, ana)).toEqual({ leftOut: ["kiff_mine_unread"] });
    expect(unpackKiff({ subject: "u_ana", ...packKiff(read).kept }, ana)).toEqual(read);
  });

  it("takes back only what was kept for that person, and says the rest wasn't read", () => {
    const kept = packKiff({ mine: MINE, account: ACCOUNT, leftOut: [] }).kept;
    expect(unpackKiff({ subject: "u_ana", ...kept }, admin)).toEqual({ mine: MINE, account: ACCOUNT, leftOut: [] });
    // The account's part goes only to a job whose session could export it.
    expect(unpackKiff({ subject: "u_ana", ...kept }, ana)).toEqual({ mine: MINE, leftOut: [] });
    expect(unpackKiff({ subject: "u_bo", ...kept }, admin)).toEqual({ leftOut: ["kiff_mine_unread", "kiff_account_unread"] });
    expect(unpackKiff(undefined, ana)).toEqual({ leftOut: ["kiff_mine_unread"] });
    expect(unpackKiff({ subject: "u_ana", mine: "not gzip", leftOut: ["made_up"] }, ana)).toEqual({ leftOut: ["kiff_mine_unread"] });
  });

  it("reads with the person's session, follows no redirect, and leaves out what it can't read or what's too big", async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const kiff = (answers: Record<string, () => Response>) => (async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      return answers[new URL(url).pathname]?.() ?? new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;
    const ok = kiff({ "/v1/me/export/mine": () => new Response(MINE), "/v1/me/export": () => new Response(ACCOUNT) });
    expect(await readKiffParts("tok", ["account.export"], ok, "https://api.example/")).toEqual({ mine: MINE, account: ACCOUNT, leftOut: [] });
    expect(seen.map((s) => [s.url, (s.init?.headers as Record<string, string>).authorization, s.init?.redirect]))
      .toEqual([["https://api.example/v1/me/export/mine", "Bearer tok", "manual"], ["https://api.example/v1/me/export", "Bearer tok", "manual"]]);
    seen.length = 0;
    expect(await readKiffParts("tok", ["read"], ok, "https://api.example")).toEqual({ mine: MINE, leftOut: [] });
    expect(seen).toHaveLength(1);
    const bad = kiff({
      "/v1/me/export/mine": () => new Response(null, { status: 307, headers: { location: "https://elsewhere.example/" } }),
      "/v1/me/export": () => new Response("not json"),
    });
    expect(await readKiffParts("tok", ["account.export"], bad, "https://api.example")).toEqual({ leftOut: ["kiff_mine_unread", "kiff_account_unread"], failed: { mine: "redirect", account: "not_json" } });
    const huge = kiff({ "/v1/me/export/mine": () => new Response(" ".repeat(KIFF_ANSWER_MAX + 1)), "/v1/me/export": () => new Response("{}", { status: 403 }) });
    expect(await readKiffParts("tok", ["account.export"], huge, "https://api.example")).toEqual({ leftOut: ["kiff_mine_too_big", "kiff_account_unread"], failed: { account: 403 } });
    const down = (async () => { throw new Error("no answer"); }) as unknown as typeof fetch;
    expect(await readKiffParts("tok", ["read"], down, "https://api.example")).toEqual({ leftOut: ["kiff_mine_unread"], failed: { mine: "network" } });
    // Each status KIFF answers is its own code: a session KIFF refuses, a tenant gone, a store error.
    for (const status of [401, 403, 410, 500]) {
      const refused = kiff({ "/v1/me/export/mine": () => new Response(MINE), "/v1/me/export": () => new Response(JSON.stringify({ error: "x" }), { status }) });
      expect(await readKiffParts("tok", ["account.export"], refused, "https://api.example"), String(status)).toEqual({ mine: MINE, leftOut: ["kiff_account_unread"], failed: { account: status } });
    }
  });

  it("never asks KIFF for the account's record from a device's session, and says in README.txt where it's exported from", async () => {
    const asked: string[] = [];
    const kiff = (async (url: string) => { asked.push(new URL(url).pathname); return new Response(new URL(url).pathname.endsWith("/mine") ? MINE : ACCOUNT); }) as unknown as typeof fetch;
    // An app's session (KIFF's device_session): only the person's own part is read; KIFF would refuse it the account's.
    expect(await readKiffParts("tok", ["account.export"], kiff, "https://api.example", undefined, true)).toEqual({ mine: MINE, leftOut: ["kiff_account_in_kiff"] });
    expect(asked).toEqual(["/v1/me/export/mine"]);
    // Without the capability there's nothing to say: the part was never theirs to take.
    expect(await readKiffParts("tok", ["read"], kiff, "https://api.example", undefined, true)).toEqual({ mine: MINE, leftOut: [] });
    // Any other session still reads it.
    asked.length = 0;
    expect(await readKiffParts("tok", ["account.export"], kiff, "https://api.example")).toEqual({ mine: MINE, account: ACCOUNT, leftOut: [] });
    expect(asked).toEqual(["/v1/me/export/mine", "/v1/me/export"]);
    // The job's own run says where it is, never that KIFF couldn't be read.
    const t = setup();
    await startDataExport(admin, new Map(), t.deps, "en", undefined, async () => ({ mine: MINE, leftOut: ["kiff_account_in_kiff"] }));
    await runDataExport(t.invoked[0] as never, t.deps);
    const readme = files(t.puts[0]!.body).get("README.txt")!;
    expect(readme).toContain("The account's record at KIFF isn't in this download: the app can't fetch it. You can download it on kiff.dev, in Settings → Data & deletion → Export my data.");
    expect(readme).not.toContain("KIFF couldn't be read");
    expect(files(t.puts[0]!.body).has("kiff/account.json")).toBe(false);
    expect(unpackKiff({ subject: "u_admin", leftOut: ["kiff_account_in_kiff"] }, { subject: "u_admin", capabilities: ["account.export"] }).leftOut).toEqual(["kiff_account_in_kiff", "kiff_mine_unread"]);
  });

  it("gives each of KIFF's reads a time limit: a KIFF that hangs, before answering or mid-answer, leaves its part out", async () => {
    expect(KIFF_READ_MS).toBe(10_000);
    const signals: Array<AbortSignal | null | undefined> = [];
    const hang = (async (_url: string, init?: RequestInit) => {
      signals.push(init?.signal);
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
    }) as unknown as typeof fetch;
    const started = Date.now();
    expect(await readKiffParts("tok", ["account.export"], hang, "https://api.example", 50)).toEqual({ leftOut: ["kiff_mine_unread", "kiff_account_unread"], failed: { mine: "timeout", account: "timeout" } });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
    // Node's own fetch against a KIFF that sends its headers and then stops.
    const server = createServer((_req, res) => { res.writeHead(200, { "content-type": "application/json" }); res.write("{\"answers\": ["); });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      expect(await readKiffParts("tok", ["read"], fetch, base, 200)).toEqual({ leftOut: ["kiff_mine_unread"], failed: { mine: "timeout" } });
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  });

  it("follows no redirect with Node's own fetch: the session never reaches another address", async () => {
    const reached: string[] = [];
    const elsewhere = createServer((req, res) => { reached.push(String(req.headers.authorization)); res.end(MINE); });
    await new Promise<void>((ok) => elsewhere.listen(0, "127.0.0.1", ok));
    const to = `http://127.0.0.1:${(elsewhere.address() as AddressInfo).port}/v1/me/export/mine`;
    const kiffServer = createServer((_req, res) => { res.writeHead(307, { location: to }); res.end(); });
    await new Promise<void>((ok) => kiffServer.listen(0, "127.0.0.1", ok));
    try {
      expect(await readKiffParts("tok", ["read"], fetch, `http://127.0.0.1:${(kiffServer.address() as AddressInfo).port}`)).toEqual({ leftOut: ["kiff_mine_unread"], failed: { mine: "redirect" } });
      expect(reached).toEqual([]);
    } finally {
      await Promise.all([kiffServer, elsewhere].map((x) => new Promise((ok) => x.close(ok))));
    }
  });
});
