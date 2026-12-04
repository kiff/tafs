#!/usr/bin/env python3
"""
Creates tafs' new credit packs on Google Play as one-time products, each in the likeness of a pack Play already sells, at
the reviewed prices, and puts them on sale only once every one reads back right (docs/android-app.md, "New packs on Play").

  play_packs.py --plan FILE      reads the pack to copy and checks that each new pack isn't on Play yet; writes, to FILE,
                                 the table that would create them (every country's price and availability), and prints its
                                 digest. Writes nothing to Play. The table is then reviewed as new_packs_table.json in a
                                 pull request.
  play_packs.py --create DIGEST  creates the packs in new_packs_table.json, which must have that digest: first checks none
                                 is on Play, then creates each (inactive), reads each back and fails on any cell that isn't
                                 exactly the table's, and only then activates them all and reads their state back.

What a new pack copies from the pack it's made like (new_packs.json's "like"): its purchase option's id, its buy option and
its tax and compliance settings, and the countries it's sold in with their availability. What it doesn't copy: the
listing (new_packs.json's own title and description) and the prices. A country's price is the template's price there today
times (the new pack's band price / the template's price in the band's base country today), the plan's rule in
play_prices.py, so each country keeps its place in its band; the base country gets the band price exactly. A country in no
band takes the template's own local price there × (the new pack's band A price ÷ the template's band A price, both from
bands.json: the ladder's own step), rounded down, with its ending fixed (play_prices.fix_ending: a 98 or 99 ending becomes 95); the plan lists those rows apart. Prices are rounded down as play_prices.py rounds them, and
none ends in 98 or 99 (play_prices.bad_ending: such an ending becomes 95).

It creates only: a pack already on Play is refused before anything is written, and nothing here changes an existing
product. Prices on Play are public, so the table and the cells are printed. Never a token. Standard library only; every
call to Play is here, in the open.
"""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from decimal import Decimal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play_prices as pp  # noqa: E402 - the shared money rules: amount, money, read_money, round_down

HERE = os.path.dirname(os.path.abspath(__file__))
PACKS = os.path.join(HERE, "new_packs.json")
TABLE = os.path.join(HERE, "new_packs_table.json")
ID = pp.ID
# The only calls this script makes, by their exact shape: read a one-time product, create one, and activate its purchase
# options. Play reads a one-time product at oneTimeProducts/{id} and writes it at onetimeproducts/{id}.
ALLOWED = (("GET", re.compile(rf"^/oneTimeProducts/{ID}$")),
           ("PATCH", re.compile(rf"^/onetimeproducts/{ID}\?allowMissing=true&")),
           ("POST", re.compile(rf"^/oneTimeProducts/{ID}/purchaseOptions:batchUpdateStates$")))
LISTING_LIMITS = {"title": 55, "description": 200}


class NotOnPlay(Exception):
    pass


def call(method: str, path: str, token: str, body=None, missing_ok: bool = False) -> dict:
    if not any(method == m and shape.match(path) for m, shape in ALLOWED):
        sys.exit(f"play_packs.py makes only its three calls; refused {method} {path.split('?')[0]}")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(pp.API + path, data=data, method=method,
                                 headers={"Authorization": f"Bearer {token}", **({"Content-Type": "application/json"} if data is not None else {})})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        if missing_ok and method == "GET" and e.code == 404:
            raise NotOnPlay(path) from None
        # The log is public: the step, the product and Play's status code, never the token. Play's own words say why it
        # refused a write, and they hold no secret.
        why = ""
        if method != "GET":
            try:
                why = ": " + json.loads(e.read().decode()).get("error", {}).get("message", "")[:300]
            except Exception:  # noqa: BLE001 - Play's body is only a reason, never needed
                why = ""
        sys.exit(f"Play answered {e.code} to {method} {path.split('?')[0]}{why}")


def read_url(product: str) -> str:
    return f"/oneTimeProducts/{product}"


