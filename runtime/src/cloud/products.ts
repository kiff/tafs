/**
 * The products producer (contracts/taf-item.json, `products`): a taf's picks made into one item from planque's kept product
 * reads. Every shop fact (title, price, earlier price, seller, delivery, returns, picture) is taken from the read planque
 * kept, never from the taf's text; the taf gives only which reads, their order and its own lines (`checkPicks`). The `how`
 * line is tafs cloud's own, in the person's language (`commerce.picked_how`): "no shop pays to be picked" stays true only
 * while nothing pays us for a pick, so that line changes first if that ever changes, and it's the owner's call.
 *
 * A picture is never the shop's address in the item: each product with one gets a random thumb id, and the address stays
 * on the item's record for `GET /v1/thumbs/<id>` to fetch through KIFF.
 */
import { randomBytes } from "node:crypto";
import { display, type Pick, type Picks, productsPreviewProblems, type Refusal } from "./items.js";
import type { Lang } from "./words/index.js";

/** Money as planque types it: minor units in an ISO 4217 currency. */
export interface ReadMoney { minor: number; currency: string }

/** A product read as planque keeps it (`internal/planque/product.go`, `productRecord`), as tafs cloud reads it back. */
export interface ProductRead {
  id: string;
  /** The taf's KIFF agent and the run the read was made in: a pick is held to the same ones. */
  agent: string;
  run?: string;
  /** The page's final address after redirects, as the browser landed on it. */
  url: string;
  read_at: string;
  product: {
    name: string;
    image?: string;
    price?: ReadMoney;
    from?: boolean;
    was?: ReadMoney;
    seller?: string;
    delivery?: { rate?: ReadMoney; min_days?: number; max_days?: number };
    returns?: { window: "finite" | "unlimited" | "not_permitted"; days?: number; free?: boolean };
  };
}

/** What the picks are checked against: the taf and run the call came from, and the viewer's language. */
export interface PicksContext {
  agent: string;
  run?: string;
  lang: Lang;
  /** The `how` line in the person's language (`commerce.picked_how`), never the taf's. */
  how: string;
}

/** The preview the item serves, and each thumb id's picture address, kept on the record only. */
export interface BuiltProducts {
  preview: Record<string, unknown>;
  thumbs: Record<string, string>;
}

const money = (m: ReadMoney, lang: Lang) => {
  const value = { type: "money" as const, amount_minor: m.minor, currency: m.currency };
  return { value, display: display(value, lang, "UTC") };
};

/** A thumb id: random, url-safe, and nothing of the product or the shop in it. */
export const thumbId = () => `th_${randomBytes(12).toString("base64url")}`;

/** The shop's host, as the page's final address names it: what the card shows as the shop. */
function shopDomain(url: string): string | undefined {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname ? u.hostname.replace(/^www\./, "") : undefined;
  } catch {
    return undefined;
  }
}

/** A picture's address as KIFF fetches it: https, a host, no user info. Anything else gets no thumb. */
function pictureOf(image: string | undefined): string | undefined {
  if (!image) return;
  try {
    const u = new URL(image);
    return u.protocol === "https:" && u.hostname && !u.username && !u.password ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The products item's preview from the picks and the reads they name, or every problem at once. A read that's gone, or
 * that another taf or another run made, reads as not found, the same as one that never was. A read with no price, or on a
 * page that isn't https, can't be a card and is refused by its pick. `productsPreviewProblems` runs on what's built.
 */
export function buildProducts(picks: Picks, reads: ReadonlyMap<string, ProductRead>, ctx: PicksContext, newThumb = thumbId):
  { ok: BuiltProducts } | { refused: Refusal[] } {
  const refused: Refusal[] = [];
  const thumbs: Record<string, string> = {};
  const items = picks.picks.map((p: Pick, i) => {
    const path = `picks[${i}].read_id`;
    const r = reads.get(p.read_id);
    if (!r || r.id !== p.read_id || r.agent !== ctx.agent || (r.run ?? "") !== (ctx.run ?? "")) { refused.push({ path, reason: "not_found" }); return; }
    const domain = shopDomain(r.url);
    const pr = r.product;
    const price = pr.price;
    if (!price || !domain || !pr.name) { refused.push({ path, reason: "not_allowed" }); return; }
    const picture = pictureOf(pr.image);
    let thumb: { src: string; alt: string } | undefined;
    if (picture) {
      const id = newThumb();
      thumbs[id] = picture;
      thumb = { src: `/v1/thumbs/${id}`, alt: pr.name };
    }
    const d = pr.delivery;
    const delivery = d && (d.rate || d.min_days !== undefined || d.max_days !== undefined)
      ? { ...(d.rate ? { rate: money(d.rate, ctx.lang) } : {}), ...(d.min_days !== undefined ? { min_days: d.min_days } : {}),
          ...(d.max_days !== undefined ? { max_days: d.max_days } : {}), by: "them" as const }
      : undefined;
    const rt = pr.returns;
    const returns = rt ? { window: rt.window, ...(rt.window === "finite" && rt.days ? { days: rt.days } : {}), ...(rt.free ? { free: true as const } : {}), by: "them" as const } : undefined;
    return {
      product: r.id,
      ...(p.rank !== undefined ? { rank: p.rank } : { late: true as const }),
      title: { text: pr.name, by: "them" as const },
      ...(thumb ? { thumb } : {}),
      price: { ...money(price, ctx.lang), ...(pr.from ? { from: true as const } : {}) },
      ...(pr.was && pr.was.currency === price.currency && pr.was.minor > price.minor ? { was: { ...money(pr.was, ctx.lang), by: "them" as const } } : {}),
      shop_domain: domain,
      open: { route: "product" as const, id: r.id },
      ...(pr.seller ? { seller: { text: pr.seller, by: "them" as const } } : {}),
      ...(delivery ? { delivery } : {}),
      ...(returns ? { returns } : {}),
      ...(p.reason ? { reason: { text: p.reason, by: "taf" as const } } : {}),
      ...(p.trade_off ? { trade_off: { text: p.trade_off, by: "taf" as const } } : {}),
    };
  });
  if (refused.length) return { refused };
  const built = items as NonNullable<(typeof items)[number]>[];
  const preview = {
    type: "products", by: "tafs", how: { text: ctx.how, by: "tafs" }, items: built,
    ...(picks.left_out ? { left_out: { text: picks.left_out, by: "taf" } } : {}),
  };
  const problems = productsPreviewProblems(preview as Parameters<typeof productsPreviewProblems>[0]);
  if (problems.length) return { refused: problems.map((path) => ({ path, reason: "bad_value" as const })) };
  return { ok: { preview, thumbs } };
}
