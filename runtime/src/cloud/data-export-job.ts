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
import { gunzipSync, gzipSync } from "node:zlib";
import type { KIFFIdentity } from "./kiff.js";
import type { CoachStore } from "./coach.js";
import type { Access } from "./home.js";
import type { ExportData } from "./handler.js";
import { asAtTap, type KiffLeftOut, type KiffParts, type KiffReadCode, type PlanqueParts, DATA_EXPORT_KEPT_MS, DATA_EXPORT_STALE_MS, DATA_EXPORT_START_MS, type DataExportJob, exportEntries, jobIdKey, jobKey, jobKiffKey, jobRunKey, readmeLang } from "./data-export.js";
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
  /** planque, whose exports the job reads with the phone's signatures (handler.ts: the planque the apps sign for). */
  planque?: { base: string };
}

/**
 * A phone's signature on planque's export, as it may cross a header: `t=` first, then printable ASCII with no space, CR or
 * LF, at most 600 characters. planque checks the rest itself (its `t=<signed_at RFC 3339>,v1=<sig>,d=<device>`, or
 * `v2=…,w=<window>` inside an approval window), as tafs cloud's other forwarded reads leave it to planque.
 */
const PLANQUE_SIGNATURE = /^t=[\x21-\x7e]{1,598}$/;

/** How old a signature may be when the run reaches planque: under planque's 5 minutes (device.MaxSkew), with a margin. */
export const PLANQUE_SIGNATURE_MS = 4.5 * 60_000;

/** When the phone signed, from the header's `t=` (RFC 3339), or NaN when it can't be read. */
function signedAt(signature: string): number {
  const t = /^t=([^,]+),/.exec(signature)?.[1];
  return t ? Date.parse(t) : Number.NaN;
}

/** The phone's signatures for planque's exports, from the tap's body: only well-formed ones are kept. */
export function planqueSignatures(body: Record<string, unknown>): { mine?: string; account?: string } | undefined {
  const given = body.planque_signatures;
  if (!given || typeof given !== "object") return undefined;
  const { mine, account } = given as { mine?: unknown; account?: unknown };
  const ok = (v: unknown): v is string => typeof v === "string" && PLANQUE_SIGNATURE.test(v);
  const out = { ...(ok(mine) ? { mine } : {}), ...(ok(account) ? { account } : {}) };
  return out.mine || out.account ? out : undefined;
}

/**
 * The device's KIFF-Device-Signature over KIFF's `GET /v1/me/export`, from the tap's body (`kiff_signature`): only a
 * well-formed one is kept, in the same shape as planque's. KIFF checks the rest itself.
 */
export function kiffExportSignature(body: Record<string, unknown>): string | undefined {
  const given = body.kiff_signature;
  return typeof given === "string" && PLANQUE_SIGNATURE.test(given) ? given : undefined;
}