def load_packs(path: str = PACKS) -> dict:
    """new_packs.json, checked: the pack to copy, and each new pack's id and its listing within Play's limits."""
    with open(path, encoding="utf-8") as f:
        spec = json.load(f)
    if not re.fullmatch(ID, str(spec.get("like", ""))):
        raise ValueError(f"like {spec.get('like')!r} isn't a product id")
    packs = spec.get("packs")
    if not isinstance(packs, list) or not packs:
        raise ValueError("no packs")
    seen = set()
    for p in packs:
        pid = str(p.get("product", ""))
        if not re.fullmatch(ID, pid) or pid in seen or pid == spec["like"]:
            raise ValueError(f"pack {pid!r}: not an id, named twice, or the pack it's made like")
        seen.add(pid)
        listings = p.get("listings")
        if not isinstance(listings, list) or not listings:
            raise ValueError(f"{pid}: no listing")
        for l in listings:
            if set(l) != {"languageCode", "title", "description"}:
                raise ValueError(f"{pid}: a listing has exactly languageCode, title and description")
            for k, most in LISTING_LIMITS.items():
                if not isinstance(l[k], str) or not l[k].strip() or len(l[k]) > most:
                    raise ValueError(f"{pid} {l['languageCode']}: {k} is empty or over {most} characters")
    return spec


def band_of(bands: dict) -> dict:
    return {c: name for name, b in bands["bands"].items() for c in b["countries"]}


def plan(token: str, spec: dict, bands: dict) -> list:
    """The table that creates each new pack in the likeness of spec's "like", from its prices on Play today."""
    template = call("GET", read_url(spec["like"]), token)
    options = [o for o in template.get("purchaseOptions") or [] if isinstance(o, dict)]
    if len(options) != 1:
        raise ValueError(f"{spec['like']} has {len(options)} purchase options on Play; a pack is made like one with one")
    option = options[0]
    version = (template.get("regionsVersion") or {}).get("version")
    if not version:
        raise ValueError(f"{spec['like']}: Play gave no regions version")
    tprices = bands["products"].get(spec["like"])
    if not tprices or tprices.get("kind") != "one_time":
        raise ValueError(f"{spec['like']} has no one-time prices in bands.json")
    cells = {}
    for c in option.get("regionalPricingAndAvailabilityConfigs") or []:
        if isinstance(c, dict) and c.get("regionCode"):
            cells[c["regionCode"]] = (c.get("availability"), *pp.read_money(c.get("price")))
    in_band = band_of(bands)
    # Each band's base country: its first country the template is priced in, in the band's currency.
    bases = {}
    for name, b in bands["bands"].items():
        base = next((c for c in b["countries"] if cells.get(c, (None, None, None))[1] == b["currency"] and cells[c][2]), None)
        if base is None:
            raise ValueError(f"{spec['like']} isn't priced in {b['currency']} in any of band {name}'s countries")
        bases[name] = base
    table = []
    for p in spec["packs"]:
        pid = p["product"]
        try:
            call("GET", read_url(pid), token, missing_ok=True)
            raise ValueError(f"{pid} is already on Play: this creates new packs only")
        except NotOnPlay:
            pass
        own = bands["products"].get(pid)
        if not own or own.get("kind") != "one_time":
            raise ValueError(f"{pid} has no one-time prices in bands.json")
        configs = []
        for region in sorted(cells):
            availability, currency, today = cells[region]
            row = {"region": region, "availability": availability}
            if currency is not None and today is not None:
                band = in_band.get(region)
                if band is None:
                    # A country in no band: the template's own local price there, scaled by the pack's step from the
                    # template in band A of bands.json (the ladder's own ratio), then only its ending fixed.
                    step = pp.amount(own["prices"]["A"]) / pp.amount(tprices["prices"]["A"])
                    target = pp.fix_ending(currency, pp.round_down(today * step, currency, today))
                    row["no_band"] = True
                else:
                    base = bases[band]
                    new = pp.amount(own["prices"][band])
                    target = new if region == base else pp.round_down(today * new / cells[base][2], currency, today)
                if target <= 0:
                    raise ValueError(f"{pid} · {region}: rounds to nothing")
                row.update(currency=currency, price=f"{target:f}")
            configs.append(row)
        table.append({"product": pid, "like": spec["like"], "regions_version": version,
                      "purchase_option": option.get("purchaseOptionId"),
                      "buy_option": option.get("buyOption"), "tax": option.get("taxAndComplianceSettings"),
                      "listings": p["listings"], "configs": configs})
    return table


