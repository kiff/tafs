// Signs vectors/chrome-relay.json again, with keys made for the purpose and thrown away (docs/chrome.md, "Steps"). Run it
// after adding a message to the file's `steps`, `results` or `hand_results` (its name, label and body): every message is
// signed again, so the whole file changes, and planque copies it byte for byte (internal/planque/testdata/chrome-relay.json).
// A step is planque's, signed with the planque key; a result and a hand-over's answer are the extension's. No private key is
// kept anywhere.
//
//   node chrome/scripts/relay-vector.mjs          writes vectors/chrome-relay.json
//   node chrome/scripts/relay-vector.mjs --check  fails when a signature in the file doesn't verify, writing nothing

import { readFileSync, writeFileSync } from "node:fs";
import { LABEL, b64u, newKeyPair, publicSPKI, sign, signingBytes, verify } from "../src/crypto.js";

const FILE = new URL("../../vectors/chrome-relay.json", import.meta.url);
const v = JSON.parse(readFileSync(FILE, "utf8"));
const kinds = ["steps", "results", "hand_results"];
/** A new message's wire type, by its label. */
const WIRE = { [LABEL.step]: "step", [LABEL.result]: "result", [LABEL.hand]: "hand_result" };

if (process.argv.includes("--check")) {
  let bad = 0;
  for (const kind of kinds) {
    for (const m of v[kind]) {
      const key = m.label === LABEL.step ? v.planque_key : v.extension_key;
      if (!(await verify(key, m.label, m.body, m.sig)) || m.signing_bytes !== b64u(signingBytes(m.label, m.body))) {
        console.error("doesn't verify: " + m.name);
        bad++;
      }
    }
  }
  process.exit(bad ? 1 : 0);
}

const planque = await newKeyPair();
const extension = await newKeyPair();
v.planque_key = b64u(await publicSPKI(planque.publicKey));
v.extension_key = b64u(await publicSPKI(extension.publicKey));
for (const kind of kinds) {
  for (const m of v[kind]) {
    const key = m.label === LABEL.step ? planque.privateKey : extension.privateKey;
    m.signing_bytes = b64u(signingBytes(m.label, m.body));
    m.sig = await sign(key, m.label, m.body);
    // As it travels: a step as {type: "step", step, sig}, an answer as {type, ...body, sig}.
    const type = (m.wire && m.wire.type) || WIRE[m.label];
    m.wire = type === "step" ? { type, step: m.body, sig: m.sig } : { type, ...m.body, sig: m.sig };
  }
}
writeFileSync(FILE, JSON.stringify(v, null, 1) + "\n");
console.log("signed " + kinds.map((k) => v[k].length + " " + k).join(", ") + " with new keys");
