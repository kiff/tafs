// This build's settings. planque's step key is pinned here, one per environment: a new key ships as a new build, and
// planque accepts only released builds (their manifest hashes). The production key is pinned (planque's public step key). The relay is the WebSocket API's own
// domain (`relay.planque.kiff.dev`, no path: the domain maps onto stage `v1`).

export const ENVIRONMENTS = Object.freeze({
  production: {
    api: "https://planque.kiff.dev",
    relay: "wss://relay.planque.kiff.dev", // the WebSocket API's own domain, mapped onto its stage: no path
    // The picture kept of each act (docs/chrome.md, "Screenshots of a run's acts"): planque stores them and the Privacy page
    // says so. A build with it on or off is a new build: planque reads which from its builds list.
    screenshots: true,
    // The look (docs/chrome.md, "The look"): a picture of the page, taken only when planque's step asks for one after a read, for
    // the taf's model to see once. A build with it on or off is a new build, as above.
    look: true,
    // The full scope (docs/chrome.md, "The full scope"): this build runs a grant with no site list inside its fence, the
    // worker's own requests, the page's address rules and the sign-in hold over every site its tabs went to all in place.
    // Nothing in the build reads it: store/package.py prints it as the builds-list mark "full", and planque runs a full-scope
    // grant's steps only on a Chrome whose build carries that mark. A build from before the fence was whole never does.
    full: true,
    // The sealed fill (docs/chrome.md, "What the extension does with one"): a saved sign-in the phone seals to this Chrome, opened here and typed into
    // its field, never seen by the taf. Off until the phone, planque and the Privacy page are ready; a build with it on is a new build.
    sealedFill: false,
    planqueKey: "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAExS_lxBTwDdO8wf8ksu6kkIF8r3Z-Vp3tWZUKjlBjQezW0BhCCW_0tkGqRewu0qBL8KDggls0cjFF-NDcnAjH7g", // planque's tafs-chrome step key (SPKI, base64url): a public key
  },
});

export const ENV = "production";

export function config() {
  const env = ENVIRONMENTS[ENV];
  const manifest = globalThis.chrome && chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest() : { version: "0.0.0" };
  return {
    api: env.api,
    relayURL: env.relay,
    planqueKey: env.planqueKey,
    screenshots: env.screenshots === true,
    look: env.look === true,
    sealedFill: env.sealedFill === true,
    version: manifest.version,
  };
}