/** At most this many of the account's Chrome pictures, newest kept, and this many bytes of them in all. */
export const PLANQUE_PICTURES_MAX = 1000;
export const PLANQUE_PICTURE_BYTES_MAX = 300 * 1024 ** 2;
/** The most of one planque answer the job reads. */
const PLANQUE_ANSWER_MAX = 50 * 1024 ** 2;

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
export async function startDataExport(me: KIFFIdentity, access: Map<string, Access>, deps: DataExportDeps, lang: Lang = "en", planque?: { mine?: string; account?: string },
  kiff?: () => Promise<KiffParts>): Promise<DataExportStatus> {
  const now = deps.now?.() ?? new Date();
  const key = jobKey(me.tenantID, me.subject);
  const kept = await deps.store.get(key);
  if (isJob(kept) && kept.status === "preparing" && now.getTime() - Date.parse(kept.at) < DATA_EXPORT_STALE_MS) return { status: "preparing", at: kept.at };
  const from = isJob(kept) ? kept.version : 0;
  // KIFF's part, read now with the person's session, which the job never keeps: only for a job about to be written.
  const kiffRead = kiff ? await kiff() : undefined;
  const kiffKept = kiffRead ? packKiff(kiffRead) : undefined;
  const job: DataExportJob = {
    id: randomUUID(), tenant: me.tenantID, subject: me.subject, capabilities: [...me.capabilities],
    access: [...access].map(([agent, a]) => [agent, { use: a.use === true, oversee: a.oversee === true, manage: a.manage === true }]),
    at: now.toISOString(), lang, status: "preparing", version: from + 1, ...(planque ? { planque } : {}), ...(kiffKept ? { kiff: true as const } : {}),
  };
  const until = new Date(now.getTime() + DATA_EXPORT_KEPT_MS);
  // One job per person: of two taps at once, one writes the record and the other answers that one.
  if (!await deps.store.putAt(key, job, until, from)) {
    const won = await deps.store.get(key);
    return isJob(won) ? { status: won.status === "preparing" ? "preparing" : won.status, at: won.at } : { status: "none" };
  }
  await deps.store.put(jobIdKey(job.tenant, job.id), { subject: job.subject }, until);
  try {
    if (kiffKept) {
      // Kept no longer than the job may start: an unclaimed job's part goes with its ttl.
      await deps.store.put(jobKiffKey(job.tenant, job.id), { subject: job.subject, ...kiffKept.kept }, new Date(now.getTime() + DATA_EXPORT_STALE_MS));
      (deps.log ?? ((l) => console.log(JSON.stringify(l))))({ event: "data_export_kiff", ...kiffKept.sizes, left_out: kiffKept.kept.leftOut,
        ...(kiffRead?.failed ? { failed: kiffRead.failed } : {}) });
    }
    await deps.invoke({ data_export_job: { tenant: job.tenant, id: job.id } });
  } catch (err) {
    // No run will claim this job, so nothing will read KIFF's part: it goes now, not at its ttl.
    if (kiffKept) {
      try { await deps.store.remove(jobKiffKey(job.tenant, job.id)); } catch { (deps.log ?? ((l) => console.log(JSON.stringify(l))))({ event: "data_export_kiff_kept" }); }
    }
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
  // contracts/data-export.json: ready's link is https. One that isn't, or that carries a user or password, is never
  // handed on as a link to save from: the person reads failed and may try again, so the apps' own check isn't the only one.
  if (!downloadLinkOK(link.url)) {
    (deps.log ?? ((l) => console.log(JSON.stringify(l))))({ event: "data_export_link_refused" });
    return { status: "failed", at: kept.at };
  }
  return { status: "ready", at: kept.at, ...(kept.size !== undefined ? { size: kept.size } : {}), url: link.url, ...(link.url_expires ? { expires: link.url_expires } : {}) };
}

/** A ready download's link as the apps may save from it: https, with a host, and no user or password in it. */
export function downloadLinkOK(url: unknown): boolean {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname !== "" && u.username === "" && u.password === "";
  } catch {
    return false;
  }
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
  // KIFF's part leaves the store as the run claims the job, before anything else, whether the run then succeeds or fails.
  let kiffKept: unknown;
  if (job.kiff) {
    try { kiffKept = await deps.store.get(jobKiffKey(tenant, id)); } catch { kiffKept = undefined; }
    try { await deps.store.remove(jobKiffKey(tenant, id)); } catch { log({ event: "data_export_kiff_kept" }); }
  }
  // The phone's signatures leave the record before anything reads planque: the run holds them in memory alone.
  const signatures = job.planque;
  let held: DataExportJob = job;
  if (signatures) {
    const { planque: _dropped, ...rest } = job;
    held = { ...rest, version: job.version + 1 };
    if (!await deps.store.putAt(jobKey(tenant, subject), held, until, job.version)) return refuse("replaced");
  }
  const fail = async (why: NonNullable<DataExportJob["failed"]>) => {
    log({ event: "data_export_failed", why });
    await deps.store.putAt(jobKey(tenant, subject), { ...held, status: "failed", failed: why, version: held.version + 1 }, until, held.version);
    return { failed: why } as const;
  };
  let bytes: Buffer;
  try {
    const me: KIFFIdentity = { tenantID: job.tenant, subject: job.subject, apiKey: false, agentID: "", capabilities: job.capabilities };
    const access = new Map<string, Access>(job.access);
    const data = asAtTap(await deps.exportData(me, async () => access), job.at);
    const planque = deps.planque ? await planqueParts(deps.planque.base, tenant, signatures, deps.fetch ?? fetch, log, deps.now?.() ?? new Date()) : undefined;
    const kiff = job.kiff ? unpackKiff(kiffKept, job) : undefined;
    bytes = zip(exportEntries({ ...data, exported_at: job.at }, deps.readable, readmeLang(job), planque, kiff), new Date(job.at));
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
    await deps.store.putAt(jobKey(tenant, subject), { ...held, status: "ready", export: made.export.id, size: bytes.length, version: held.version + 1 }, until, held.version);
  } catch {
    return fail("store");
  }
  log({ event: "data_export_ready", size: bytes.length });
  return { done: true };
}

