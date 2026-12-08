/**
 * What of an error a log line may hold: never its words. An error's message
 * can quote what passed through the code that threw it: a chat message, a
 * mail, a vendor's answer, a person's data. So a log line says what the
 * error is from fields that are identifiers by nature: each error's name,
 * along its `cause` chain and an AggregateError's errors; a numeric `status`
 * (tafs cloud's, KIFF's and kiff/agents' errors); a typed `code` (kiff/agents'
 * and KIFF's codes, Node's `ECONNRESET`); and an AWS SDK error's HTTP
 * status. Only identifier characters pass, and the whole is bounded.
 * `logsafe.test.ts` reads every log call in this folder for anything else.
 */
export function errorKind(err: unknown): string {
  const parts: string[] = [];
  const add = (p: string) => {
    const c = clean(p);
    if (c && !parts.includes(c)) parts.push(c);
  };
  const walk = (e: unknown, depth: number) => {
    if (depth > 8 || e === undefined || e === null) return;
    if (typeof e !== "object") { add(typeof e); return; }
    const o = e as { name?: unknown; status?: unknown; code?: unknown; cause?: unknown; errors?: unknown; $metadata?: { httpStatusCode?: unknown } };
    // A subclass that keeps Error's name is named by its class (NoRevision, AgentsError). A name is taken only
    // when it's an identifier already: a plain object's `name` can be any text (a parsed vendor body).
    const own = typeof o.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(o.name) && o.name !== "Error" ? o.name : "";
    const name = own || (e.constructor?.name ?? "object");
    add(name);
    if (typeof o.status === "number") add(`status=${o.status}`);
    if (typeof o.$metadata?.httpStatusCode === "number") add(`http=${o.$metadata.httpStatusCode}`);
    if (typeof o.code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(o.code)) add(`code=${o.code}`);
    else if (typeof o.code === "number") add(`code=${o.code}`);
    if (Array.isArray(o.errors)) for (const x of o.errors.slice(0, 4)) walk(x, depth + 1);
    walk(o.cause, depth + 1);
  };
  walk(err, 0);
  return (parts.join(" ") || "none").slice(0, MAX_KIND);
}

/** The most errorKind says, in characters. */
export const MAX_KIND = 200;

/** Only what an identifier, a status or a code is made of, at most 60 of it. */
function clean(s: string): string {
  return s.replace(/[^A-Za-z0-9_.=:-]/g, "").slice(0, 60);
}
