import { type AttributeValue, ConditionalCheckFailedException, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { isIP } from "node:net";
import { errorKind } from "./logsafe.js";

/**
 * The record of each signed-in use of tafs that comes from Brazil (Marco Civil da Internet, articles 5 VIII and 15): who, the
 * hour's first time in UTC, the address and port, and which service. Kept six calendar months, apart from everything else,
 * and read by nobody here: this writes, and nothing in tafs cloud can read it back. No address or port is ever logged.
 */
export const ACCESS_KEPT_DAYS = 184;
const EDGE = "tafs";
/** The countries whose law asks for the record: an address elsewhere isn't kept, since nothing asks for it. */
const ASKED_IN: ReadonlySet<string> = new Set(["BR"]);
/** The most a write holds its person's call up. */
const WRITE_MS = 1_000;
/** The rows this copy knows to be written, at most: the oldest go first, and each hour begins anew. */
const KNOWN_MAX = 10_000;

/** One item of the table. A gap (`gap#…`) says that a row couldn't be written at that second, and names nobody: one a second, whoever calls. */
export interface AccessItem { pk: string; sk: string; edge: string; ttl: number; person?: string; at?: string; ip?: string; port?: number }

export interface AccessStore {
  /** Puts an item that isn't there yet, and never over one that is: `there` when it was. */
  put(item: AccessItem): Promise<"kept" | "there">;
  now?: () => Date;
}

/** Where a call came from, and whether it's told that the front door said so (`told`): if not, anybody may have written it. */
export interface CameFrom { country: string; address: string; told: boolean }
export type AccessRecords = (who: { account: string; person: string }, from: CameFrom) => Promise<void>;

/** `<ip>:<port>`, as CloudFront-Viewer-Address has it, an IPv6 address without brackets. Undefined for anything else. */
function addressOf(said: string): { ip: string; port: number } | undefined {
  const at = said.lastIndexOf(":"), ip = said.slice(0, at), port = said.slice(at + 1);
  return at > 0 && isIP(ip) && /^[0-9]{1,5}$/.test(port) && +port >= 1 && +port <= 65535 ? { ip, port: +port } : undefined;
}

const within = <T>(p: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(Object.assign(new Error("timeout"), { name: "TimeoutError" })), WRITE_MS); })]).finally(() => clearTimeout(timer));
};

/**
 * Writes the record. A row's key is its account, hour, person, address and port, so the table holds one of each however many
 * copies of tafs cloud ask, and the first time stands. It never fails its caller: a row that couldn't be written is said in the
 * log by its kind alone, leaves a gap that names nobody, and is tried again at the person's next call.
 */
export function accessRecords(store: AccessStore, knownMax = KNOWN_MAX): AccessRecords {
  const known = new Set<string>();
  let hour = "", gap = "", unsaid = "";
  return async (who, from) => {
    const at = `${(store.now?.() ?? new Date()).toISOString().slice(0, 19)}Z`;
    // The front door passes a call on and leaves out where it came from: with no country nothing would be kept of anybody, and
    // it would look like an hour with nobody from there. Said by the header's name, once an hour.
    const missing = from.told ? [...(from.country ? [] : ["cloudfront-viewer-country"]), ...(from.address ? [] : ["cloudfront-viewer-address"])] : [];
    if (missing.length > 0 && unsaid !== `${at.slice(0, 13)} ${missing}`) {
      unsaid = `${at.slice(0, 13)} ${missing}`;
      console.error(JSON.stringify({ event: "front_door_left_out", edge: EDGE, headers: missing }));
    }
    if (!ASKED_IN.has(from.country)) return;
    const ttl = Date.parse(at) / 1000 + ACCESS_KEPT_DAYS * 86400;
    let error = from.told ? "address_unread" : "front_door_unread";
    const read = from.told ? addressOf(from.address) : undefined;
    if (read) {
      const pk = `acct#${who.account}`, sk = `${at.slice(0, 13)}#${who.person}#${EDGE}#${read.ip}:${read.port}`;
      if (hour !== at.slice(0, 13)) { hour = at.slice(0, 13); known.clear(); }
      const key = `${pk}|${sk}`;
      if (known.has(key)) return;
      try {
        await within(store.put({ pk, sk, person: who.person, at, ip: read.ip, port: read.port, edge: EDGE, ttl }));
        if (known.size >= knownMax) known.delete(known.values().next().value!);
        known.add(key);
        return;
      } catch (err) { error = errorKind(err); }
    }
    console.error(JSON.stringify({ event: "access_record_failed", edge: EDGE, error }));
    if (gap === at) return;
    try {
      await within(store.put({ pk: `gap#${EDGE}`, sk: at, edge: EDGE, ttl }));
      gap = at;
    } catch (err) { console.error(JSON.stringify({ event: "access_gap_failed", edge: EDGE, error: errorKind(err) })); }
  };
}

/**
 * The records' own table. Its function may put and do nothing else there, so each put says itself that it's never over an item
 * that stands, and asks for none back.
 */
export function accessTable(table: string, send: (put: PutItemCommand) => Promise<unknown>): AccessStore {
  return {
    async put(item) {
      const Item: Record<string, AttributeValue> = Object.fromEntries(Object.entries(item).flatMap(([k, v]) => (v === undefined ? [] : [[k, typeof v === "number" ? { N: String(v) } : { S: v }]])));
      try {
        await send(new PutItemCommand({ TableName: table, Item, ConditionExpression: "attribute_not_exists(pk)", ReturnValues: "NONE", ReturnValuesOnConditionCheckFailure: "NONE" }));
        return "kept";
      } catch (err) {
        if (err instanceof ConditionalCheckFailedException) return "there";
        throw err;
      }
    },
  };
}