/** Why a planque answer wasn't read: fixed codes, for the log. */
export type PlanqueUnread = "no_answer" | "redirect" | "status" | "too_big" | "not_json";

/**
 * One planque answer, as JSON, at most PLANQUE_ANSWER_MAX bytes. Redirects are never followed: the runtime would carry
 * the signature or picture token to wherever the answer pointed, so a redirect is refused as one ("manual" hands back the
 * 3xx answer without following it, which lets the log say so).
 */
async function planqueJSON(net: typeof fetch, url: string, headers: Record<string, string>): Promise<{ json: unknown } | { why: PlanqueUnread }> {
  let res: Response;
  try { res = await net(url, { headers: { accept: "application/json", ...headers }, redirect: "manual" }); } catch { return { why: "no_answer" }; }
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) return { why: "redirect" };
  if (!res.ok) return { why: "status" };
  let text: string;
  try { text = await res.text(); } catch { return { why: "no_answer" }; }
  if (text.length > PLANQUE_ANSWER_MAX) return { why: "too_big" };
  try { return { json: JSON.parse(text) as unknown }; } catch { return { why: "not_json" }; }
}

/**
 * planque's part, read with the phone's signatures (each used once, as planque accepts it): the person's own approvals,
 * and, with the account signature, the account's record and the pictures it lists, each read with the record's picture
 * token in its header (never in the address) and kept only when its bytes match the SHA-256 the record gives. Whatever
 * can't be read is left out and said in README.txt; planque's words never are. The log has fixed codes alone. A signature
 * too old for planque to take (PLANQUE_SIGNATURE_MS) isn't sent: its part is left out as not read, which README.txt says,
 * and the log says it was too old.
 */
export async function planqueParts(base: string, tenant: string, signatures: { mine?: string; account?: string } | undefined, net: typeof fetch,
  log: (line: Record<string, unknown>) => void, now: Date = new Date()): Promise<PlanqueParts> {
  const root = `${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/export`;
  const parts: PlanqueParts = { pictures: [], leftOut: [] };
  const expired: string[] = [];
  const unread: { mine?: PlanqueUnread; account?: PlanqueUnread; pictures?: Partial<Record<PlanqueUnread | "sha256", number>> } = {};
  const read = async (url: string, signature: string, which: "mine" | "account") => {
    const at = signedAt(signature);
    if (Number.isNaN(at) || now.getTime() - at > PLANQUE_SIGNATURE_MS) { expired.push(which); return undefined; }
    const got = await planqueJSON(net, url, { "Planque-Device-Signature": signature });
    if ("why" in got) { unread[which] = got.why; return undefined; }
    return got.json;
  };
  if (!signatures?.mine) parts.leftOut.push("mine_unsigned");
  else {
    parts.mine = await read(`${root}/mine`, signatures.mine, "mine");
    if (parts.mine === undefined) parts.leftOut.push("mine_unread");
  }
  if (signatures?.account) {
    const account = await read(root, signatures.account, "account");
    if (account === undefined) parts.leftOut.push("account_unread");
    else {
      parts.account = account;
      const { pictures, picture_token: token, pictures_truncated: cut } = account as { pictures?: unknown; picture_token?: unknown; pictures_truncated?: unknown };
      const listed = Array.isArray(pictures) ? pictures.filter((p): p is { step: string; sha256: string } =>
        !!p && typeof (p as { step?: unknown }).step === "string" && typeof (p as { sha256?: unknown }).sha256 === "string") : [];
      // Newest kept: planque lists them oldest first.
      const wanted = listed.slice(-PLANQUE_PICTURES_MAX);
      let bytes = 0, missed = 0;
      const miss = (why: PlanqueUnread | "sha256") => { missed++; (unread.pictures ??= {})[why] = (unread.pictures[why] ?? 0) + 1; };
      if (wanted.length && typeof token === "string") {
        for (const p of [...wanted].reverse()) {
          const got = await planqueJSON(net, `${root}/pictures/${encodeURIComponent(p.step)}`, { "Planque-Export-Token": token });
          if ("why" in got) { miss(got.why); continue; }
          const shot = got.json as { image?: unknown } | null;
          const image = typeof shot?.image === "string" ? Buffer.from(shot.image, "base64url") : undefined;
          if (!image || createHash("sha256").update(image).digest("hex") !== p.sha256.toLowerCase()) { miss("sha256"); continue; }
          if (bytes + image.length > PLANQUE_PICTURE_BYTES_MAX) break;
          bytes += image.length;
          parts.pictures.unshift({ step: p.step, data: new Uint8Array(image) });
        }
      } else if (wanted.length) missed = wanted.length;
      if (missed) parts.leftOut.push("pictures_unread");
      if (cut === true || listed.length > wanted.length || parts.pictures.length + missed < wanted.length) parts.leftOut.push("pictures_truncated");
    }
  }
  log({ event: "data_export_planque", mine: parts.mine !== undefined, account: parts.account !== undefined, pictures: parts.pictures.length, left_out: parts.leftOut,
    ...(expired.length ? { expired } : {}), ...(Object.keys(unread).length ? { unread } : {}) });
  return parts;
}

