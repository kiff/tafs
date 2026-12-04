#!/usr/bin/env python3
"""
Sets tafs' prices on Google Play from the reviewed table (android/play/prices.json), as exact amounts, and reads each one
back (docs/android-app.md, "Prices on Play").

Play Console charms every price it saves (US $9.95 became $9.99, France €21.80 became €21.99), and tafs' prices never
end in .99. Play's Developer API takes a price as an exact amount (Money: units and nanos), so this sets each cell through
it. It never calls Play's region price conversion (which charms) or its price migration (which moves existing subscribers): a new price is
for new subscribers and new buyers only, and a subscriber keeps the price they pay.

  play_prices.py               dry run: reads each product, prints each cell's price today and the one the table sets
  play_prices.py --apply       sets the table's cells, then reads each product again and fails on any cell that doesn't
                               read back exactly as the table says (a charm included)
  play_prices.py --plan FILE   reads every product in bands.json and writes, to FILE, the table that would move each
                               band's countries to the band's new price; writes nothing to Play. The table is then
                               reviewed as prices.json in a pull request before any run applies it.

The plan keeps each country's place in its band: a country's new price is its price on Play today times (the band's new
price / the band's base country's price on Play today). The base country is the first of the band's countries (bands.json)
that Play prices in the band's currency: France for A-EU, the United States for A. The result is rounded down, to whole
units for a currency without cents or a whole price of 100 or more, else to the cent, and a price ending in .99 goes one
cent lower (the nearest price below that doesn't end in .99). An unchanged cell isn't in the table.

A table row is a subscription's base plan in one country or a one-time product's purchase option in one country:
  {"product": "bot.tafs.solo.monthly", "base_plan": "monthly", "region": "FR", "currency": "EUR", "price": "12.45"}
  {"product": "bot.tafs.credits.500", "region": "FR", "currency": "EUR", "price": "11.70"}
  (a one-time product's "purchase_option" may be left out when it has only one)

Only the table's cells change. Every other country, base plan and purchase option is written back exactly as Play gave it.
A cell the product doesn't already have, a currency other than the one Play holds for that country, a price that isn't a
plain amount above zero, or one ending in .99 is refused before anything is written. Prices on Play are public, so the
cells are printed: product, base plan or purchase option, country, before, table, read back. Never a token.

The token is the short-lived one from Google's workload identity federation (`google-github-actions/auth`), passed in
PLAY_ACCESS_TOKEN, as play_status.py's. Standard library only: every call to Play is here, in the open.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from decimal import ROUND_FLOOR, Decimal, InvalidOperation

PACKAGE = "dev.kiff.tafs"
API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + PACKAGE
TABLE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prices.json")
BANDS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bands.json")
# Currencies without cents (ISO 4217's exponent 0): a price there is whole.
WHOLE = {"BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"}
# Play's ids: a product, a base plan, a purchase option. A country is two capital letters, a currency three.
ID = r"[a-z0-9][a-z0-9._-]{0,62}"
REGION = re.compile(r"^[A-Z]{2}$")
CURRENCY = re.compile(r"^[A-Z]{3}$")
# The only calls this script makes, by their exact shape: read a subscription or a one-time product, and write one back.
# Play's paths for a one-time product differ by case: it's read at oneTimeProducts/{id} and written at onetimeproducts/{id}
# (Play's API discovery document). A read at the lower-case path answered 404 for packs Play has, so the plan said "not on
# Play yet" for them.
ALLOWED = (("GET", re.compile(rf"^/subscriptions/{ID}$")), ("PATCH", re.compile(rf"^/subscriptions/{ID}\?")),
           ("GET", re.compile(rf"^/oneTimeProducts/{ID}$")), ("PATCH", re.compile(rf"^/onetimeproducts/{ID}\?")))
# The version of Play's list of countries a subscription is written under (Play's "regionsVersion"). A subscription's read
# names none, so it's written under the version the run's one-time products carry (the app's current one: Play read
# "2026/01" for the packs on 4 Dec), or PLAY_REGIONS_VERSION when set. A fixed "2022/02" made Play refuse the write, since
# its prices today follow the newer list (Argentina in ARS, where 2022/02 expects USD). A one-time product is written back
# under its own version.
SUBSCRIPTION_REGIONS = os.environ.get("PLAY_REGIONS_VERSION", "")


def product_url(kind_subscription: bool, product: str, write: bool = False) -> str:
    """Where Play reads or writes a product: a one-time product's read and write paths differ by case (ALLOWED)."""
    if kind_subscription:
        return f"{API}/subscriptions/{product}"
    return f"{API}/{'onetimeproducts' if write else 'oneTimeProducts'}/{product}"