def digest(table: list) -> str:
    return hashlib.sha256(json.dumps(table, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()[:16]


def check_table(table: list) -> None:
    """The reviewed table, checked before any call: ids, regions, currencies and prices by the same rules as prices.json."""
    if not isinstance(table, list) or not table:
        raise ValueError("the table is empty")
    seen = set()
    for t in table:
        pid = t.get("product")
        if not re.fullmatch(ID, str(pid)) or pid in seen:
            raise ValueError(f"product {pid!r}: not an id or named twice")
        seen.add(pid)
        if not re.fullmatch(ID, str(t.get("purchase_option", ""))) or not t.get("regions_version"):
            raise ValueError(f"{pid}: purchase option or regions version missing")
        regions = set()
        for c in t.get("configs") or []:
            r = c.get("region")
            if not pp.REGION.match(str(r)) or r in regions:
                raise ValueError(f"{pid}: region {r!r} isn't a country or is named twice")
            regions.add(r)
            if "price" in c:
                if not pp.CURRENCY.match(str(c.get("currency", ""))):
                    raise ValueError(f"{pid} · {r}: currency {c.get('currency')!r}")
                d = pp.amount(c["price"])  # a plain amount above zero, never .99
                if pp.bad_ending(c["currency"], d):
                    raise ValueError(f"{pid} · {r}: {c['price']} {c['currency']} ends in 98 or 99")
        if not regions:
            raise ValueError(f"{pid}: no country")


def body(t: dict) -> dict:
    option = {"purchaseOptionId": t["purchase_option"],
              "regionalPricingAndAvailabilityConfigs": [
                  {"regionCode": c["region"], **({"availability": c["availability"]} if c.get("availability") else {}),
                   **({"price": pp.money(c["currency"], pp.amount(c["price"]))} if "price" in c else {})}
                  for c in t["configs"]]}
    if t.get("buy_option") is not None:
        option["buyOption"] = t["buy_option"]
    if t.get("tax") is not None:
        option["taxAndComplianceSettings"] = t["tax"]
    return {"packageName": pp.PACKAGE, "productId": t["product"], "listings": t["listings"], "purchaseOptions": [option]}


def mismatches(t: dict, got: dict) -> list:
    """Every cell of the table that Play doesn't hold exactly: price, currency and availability."""
    options = [o for o in got.get("purchaseOptions") or [] if isinstance(o, dict) and o.get("purchaseOptionId") == t["purchase_option"]]
    if len(options) != 1:
        return [f"{t['product']}: purchase option {t['purchase_option']} isn't on Play"]
    held = {c.get("regionCode"): c for c in options[0].get("regionalPricingAndAvailabilityConfigs") or [] if isinstance(c, dict)}
    out = []
    for c in t["configs"]:
        h = held.get(c["region"])
        if h is None:
            out.append(f"{t['product']} · {c['region']}: not on Play")
            continue
        if c.get("availability") and h.get("availability") != c["availability"]:
            out.append(f"{t['product']} · {c['region']}: availability {h.get('availability')}, not {c['availability']}")
        if "price" in c:
            cur, amt = pp.read_money(h.get("price"))
            if cur != c["currency"] or amt != pp.amount(c["price"]):
                out.append(f"{t['product']} · {c['region']}: {amt} {cur}, not {c['price']} {c['currency']}")
    if len(held) != len(t["configs"]):
        out.append(f"{t['product']}: Play holds {len(held)} countries, the table {len(t['configs'])}")
    return out


def state(got: dict, option_id: str):
    return next((o.get("state") for o in got.get("purchaseOptions") or [] if isinstance(o, dict) and o.get("purchaseOptionId") == option_id), None)


def create(token: str, table: list) -> list:
    """Creates every pack (inactive), reads each back, then activates them all: a pack goes on sale only if all read back right."""
    lines = []
    for t in table:
        try:
            call("GET", read_url(t["product"]), token, missing_ok=True)
            sys.exit(f"{t['product']} is already on Play: nothing was written (this creates new packs only)")
        except NotOnPlay:
            pass
    for t in table:
        query = urllib.parse.urlencode({"allowMissing": "true", "regionsVersion.version": t["regions_version"],
                                        "updateMask": "listings,purchaseOptions"})
        call("PATCH", f"/onetimeproducts/{t['product']}?{query}", token, body=body(t))
        got = call("GET", read_url(t["product"]), token)
        wrong = mismatches(t, got)
        if wrong:
            lines += wrong
            sys.exit("\n".join(lines + [f"{t['product']} was created but doesn't read back as the table says; nothing was put on sale"]))
        lines.append(f"{t['product']}: created, {len(t['configs'])} countries read back exactly, {state(got, t['purchase_option'])}")
    for t in table:
        call("POST", f"/oneTimeProducts/{t['product']}/purchaseOptions:batchUpdateStates", token, body={"requests": [
            {"activatePurchaseOptionRequest": {"packageName": pp.PACKAGE, "productId": t["product"], "purchaseOptionId": t["purchase_option"]}}]})
        now = state(call("GET", read_url(t["product"]), token), t["purchase_option"])
        if now != "ACTIVE":
            sys.exit("\n".join(lines + [f"{t['product']}: activated, but Play reads it as {now}"]))
        lines.append(f"{t['product']}: ACTIVE")
    return lines


def main() -> None:
    token = os.environ.get("PLAY_ACCESS_TOKEN", "")
    if not token:
        sys.exit("PLAY_ACCESS_TOKEN is empty: run this from the workflow, signed in with workload identity")
    args = sys.argv[1:]
    if args[:1] == ["--plan"] and len(args) == 2:
        with open(pp.BANDS, encoding="utf-8") as f:
            bands = json.load(f)
        table = plan(token, load_packs(), bands)
        check_table(table)
        with open(args[1], "w", encoding="utf-8") as f:
            json.dump(table, f, indent=1, ensure_ascii=False)
            f.write(chr(10))
        print(f"Plan, nothing written to Play: {len(table)} new packs, made like {table[0]['like']}.")
        for t in table:
            priced = [c for c in t["configs"] if "price" in c]
            print(f"{t['product']}: {len(t['configs'])} countries, {len(priced)} priced; "
                  + ", ".join(f"{c['region']} {c['price']} {c['currency']}" for c in priced if c["region"] in ("US", "FR", "EE", "BZ", "KH")))
            apart = [c for c in priced if c.get("no_band")]
            print(f"{t['product']}: {len(apart)} countries in no band, the 1,500's local price × the band A step, ending fixed: "
                  + ", ".join(f"{c['region']} {c['price']} {c['currency']}" for c in apart))
        print(f"digest {digest(table)}")
        return
    if args[:1] == ["--create"] and len(args) == 2:
        with open(TABLE, encoding="utf-8") as f:
            table = json.load(f)
        check_table(table)
        if digest(table) != args[1]:
            sys.exit(f"new_packs_table.json's digest is {digest(table)}, not {args[1]}: nothing was written")
        for line in create(token, table):
            print(line)
        return
    sys.exit("use --plan FILE or --create DIGEST")


if __name__ == "__main__":
    main()