/** One KIFF answer's most text: past it, the part is left out as too big (README.txt says so). */
export const KIFF_ANSWER_MAX = 16 * 1024 ** 2;
/** How long one of KIFF's reads may take at the tap; past it, that part is left out as not read. */
export const KIFF_READ_MS = 10_000;
/**
 * The most KIFF's parts may take, gzipped and in base64, together, kept beside the job: under the store's 400 KB a
 * record, with room for the rest. A part that doesn't fit is left out whole and README.txt says so, never kept in half.
 */
export const KIFF_KEPT_MAX = 300_000;

/** The capability whose session may export the account (KIFF's CapExport); KIFF checks it again on its own read. */
export const KIFF_EXPORT_CAPABILITY = "account.export";

type KiffRead = { text: string; value: unknown } | { why: "unread"; code: KiffReadCode } | { why: "too_big" };

/** A read's end that isn't an answer: past the time limit, or the network's. */
const stopped = (err: unknown): KiffReadCode => (err as { name?: string } | null)?.name === "TimeoutError" ? "timeout" : "network";

/** One KIFF export read with the person's session, as JSON text. Redirects are never followed: the session would go along. */
async function kiffJSON(net: typeof fetch, url: string, token: string, limitMs: number, signature?: string): Promise<KiffRead> {
  let res: Response;
  // The limit covers the body too: a KIFF that stops mid-answer leaves the part out, it never holds the tap.
  const signal = AbortSignal.timeout(limitMs);
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: "application/json" };
  if (signature) headers["kiff-device-signature"] = signature;
  try { res = await net(url, { headers, redirect: "manual", signal }); } catch (err) { return { why: "unread", code: stopped(err) }; }
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) return { why: "unread", code: "redirect" };
  if (!res.ok) return { why: "unread", code: res.status };
  let text: string;
  try { text = await res.text(); } catch (err) { return { why: "unread", code: stopped(err) }; }
  if (text.length > KIFF_ANSWER_MAX) return { why: "too_big" };
  let value: unknown;
  try { value = JSON.parse(text); } catch { return { why: "unread", code: "not_json" }; }
  return { text, value };
}

/**
 * KIFF's part, at the person's tap with their own session: their own, and the account's only when that session may
 * export it. A device's session (`device`: a phone's or a computer's) gets the account's only with the device's own
 * signature over KIFF's `GET /v1/me/export` (`signature`, from the tap's body), which goes to KIFF as it came: KIFF checks
 * it and uses it once. Without one, the account's isn't asked for, and README.txt says where it's exported from. Never
 * throws: what can't be read is left out with its code, and why it gave nothing is kept for the log.
 */
