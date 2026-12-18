// Your step (docs/web.md, "Needs you"; tafs docs/api.md, "Your step"; tafs-macos YourStep.swift): a step a taf may never
// take itself, handed to its person. Home lists it (`your_steps`), in tafs cloud's words; the answer, Done or Skip it,
// goes to KIFF, signed with the device key over `kiff.handoff.v1`. Answering grants nothing: KIFF tells the run, which
// checks the vendor where it can (Done) or withdraws what it prepared (Skip it).

import { signatureHeader } from "./signing.js";
import { escaped } from "./cloud.js";
import { rawToDERBase64 } from "../../chrome/src/kiff.js";

const text = (v) => (typeof v === "string" && v.trim() ? v : undefined);

/** Home's steps, read whole: `{handoff, taf, session?, what, why, link?, linkHost?, words}`; a half one is left out. */
export function readSteps(list) {
  return (Array.isArray(list) ? list : []).flatMap((s) => {
    const w = s?.words ?? {};
    const taf = s?.taf && text(s.taf.id) && text(s.taf.name) ? { id: s.taf.id, name: s.taf.name } : undefined;
    if (!text(s?.handoff) || !taf || !text(w.title) || !text(w.done) || !text(w.skip) || !text(w.line)) return [];
    // A link only as tafs cloud vouched for it: https, with its host apart and its own words; else no button.
    const link = text(s.link) && /^https:\/\//.test(s.link) && text(s.link_host) && text(w.open) ? s.link : undefined;
    return [{ handoff: s.handoff, taf, session: text(s.session), what: text(s.what), why: text(s.why), link, linkHost: link ? s.link_host : undefined,
      words: { title: w.title, done: w.done, skip: w.skip, line: w.line, open: link ? w.open : undefined } }];
  });
}

/** What the answer signs: `kiff.handoff.v1`, one field per line, as KIFF verifies it. */
export function handoffMessage({ tenant, handoff, answer, version, signedAt }) {
  return ["kiff.handoff.v1", tenant, handoff, answer, String(version), signedAt].join("\n");
}

/**
 * Done or Skip it: KIFF's hand-off read for its version (signed), then the answer, signed over `kiff.handoff.v1` in the
 * body and as a request. `{ok: true}`, `{gone: true}` when it was already answered or expired (409), or `{status}`.
 */
export async function answerStep({ fetch, base, session, keyPair, read, step, answer, now = () => new Date() }) {
  if (answer !== "done" && answer !== "skipped") return { status: 0 };
  const path = `/v1/me/handoffs/${escaped(step.handoff)}`;
  const got = await read({ fetch, base, session, keyPair, path });
  if (got.status !== 200) return got.status === 404 ? { gone: true } : { status: got.status };
  if (!Number.isInteger(got.data?.version)) return { status: 0 };
  const signedAt = now().toISOString().replace(/\.\d{3}Z$/, "Z");
  const message = handoffMessage({ tenant: session.tenant, handoff: step.handoff, answer, version: got.data.version, signedAt });
  const raw = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keyPair.privateKey, new TextEncoder().encode(message)));
  const body = JSON.stringify({ answer, signature: { signed_at: signedAt, value: rawToDERBase64(raw) } });
  const answerPath = `${path}/answer`;
  const signature = await signatureHeader(keyPair.privateKey, { tenant: session.tenant, method: "POST", path: answerPath, body });
  const res = await fetch(base + answerPath, { method: "POST", headers: { authorization: "Bearer " + session.token, "content-type": "application/json", accept: "application/json", "kiff-device-signature": signature }, body });
  if (res.ok) return { ok: true };
  if (res.status === 409) return { gone: true };
  return { status: res.status };
}
