#!/usr/bin/env node
// Signs vectors/chrome-relay.json again (docs/chrome.md, "Steps"), with keys made for the purpose and thrown away: no
// private key is kept anywhere. A step is planque's, signed with the planque key; a result, a hand-over's answer and a
// look's upload are the extension's. Run it after adding a message to the file's `steps`, `results`, `hand_results` or
// `look_uploads` (its name, label and body): every message is signed again, so the whole file changes, and planque copies
// it byte for byte (its testdata/chrome-relay.json).
//
// Usage: node scripts/chrome_relay_vector.mjs            # writes vectors/chrome-relay.json with new keys
//        node scripts/chrome_relay_vector.mjs --check    # exits 1 if a message in the file doesn't verify, writing nothing

import { isDeepStrictEqual } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { LABEL, b64u, importPublic, newKeyPair, publicSPKI, sign, signingBytes, verify } from "../chrome/src/crypto.js";

const FILE = new URL("../vectors/chrome-relay.json", import.meta.url);
const KINDS = ["steps", "results", "hand_results", "look_uploads"];
/** A new message's wire type, by its label; a look's upload travels with no type. */
const WIRE = { [LABEL.step]: "step", [LABEL.result]: "result", [LABEL.hand]: "hand_result" };

/** The planque key signs steps; the extension key signs everything else. */
const signer = (m) => (m.label === LABEL.step ? "planque" : "extension");

/** What a message's wire carries of its body: a step's `step`; an answer's fields but type and sig; a look's upload its chrome_id and sha256. */
function carried(kind, wire) {
  if (kind === "look_uploads") return { chrome_id: wire.chrome_id, sha256: wire.sha256 };
  const { type, sig, ...rest } = wire;
  return type === "step" ? rest.step : rest;
}

/** What a message's body says its wire must carry (a look's upload names its step in the address, not the wire). */
const owed = (kind, body) => (kind === "look_uploads" ? { chrome_id: body.chrome_id, sha256: body.sha256 } : body);

/** What's wrong with the file's messages, as one line each: empty when every one verifies under the key it names and travels as signed. */
export async function problems(v) {
  const out = [];
  let keys;
  try {
    keys = { planque: await importPublic(v.planque_key), extension: await importPublic(v.extension_key) };
  } catch {
    return ["planque_key or extension_key isn't a public key"];
  }
  for (const kind of KINDS) {
    if (!Array.isArray(v[kind])) {
      out.push(`${kind}: missing`);
      continue;
    }
    for (const m of v[kind]) {
      const at = `${kind} "${m.name}"`;
      if (m.signing_bytes !== b64u(signingBytes(m.label, m.body))) out.push(`${at}: signing_bytes aren't the label, a zero byte and the body's JCS`);
      if (!(await verify(keys[signer(m)], m.label, m.body, m.sig))) out.push(`${at}: doesn't verify under the ${signer(m)} key`);
      if (!m.wire || typeof m.wire !== "object") {
        out.push(`${at}: no wire`);
        continue;
      }
      if (m.wire.sig !== m.sig) out.push(`${at}: the wire's sig isn't the message's`);
      if (!isDeepStrictEqual(carried(kind, m.wire), owed(kind, m.body))) out.push(`${at}: the wire doesn't carry the signed body`);
      if (kind === "look_uploads" && !(m.wire.image && m.wire.image.ct)) out.push(`${at}: the wire has no sealed image`);
    }
  }
  return out;
}

/**
 * The file signed again with new keys: each message's signing_bytes, sig and wire. A look's upload keeps its sealed image,
 * which can't be made here (chrome-look-seal.json), so one whose wire has no image or names another chrome_id or sha256
 * than its body is refused, and nothing is written.
 */
export async function signed(v) {
  for (const m of v.look_uploads || []) {
    if (!m.wire || !m.wire.image || !isDeepStrictEqual(carried("look_uploads", m.wire), owed("look_uploads", m.body))) {
      throw new Error(`look_uploads "${m.name}": its wire needs the sealed image and the body's chrome_id and sha256 before it's signed`);
    }
  }
  const keys = { planque: await newKeyPair(), extension: await newKeyPair() };
  const out = structuredClone(v);
  out.planque_key = b64u(await publicSPKI(keys.planque.publicKey));
  out.extension_key = b64u(await publicSPKI(keys.extension.publicKey));
  for (const kind of KINDS) {
    for (const m of out[kind]) {
      m.signing_bytes = b64u(signingBytes(m.label, m.body));
      m.sig = await sign(keys[signer(m)].privateKey, m.label, m.body);
      if (kind === "look_uploads") {
        m.wire = { ...m.wire, sig: m.sig };
        continue;
      }
      // As it travels: a step as {type: "step", step, sig}, an answer as {type, ...body, sig}.
      const type = (m.wire && m.wire.type) || WIRE[m.label];
      m.wire = type === "step" ? { type, step: m.body, sig: m.sig } : { type, ...m.body, sig: m.sig };
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const v = JSON.parse(readFileSync(FILE, "utf8"));
  if (process.argv.includes("--check")) {
    const bad = await problems(v);
    for (const line of bad) console.error(line);
    process.exit(bad.length ? 1 : 0);
  }
  let out;
  try {
    out = await signed(v);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
  console.log("signed " + KINDS.map((k) => out[k].length + " " + k).join(", ") + " with new keys");
}