export async function readKiffParts(token: string, capabilities: readonly string[], net: typeof fetch, base: string, limitMs = KIFF_READ_MS, device = false, signature?: string): Promise<KiffParts> {
  const root = base.replace(/\/$/, "");
  const parts: KiffParts = { leftOut: [] };
  const failed: NonNullable<KiffParts["failed"]> = {};
  const mine = await kiffJSON(net, `${root}/v1/me/export/mine`, token, limitMs);
  if ("text" in mine) {
    parts.mine = mine.text;
    // KIFF stops a person's answers at its cap and says so: the README says only the newest are here.
    const cut = (mine.value as { truncated?: { answers?: unknown } } | null)?.truncated;
    if (typeof cut === "object" && cut !== null && cut.answers === true) parts.leftOut.push("kiff_mine_truncated");
  } else {
    parts.leftOut.push(mine.why === "too_big" ? "kiff_mine_too_big" : "kiff_mine_unread");
    if (mine.why === "unread") failed.mine = mine.code;
  }
  if (capabilities.includes(KIFF_EXPORT_CAPABILITY) && device && !signature) parts.leftOut.push("kiff_account_in_kiff");
  else if (capabilities.includes(KIFF_EXPORT_CAPABILITY)) {
    // The path is exactly what the device signed: KIFF binds the signature to it.
    const account = await kiffJSON(net, `${root}/v1/me/export`, token, limitMs, device ? signature : undefined);
    if ("text" in account) parts.account = account.text;
    else {
      parts.leftOut.push(account.why === "too_big" ? "kiff_account_too_big" : "kiff_account_unread");
      if (account.why === "unread") failed.account = account.code;
    }
  }
  if (failed.mine !== undefined || failed.account !== undefined) parts.failed = failed;
  return parts;
}

interface KiffKept { mine?: string; account?: string; leftOut: KiffLeftOut[] }

const gz = (text: string) => gzipSync(Buffer.from(text, "utf8")).toString("base64");

/** KIFF's parts as they're kept beside the job: each gzipped in base64; one that doesn't fit is left out whole. */
export function packKiff(parts: KiffParts, max = KIFF_KEPT_MAX): { kept: KiffKept; sizes: { mine?: number; account?: number } } {
  const kept: KiffKept = { leftOut: [...parts.leftOut] };
  const sizes: { mine?: number; account?: number } = {};
  let used = 0;
  if (parts.mine !== undefined) {
    const z = gz(parts.mine);
    if (z.length <= max) { kept.mine = z; used += z.length; sizes.mine = parts.mine.length; } else {
      kept.leftOut = kept.leftOut.filter((c) => c !== "kiff_mine_truncated");
      kept.leftOut.push("kiff_mine_too_big");
    }
  }
  if (parts.account !== undefined) {
    const z = gz(parts.account);
    if (used + z.length <= max) { kept.account = z; sizes.account = parts.account.length; } else kept.leftOut.push("kiff_account_too_big");
  }
  return { kept, sizes };
}

/** KIFF's parts back from what the run took: anything missing, someone else's or unreadable is left out as not read. */
export function unpackKiff(kept: unknown, job: Pick<DataExportJob, "subject" | "capabilities">): KiffParts {
  const k = (typeof kept === "object" && kept !== null ? kept : {}) as { subject?: unknown; mine?: unknown; account?: unknown; leftOut?: unknown };
  const canAccount = job.capabilities.includes(KIFF_EXPORT_CAPABILITY);
  if (k.subject !== job.subject) return { leftOut: canAccount ? ["kiff_mine_unread", "kiff_account_unread"] : ["kiff_mine_unread"] };
  const codes: readonly KiffLeftOut[] = ["kiff_mine_unread", "kiff_mine_too_big", "kiff_mine_truncated", "kiff_account_unread", "kiff_account_too_big", "kiff_account_in_kiff"];
  const parts: KiffParts = { leftOut: Array.isArray(k.leftOut) ? k.leftOut.filter((c): c is KiffLeftOut => codes.includes(c as KiffLeftOut)) : [] };
  const open = (z: unknown): string | undefined => {
    if (typeof z !== "string") return undefined;
    try { return gunzipSync(Buffer.from(z, "base64")).toString("utf8"); } catch { return undefined; }
  };
  const said = (part: "mine" | "account") => parts.leftOut.some((c) => c === `kiff_${part}_unread` || c === `kiff_${part}_too_big` || (part === "account" && c === "kiff_account_in_kiff"));
  const mine = open(k.mine);
  if (mine !== undefined) parts.mine = mine;
  else {
    // "Only your newest answers" is about a part that's here; without it the README says why it's missing.
    parts.leftOut = parts.leftOut.filter((c) => c !== "kiff_mine_truncated");
    if (!said("mine")) parts.leftOut.push("kiff_mine_unread");
  }
  if (canAccount) {
    const account = open(k.account);
    if (account !== undefined) parts.account = account; else if (!said("account")) parts.leftOut.push("kiff_account_unread");
  }
  return parts;
}
