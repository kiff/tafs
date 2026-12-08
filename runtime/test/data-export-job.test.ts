import { describe, expect, it, vi } from "vitest";
import { inflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dataExportStatus, type DataExportDeps, isDataExportJob, runDataExport, startDataExport } from "../src/cloud/data-export-job.js";
import { jobIdKey, jobKey } from "../src/cloud/data-export.js";
import { readableExport, type ExportData } from "../src/cloud/handler.js";
import type { KIFFIdentity } from "../src/cloud/kiff.js";
import { memoryCoach } from "./fakes.js";
import AGENTS_EXPORT_CREATE from "./fixtures/agents-export-create.json" with { type: "json" };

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
