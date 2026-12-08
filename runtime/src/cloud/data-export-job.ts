/**
 * "Download my data"'s job: the person taps, tafs cloud keeps what the job may do and answers at once, then
 * starts itself once more to build the zip and hand it to kiff/agents' exports, where only that person can download it.
 * Its security review's four bounds, each held here:
 *   1. Cut off at the tap: nothing newer than the tap is in the zip (asAtTap).
 *   2. Direct invoke only: the job runs from Lambda's own invoke (isDataExportJob refuses an event from a URL), and its
 *      payload names an account and a job id, never a token.
 *   3. The job record is the authority: who, what they may export and when, written only at the person's own tap. A
 *      missing, finished, replaced or stale record is refused, and a job runs once.
 *   4. The download goes to its subject only: `by=member:<subject>` comes from the session (the status) or the record
 *      (the run), never from what a request carries, and kiff/agents answers no one else.
 */
import { createHash, randomUUID } from "node:crypto";
import type { KIFFIdentity } from "./kiff.js";
import type { CoachStore } from "./coach.js";
import type { Access } from "./home.js";
import type { ExportData } from "./handler.js";
import { asAtTap, DATA_EXPORT_KEPT_MS, DATA_EXPORT_STALE_MS, DATA_EXPORT_START_MS, type DataExportJob, exportEntries, jobIdKey, jobKey, jobRunKey, readmeLang } from "./data-export.js";
import type { Lang } from "./words/index.js";
import { zip } from "./zip.js";

/** kiff/agents' cap on one export (its exports kind). */
export const DATA_EXPORT_MAX_BYTES = 1024 ** 3;

export interface DataExportPayload { data_export_job: { tenant: string; id: string } }

