import { MIN_KEY_LENGTH } from "./planque-pictures.js";
import type { ProductRead, ReadMoney } from "./products.js";

/**
 * tafs cloud's read of one product read planque kept (planque `GET /v1/accounts/{tenant}/products/{read_id}`), for the
 * products item: the shop's own facts, never the taf's text. It goes with tafs cloud's own key (its secret's part
 * `tafs_products`), which opens this one route and nothing else, and only ever for the account of the session or permit
 * tafs cloud is answering. planque answers the same 404 for a read that's gone, expired or another account's; a redirect,
 * a key it refuses, or an answer that isn't the shape below reads as unavailable, never as a product.
 */

/** A read_id as planque makes one. */
export const READ_ID = /^prd_[A-Za-z0-9]{1,64}$/;
/** A tenant as planque names one in the path. */
const TENANT = /^[A-Za-z0-9_-]{1,128}$/;
/** The longest answer taken: one product's facts. */
export const PRODUCT_ANSWER_MAX = 64 * 1024;
/** How long one read may take. */
export const PRODUCT_READ_MS = 5_000;

export type ProductReadResult = { ok: ProductRead } | { gone: true } | { unavailable: "no_key" | "no_answer" | "refused" | "not_json" | "shape" };

/** The key the part holds: one token of at least MIN_KEY_LENGTH characters, or none (a list is planque's side, not ours). */
export function productsKey(raw: string | undefined): string | undefined {
  const k = raw?.trim();
  return k && k.length >= MIN_KEY_LENGTH && /^[A-Za-z0-9_\-.~+/=]+$/.test(k) ? k : undefined;
}

const str = (v: unknown, max = 2048): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const int = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

function money(v: unknown): ReadMoney | undefined {
  const m = v as { minor?: unknown; currency?: unknown } | null;
  return m && typeof m === "object" && int(m.minor, 0, Number.MAX_SAFE_INTEGER) && typeof m.currency === "string" && /^[A-Z]{3}$/.test(m.currency)
    ? { minor: m.minor, currency: m.currency } : undefined;
}

/**
 * planque's answer as a ProductRead, or undefined for anything else. Only the fields the card draws are taken, each
 * checked; an optional fact in the wrong shape is left out (the builder checks ranges again), a required one fails the read.
 */
export function productReadOf(v: unknown, readId: string): ProductRead | undefined {
  const a = v as Record<string, unknown> | null;
  if (!a || typeof a !== "object" || Array.isArray(a)) return undefined;
  if (a.read_id !== readId || !str(a.agent, 256) || !str(a.url) || !str(a.read_at, 64) || (a.run !== undefined && !str(a.run, 256))) return undefined;
  const p = a.product as Record<string, unknown> | null;
  if (!p || typeof p !== "object" || Array.isArray(p) || !str(p.name, 4096)) return undefined;
  const d = p.delivery as Record<string, unknown> | null | undefined;
  const r = p.returns as Record<string, unknown> | null | undefined;
  const price = money(p.price), was = money(p.was), rate = d && typeof d === "object" ? money(d.rate) : undefined;
  const delivery = d && typeof d === "object" ? {
    ...(rate ? { rate } : {}),
    ...(int(d.min_days, 0, 10_000) ? { min_days: d.min_days } : {}),
    ...(int(d.max_days, 0, 10_000) ? { max_days: d.max_days } : {}),
  } : undefined;
  const windows = ["finite", "unlimited", "not_permitted"] as const;
  const returns = r && typeof r === "object" && windows.includes(r.window as (typeof windows)[number]) ? {
    window: r.window as (typeof windows)[number],
    ...(int(r.days, 0, 10_000) ? { days: r.days } : {}),
    ...(r.free === true ? { free: true } : {}),
  } : undefined;
  return {
    id: readId, agent: a.agent, ...(a.run !== undefined ? { run: a.run as string } : {}), url: a.url, read_at: a.read_at,
    product: {
      name: p.name,
      ...(str(p.image) ? { image: p.image } : {}),
      ...(price ? { price } : {}),
      ...(p.from === true ? { from: true } : {}),
      ...(was ? { was } : {}),
      ...(str(p.seller, 4096) ? { seller: p.seller } : {}),
      ...(delivery && Object.keys(delivery).length ? { delivery } : {}),
      ...(returns ? { returns } : {}),
    },
  };
}

/**
 * Reads [readId] for [tenant] from planque at [base] with [key]. Follows no redirect, so the key never goes where an
 * answer points; takes at most PRODUCT_ANSWER_MAX bytes and PRODUCT_READ_MS.
 */
export async function readProduct(base: string, key: string | undefined, tenant: string, readId: string, net: typeof fetch = fetch): Promise<ProductReadResult> {
  if (!key) return { unavailable: "no_key" };
  if (!TENANT.test(tenant) || !READ_ID.test(readId)) return { gone: true };
  const url = `${base.replace(/\/$/, "")}/v1/accounts/${encodeURIComponent(tenant)}/products/${encodeURIComponent(readId)}`;
  let res: Response;
  try {
    res = await net(url, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(PRODUCT_READ_MS) });
  } catch {
    return { unavailable: "no_answer" };
  }
  if (res.status === 404) return { gone: true };
  if (res.type === "opaqueredirect" || res.status !== 200) return { unavailable: "refused" };
  // Read as it comes and stop past PRODUCT_ANSWER_MAX: a longer answer is never held whole.
  let text: string;
  try {
    const capped = await readCapped(res, PRODUCT_ANSWER_MAX);
    if (capped === undefined) return { unavailable: "shape" };
    text = capped;
  } catch {
    return { unavailable: "no_answer" };
  }
  let body: unknown;
  try { body = JSON.parse(text); } catch { return { unavailable: "not_json" }; }
  const read = productReadOf(body, readId);
  return read ? { ok: read } : { unavailable: "shape" };
}

/** The body as text, read chunk by chunk; undefined once it passes [max] bytes, and the rest is never read. */
async function readCapped(res: Response, max: number): Promise<string | undefined> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return new TextDecoder().decode(all);
}