class NotOnPlay(Exception):
    """A product Play doesn't have (yet): the plan says so and plans nothing for it."""


def call(method: str, url: str, token: str, body=None, missing_ok: bool = False) -> dict:
    path = url.replace(API, "")
    if not any(method == m and shape.match(path) for m, shape in ALLOWED):
        sys.exit(f"play_prices.py makes only its four calls; refused {method} {path.split('?')[0]}")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"Authorization": f"Bearer {token}", **({"Content-Type": "application/json"} if data is not None else {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        if missing_ok and method == "GET" and e.code == 404:
            raise NotOnPlay(path.rsplit("/", 1)[-1]) from None
        # The log is public: the step, the product and Play's status code, never the token. Play's own words say why it
        # refused a write (a region version, a price out of range), and they hold no secret, so a write's are printed.
        product = path.split("?")[0].rsplit("/", 1)[-1]
        why = ""
        if method == "PATCH":
            try:
                why = ": " + json.loads(e.read().decode()).get("error", {}).get("message", "")[:300]
            except Exception:  # noqa: BLE001 - Play's body is only a reason, never needed
                why = ""
        sys.exit(f"Play answered {e.code} while {'reading' if method == 'GET' else 'writing'} {product}{why}")


def amount(price: str) -> Decimal:
    """The table's price as an exact amount: a plain decimal above zero with at most 2 places, never one ending in .99."""
    if not isinstance(price, str) or not re.fullmatch(r"[0-9]+(\.[0-9]{1,2})?", price):
        raise ValueError(f"price {price!r} isn't a plain amount like \"12.45\"")
    d = Decimal(price)
    if d <= 0:
        raise ValueError(f"price {price} isn't above zero")
    if d.quantize(Decimal("0.01")) % 1 == Decimal("0.99"):
        raise ValueError(f"price {price} ends in .99, and no tafs price does")
    return d


def money(currency: str, d: Decimal) -> dict:
    """Play's Money for an exact amount: whole units and nanos."""
    units = int(d)
    return {"currencyCode": currency, "units": str(units), "nanos": int((d - units) * 1_000_000_000)}


def read_money(m) -> tuple:
    """(currency, exact amount) from Play's Money, or (None, None) if there's none."""
    if not isinstance(m, dict) or "currencyCode" not in m:
        return None, None
    try:
        return m["currencyCode"], Decimal(str(m.get("units") or "0")) + Decimal(int(m.get("nanos") or 0)) / Decimal(1_000_000_000)
    except (InvalidOperation, ValueError, TypeError):
        return m.get("currencyCode"), None


def load(path: str = TABLE) -> list:
    """The table's rows, each checked before anything is read or written. Two rows for one cell are refused."""
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)
    if not isinstance(rows, list) or not rows:
        raise ValueError("the table is empty")
    seen = set()
    for i, r in enumerate(rows):
        where = f"row {i + 1}"
        if not isinstance(r, dict):
            raise ValueError(f"{where} isn't an object")
        extra = set(r) - {"product", "base_plan", "purchase_option", "region", "currency", "price"}
        if extra:
            raise ValueError(f"{where} has unknown fields: {', '.join(sorted(extra))}")
        if not re.fullmatch(ID, str(r.get("product", ""))):
            raise ValueError(f"{where}: product {r.get('product')!r}")
        for k in ("base_plan", "purchase_option"):
            if k in r and not re.fullmatch(ID, str(r[k])):
                raise ValueError(f"{where}: {k} {r[k]!r}")
        if "base_plan" in r and "purchase_option" in r:
            raise ValueError(f"{where} names both a base plan and a purchase option")
        if not REGION.match(str(r.get("region", ""))) or not CURRENCY.match(str(r.get("currency", ""))):
            raise ValueError(f"{where}: region {r.get('region')!r} or currency {r.get('currency')!r}")
        try:
            d = amount(r.get("price"))
        except ValueError as e:
            raise ValueError(f"{where}: {e}") from None
        if bad_ending(r["currency"], d):
            raise ValueError(f"{where}: {r['price']} {r['currency']} ends in 98 or 99, and no tafs price does")
        key = (r["product"], r.get("base_plan") or r.get("purchase_option") or "", r["region"])
        if key in seen:
            raise ValueError(f"{where} sets {'/'.join(key)} a second time")
        seen.add(key)
    return rows


def subscription_cells(sub: dict, rows: list) -> list:
    """Each row's cell in the subscription as Play gave it: (row, the regional config it sets). Refuses a cell it hasn't."""
    out = []
    plans = {b.get("basePlanId"): b for b in sub.get("basePlans") or [] if isinstance(b, dict)}
    for r in rows:
        plan = plans.get(r.get("base_plan"))
        if plan is None:
            raise ValueError(f"{r['product']} has no base plan {r.get('base_plan')!r}")
        cell = next((c for c in plan.get("regionalConfigs") or [] if c.get("regionCode") == r["region"]), None)
        if cell is None:
            raise ValueError(f"{r['product']}/{r['base_plan']} isn't offered in {r['region']}: this sets prices, never adds a country")
        out.append((r, cell))
    return out


def one_time_cells(product: dict, rows: list) -> list:
    """Each row's cell in the one-time product as Play gave it. Without a purchase option, the product must have one only."""
    out = []
    options = [o for o in product.get("purchaseOptions") or [] if isinstance(o, dict)]
    for r in rows:
        if "purchase_option" in r:
            option = next((o for o in options if o.get("purchaseOptionId") == r["purchase_option"]), None)
        else:
            option = options[0] if len(options) == 1 else None
        if option is None:
            raise ValueError(f"{r['product']}: name its purchase option ({len(options)} on Play)" if "purchase_option" not in r
                             else f"{r['product']} has no purchase option {r['purchase_option']!r}")
        cell = next((c for c in option.get("regionalPricingAndAvailabilityConfigs") or [] if c.get("regionCode") == r["region"]), None)
        if cell is None:
            raise ValueError(f"{r['product']} has no price in {r['region']}: this sets prices, never adds a country")
        out.append((r, cell))
    return out


def check_currency(cells: list) -> None:
    """A row's currency is the one Play holds for that country: a row can never change a country's currency."""
    for r, cell in cells:
        have, _ = read_money(cell.get("price"))
        if have != r["currency"]:
            raise ValueError(f"{r['product']} in {r['region']} is priced in {have} on Play, the table says {r['currency']}")


def set_cells(cells: list) -> None:
    """Writes each row's exact price into its cell, in place. Availability and everything else stays as Play gave it."""
    for r, cell in cells:
        cell["price"] = money(r["currency"], amount(r["price"]))


def report(cells: list, before: dict, after=None) -> list:
    """One line per cell: product, base plan or option, country, before → table (→ read back)."""
    lines = []
    for r, _ in cells:
        key = (r["product"], r.get("base_plan") or r.get("purchase_option") or "", r["region"])
        cur, was = before[key]
        line = f"{r['product']} · {key[1] or 'its option'} · {r['region']} · {was} {cur} → {amount(r['price'])} {r['currency']}"
        if after is not None:
            got_cur, got = after.get(key, (None, None))
            ok = got_cur == r["currency"] and got is not None and got == amount(r["price"])
            line += f" · read back {got} {got_cur} · {'ok' if ok else 'MISMATCH'}"
        lines.append(line)
    return lines


def prices(cells: list) -> dict:
    return {(r["product"], r.get("base_plan") or r.get("purchase_option") or "", r["region"]): read_money(cell.get("price")) for r, cell in cells}


def by_product(rows: list) -> dict:
    out = {}
    for r in rows:
        out.setdefault(r["product"], []).append(r)
    return out


def run(token: str, rows: list, apply: bool) -> tuple:
    """
    Every product read and every row checked first, so a refusal writes nothing at all. With apply, then each product is
    written and read back in the table's order, stopping at the first that doesn't read back right: a charmed price stops
    the run before any other product is touched. Returns (lines, whether every cell written read back right).
    """
    planned = []
    for product, rs in by_product(rows).items():
        subscription = all("base_plan" in r for r in rs)
        if not subscription and any("base_plan" in r for r in rs):
            raise ValueError(f"{product}: rows mix base plans and purchase options")
        url = product_url(subscription, product)
        got = call("GET", url, token)
        pick = subscription_cells if subscription else one_time_cells
        cells = pick(got, rs)
        check_currency(cells)
        if subscription:
            query = {"updateMask": "basePlans", "regionsVersion.version": None}
        else:
            version = (got.get("regionsVersion") or {}).get("version")
            if not version:
                raise ValueError(f"{product}: Play gave no regions version to write it back under")
            query = {"updateMask": "purchaseOptions", "regionsVersion.version": version}
        planned.append((url, product_url(subscription, product, write=True), got, rs, pick, cells, prices(cells), query))
    # A subscription is written under the newest version the run's one-time products carry, or PLAY_REGIONS_VERSION; with
    # neither, nothing is written (a subscription-only table names the version to use).
    versions = sorted({q["regionsVersion.version"] for *_, q in planned if q["updateMask"] == "purchaseOptions"})
    sub_version = SUBSCRIPTION_REGIONS or (versions[-1] if versions else "")
    for *_, q in planned:
        if apply and q["updateMask"] == "basePlans":
            if not sub_version:
                raise ValueError("no regions version to write a subscription under: no one-time product in the table names one, "
                                 "and PLAY_REGIONS_VERSION isn't set")
            q["regionsVersion.version"] = sub_version
    lines = []
    if not apply:
        for _, _, _, _, _, cells, before, _ in planned:
            lines += report(cells, before)
        return lines, True
    for url, write, got, rs, pick, cells, before, query in planned:
        set_cells(cells)
        call("PATCH", f"{write}?{urllib.parse.urlencode(query)}", token, body=got)
        out = report(cells, before, prices(pick(call("GET", url, token), rs)))
        lines += out
        if not all(line.endswith("· ok") for line in out):
            return lines, False
    return lines, True


def round_down(x: Decimal, currency: str, today: Decimal) -> Decimal:
    """x rounded down: whole for a currency without cents or a whole price today of 100 or more, else to the cent; a 98 or
    99 ending becomes 95 (bad_ending, to_95)."""
    whole = currency in WHOLE or (today == today.to_integral_value() and today >= 100)
    q = x.quantize(Decimal(1) if whole else Decimal("0.01"), rounding=ROUND_FLOOR)
    return to_95(q) if bad_ending(currency, q) else q


def cells_of(kind: str, got: dict) -> tuple:
    """(the base plan or purchase option, {country: (currency, amount)}) for a product with exactly one of them."""
    if kind == "subscription":
        plans = [b for b in got.get("basePlans") or [] if isinstance(b, dict)]
        if len(plans) != 1:
            raise ValueError(f"{len(plans)} base plans on Play, the plan needs one")
        where, configs = plans[0].get("basePlanId"), plans[0].get("regionalConfigs") or []
    else:
        options = [o for o in got.get("purchaseOptions") or [] if isinstance(o, dict)]
        if len(options) != 1:
            raise ValueError(f"{len(options)} purchase options on Play, the plan needs one")
        where, configs = options[0].get("purchaseOptionId"), options[0].get("regionalPricingAndAvailabilityConfigs") or []
    return where, {c.get("regionCode"): read_money(c.get("price")) for c in configs if isinstance(c, dict)}


def states(kind: str, product: str, got: dict) -> list:
    """A one-time product's purchase options as Play holds them: each one's state and how many countries it's priced in."""
    if kind == "subscription":
        return []
    # The product's shape, for a pack made in its likeness: field names and language codes only, never a listing's text.
    listings = sorted(l.get("languageCode", "?") for l in got.get("listings") or [] if isinstance(l, dict))
    out = [f"{product}: regions version {(got.get('regionsVersion') or {}).get('version')}, listings in {', '.join(listings) or 'none'}, "
           f"fields {', '.join(sorted(k for k in got if k not in ('listings', 'purchaseOptions')))}"]
    options = [o for o in got.get("purchaseOptions") or [] if isinstance(o, dict)]
    for o in options:
        priced = sum(1 for c in o.get("regionalPricingAndAvailabilityConfigs") or [] if isinstance(c, dict) and c.get("price"))
        kind_of = ", ".join(f"{k} {sorted(v) if isinstance(v, dict) else v}" for k, v in sorted(o.items())
                            if k not in ("purchaseOptionId", "state", "regionalPricingAndAvailabilityConfigs"))
        out.append(f"{product}: purchase option {o.get('purchaseOptionId')} {o.get('state') or 'STATE_UNSPECIFIED'}, "
                   f"priced in {priced} countries; {kind_of or 'no other fields'}")
    return out if options else out + [f"{product}: no purchase option on Play"]


def plan(token: str, bands: dict) -> tuple:
    """(the table's rows, notes): every band's countries moved to the band's new price, from Play's prices today."""
    rows, notes = [], []
    for product, spec in bands["products"].items():
        kind = spec["kind"]
        try:
            got = call("GET", product_url(kind == "subscription", product), token, missing_ok=True)
            notes += states(kind, product, got)
            where, cells = cells_of(kind, got)
        except NotOnPlay:
            notes.append(f"{product}: not on Play yet, nothing planned")
            continue
        except ValueError as e:
            notes.append(f"{product}: {e}, nothing planned")
            continue
        for band, b in bands["bands"].items():
            new = amount(spec["prices"][band])
            base = next((c for c in b["countries"] if cells.get(c, (None, None))[0] == b["currency"] and cells[c][1]), None)
            if base is None:
                notes.append(f"{product} · {band}: no country Play prices in {b['currency']}, nothing planned")
                continue
            old = cells[base][1]
            notes.append(f"{product} · {band}: base {base} {old} {b['currency']} → {new}")
            missing = [c for c in b["countries"] if c not in cells or cells[c][1] is None]
            if missing:
                notes.append(f"{product} · {band}: not priced on Play in {', '.join(missing)}, left as they are")
            for c in b["countries"]:
                if c in missing:
                    continue
                currency, today = cells[c]
                target = new if c == base else round_down(today * new / old, currency, today)
                if target <= 0 or target == today:
                    continue
                rows.append({"product": product, ("base_plan" if kind == "subscription" else "purchase_option"): where,
                             "region": c, "currency": currency, "price": f"{target:f}"})
        # A country in no band keeps Play's own local price, with only its ending fixed (fix_ending); listed apart, so a
        # go-ahead covers those rows knowingly.
        in_band = {c for b in bands["bands"].values() for c in b["countries"]}
        for c in sorted(set(cells) - in_band):
            currency, today = cells[c]
            if currency is None or today is None:
                continue
            fixed = fix_ending(currency, today)
            if fixed != today:
                notes.append(f"{product} · no band · {c}: {today} {currency} → {fixed}")
                rows.append({"product": product, ("base_plan" if kind == "subscription" else "purchase_option"): where,
                             "region": c, "currency": currency, "price": f"{fixed:f}"})
    return rows, notes


def last_two(d: Decimal) -> int:
    """A price's last two digits: its cents, or for a whole amount (any currency, any size) its whole part's last two."""
    if d == d.to_integral_value():
        return int(d) % 100
    return int(d.quantize(Decimal("0.01")) * 100) % 100


def bad_ending(currency: str, d: Decimal) -> bool:
    """
    Whether a price breaks the ending rule: its last two digits are 98 or 99, cents or whole, any size (29.99, 7.98,
    3,699, 298, 99.00). The one place the rule is read, for round_down, fix_ending and every table check.
    """
    return last_two(d) in (98, 99)


def to_95(d: Decimal) -> Decimal:
    """A price whose last two digits are 98 or 99, ending in 95 instead (29.99 → 29.95, 3,699 → 3,695, 99.00 → 95)."""
    unit = Decimal(1) if d == d.to_integral_value() else Decimal("0.01")
    return d - (last_two(d) - 95) * unit


def fix_ending(currency: str, today: Decimal) -> Decimal:
    """A price kept as Play has it, with only its ending fixed: a 98 or 99 ending becomes 95 (to_95). Else unchanged."""
    return to_95(today) if bad_ending(currency, today) else today


def main() -> None:
    apply = "--apply" in sys.argv[1:]
    token = os.environ.get("PLAY_ACCESS_TOKEN", "")
    if not token:
        sys.exit("PLAY_ACCESS_TOKEN is empty: run this from the workflow, signed in with workload identity")
    if "--plan" in sys.argv[1:]:
        i = sys.argv.index("--plan") + 1
        out = sys.argv[i] if i < len(sys.argv) else ""
        if not out or out.startswith("-"):
            sys.exit("--plan needs the file to write the table to")
        with open(BANDS, encoding="utf-8") as f:
            rows, notes = plan(token, json.load(f))
        with open(out, "w", encoding="utf-8") as f:
            json.dump(rows, f, indent=1)
            f.write(chr(10))
        print(f"Plan, nothing written to Play: {len(rows)} cells change.")
        for line in notes:
            print(line)
        for r in rows:
            print(f"{r['product']} · {r['region']} · {r['price']} {r['currency']}")
        return
    rows = load()
    try:
        lines, right = run(token, rows, apply)
    except ValueError as e:
        sys.exit(f"refused, nothing written: {e}")
    print("Applied, then read back:" if apply else "Dry run, nothing written:")
    for line in lines:
        print(line)
    if not right:
        sys.exit("A price didn't read back as the table sets it (Play may have charmed it): stop, and post the line above.")


if __name__ == "__main__":
    main()