/** The job's event: Lambda's own invoke, never a request from a URL (which always carries requestContext). */
export function isDataExportJob(event: unknown): event is DataExportPayload {
  if (typeof event !== "object" || event === null || "requestContext" in event) return false;
  const j = (event as { data_export_job?: unknown }).data_export_job;
  if (typeof j !== "object" || j === null) return false;
  const { tenant, id } = j as { tenant?: unknown; id?: unknown };
  return typeof tenant === "string" && /^[^#\s]{1,128}$/.test(tenant) && typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
}

export interface DataExportDeps {
  store: CoachStore;
  agents: {
    createExport(tenant: string, subject: string, file: { size: number; sha256: string; asked: string }): Promise<{ export: { id: string }; upload: { url: string; method?: string; headers?: Record<string, string> } }>;
    exportDownload(tenant: string, subject: string, id: string): Promise<{ url: string; url_expires?: string }>;
  };
  /** Starts the job: Lambda's invoke of this same function (self-invoke.ts). */
  invoke: (payload: DataExportPayload) => Promise<void>;
  /** The person's data in tafs cloud (handler.ts exportData), gated by the access kept at the tap. */
  exportData: (me: KIFFIdentity, accessOf: () => Promise<Map<string, Access>>) => Promise<ExportData>;
  readable: (data: ExportData) => string;
  /** The upload to kiff/agents' presigned URL. */
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (line: Record<string, unknown>) => void;
  /** The cap on one zip: kiff/agents' (DATA_EXPORT_MAX_BYTES) unless a test sets a smaller one. */
  maxBytes?: number;
}

/** What the app shows: never the record's access or ids beyond what the person needs. */
export interface DataExportStatus {
  status: "none" | "preparing" | "ready" | "failed";
  at?: string;
  size?: number;
  url?: string;
  expires?: string;
}

const isJob = (v: unknown): v is DataExportJob =>
  typeof v === "object" && v !== null && typeof (v as DataExportJob).id === "string" && typeof (v as DataExportJob).subject === "string" && typeof (v as DataExportJob).at === "string" && typeof (v as DataExportJob).version === "number";

/**
 * The person's tap (POST /v1/me/data-export): `access` is KIFF's answer, read now with their own session. One in progress
 * is answered again rather than started twice; otherwise a new job, which replaces the earlier download when it's done.
 * `lang` is the tap's language (the app's Accept-Language), which the job keeps for README.txt.
 */
export async function startDataExport(me: KIFFIdentity, access: Map<string, Access>, deps: DataExportDeps, lang: Lang = "en"): Promise<DataExportStatus> {
  const now = deps.now?.() ?? new Date();
  const key = jobKey(me.tenantID, me.subject);
  const kept = await deps.store.get(key);
  if (isJob(kept) && kept.status === "preparing" && now.getTime() - Date.parse(kept.at) < DATA_EXPORT_STALE_MS) return { status: "preparing", at: kept.at };
  const from = isJob(kept) ? kept.version : 0;
  const job: DataExportJob = {
    id: randomUUID(), tenant: me.tenantID, subject: me.subject, capabilities: [...me.capabilities],
    access: [...access].map(([agent, a]) => [agent, { use: a.use === true, oversee: a.oversee === true, manage: a.manage === true }]),
    at: now.toISOString(), lang, status: "preparing", version: from + 1,
  };
  const until = new Date(now.getTime() + DATA_EXPORT_KEPT_MS);
  // One job per person: of two taps at once, one writes the record and the other answers that one.
  if (!await deps.store.putAt(key, job, until, from)) {
    const won = await deps.store.get(key);
    return isJob(won) ? { status: won.status === "preparing" ? "preparing" : won.status, at: won.at } : { status: "none" };
  }
  await deps.store.put(jobIdKey(job.tenant, job.id), { subject: job.subject }, until);
  try {
    await deps.invoke({ data_export_job: { tenant: job.tenant, id: job.id } });
  } catch (err) {
    await deps.store.putAt(key, { ...job, status: "failed", failed: "read", version: job.version + 1 }, until, job.version);
    throw err;
  }
  return { status: "preparing", at: job.at };
}

/** GET /v1/me/data-export: the person's own download, by their session alone. */
export async function dataExportStatus(me: KIFFIdentity, deps: DataExportDeps): Promise<DataExportStatus> {
  const kept = await deps.store.get(jobKey(me.tenantID, me.subject));
  if (!isJob(kept) || kept.subject !== me.subject) return { status: "none" };
  const now = (deps.now?.() ?? new Date()).getTime();
  if (now - Date.parse(kept.at) >= DATA_EXPORT_KEPT_MS) return { status: "none" };
  if (kept.status === "preparing") return now - Date.parse(kept.at) < DATA_EXPORT_STALE_MS ? { status: "preparing", at: kept.at } : { status: "failed", at: kept.at };
  if (kept.status === "failed" || !kept.export) return { status: "failed", at: kept.at };
  const link = await deps.agents.exportDownload(me.tenantID, me.subject, kept.export);
  return { status: "ready", at: kept.at, ...(kept.size !== undefined ? { size: kept.size } : {}), url: link.url, ...(link.url_expires ? { expires: link.url_expires } : {}) };
}

export type JobRefusal = "no_record" | "replaced" | "finished" | "stale" | "ran";

/** The job, from Lambda's invoke: builds the zip from the record alone and hands it to kiff/agents. */
export async function runDataExport(payload: DataExportPayload, deps: DataExportDeps): Promise<{ done: true } | { refused: JobRefusal } | { failed: NonNullable<DataExportJob["failed"]> }> {
  const { tenant, id } = payload.data_export_job;
  const log = deps.log ?? ((l) => console.log(JSON.stringify(l)));
  const refuse = (why: JobRefusal) => { log({ event: "data_export_refused", why }); return { refused: why } as const; };
  const pointer = await deps.store.get(jobIdKey(tenant, id));
  const subject = (pointer as { subject?: unknown } | undefined)?.subject;
  if (typeof subject !== "string") return refuse("no_record");
  const job = await deps.store.get(jobKey(tenant, subject));
  if (!isJob(job) || job.tenant !== tenant) return refuse("no_record");
  if (job.id !== id) return refuse("replaced");
  if (job.status !== "preparing") return refuse("finished");
  const now = deps.now?.() ?? new Date();
  if (now.getTime() - Date.parse(job.at) > DATA_EXPORT_START_MS) return refuse("stale");
  const until = new Date(Date.parse(job.at) + DATA_EXPORT_KEPT_MS);
  if (!await deps.store.once(jobRunKey(tenant, id), until)) return refuse("ran");
  const fail = async (why: NonNullable<DataExportJob["failed"]>) => {
    log({ event: "data_export_failed", why });
    await deps.store.putAt(jobKey(tenant, subject), { ...job, status: "failed", failed: why, version: job.version + 1 }, until, job.version);
    return { failed: why } as const;
  };
  let bytes: Buffer;
  try {
    const me: KIFFIdentity = { tenantID: job.tenant, subject: job.subject, apiKey: false, agentID: "", capabilities: job.capabilities };
    const access = new Map<string, Access>(job.access);
    const data = asAtTap(await deps.exportData(me, async () => access), job.at);
    bytes = zip(exportEntries({ ...data, exported_at: job.at }, deps.readable, readmeLang(job)), new Date(job.at));
  } catch {
    return fail("read");
  }
  if (bytes.length > (deps.maxBytes ?? DATA_EXPORT_MAX_BYTES)) return fail("too_big");
  try {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    // The person's tap, so kiff/agents keeps the download 24 hours from when they asked, not from now.
    const made = await deps.agents.createExport(tenant, subject, { size: bytes.length, sha256, asked: job.at });
    const res = await (deps.fetch ?? fetch)(made.upload.url, {
      method: made.upload.method ?? "PUT", headers: made.upload.headers ?? { "content-type": "application/zip" }, body: new Uint8Array(bytes),
    });
    if (!res.ok) return fail("store");
    await deps.store.putAt(jobKey(tenant, subject), { ...job, status: "ready", export: made.export.id, size: bytes.length, version: job.version + 1 }, until, job.version);
  } catch {
    return fail("store");
  }
  log({ event: "data_export_ready", size: bytes.length });
  return { done: true };
}
