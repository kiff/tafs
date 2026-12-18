// The KIFF session this browser holds once its phone approved the pairing (docs/web.md, "The session"), and the watch that
// ends it on KIFF's first refusal of a read: signed out elsewhere, removed from the account, or expired. As the macOS 12
// app's `SessionWatch`: only a read counts, and only a refusal of the session in use.

export function sessionWatch({ store, onEnded }) {
  let current = null;
  return {
    async load() {
      current = (await store.get("session")) ?? null;
      return current;
    },
    get: () => current,
    async keep(session) {
      current = session;
      await store.set("session", session);
    },
    async forget() {
      current = null;
      await store.forget("session");
    },
    /** A read answered `status` for `token`: a 401 for the session in use ends it, once. Anything else changes nothing. */
    async read(status, token) {
      if (status !== 401 || !current || current.token !== token) return false;
      await this.forget();
      onEnded?.();
      return true;
    },
  };
}
