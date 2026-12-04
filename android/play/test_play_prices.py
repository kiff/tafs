"""play_prices.py without a network: Play's calls are recorded and answered from a fake store."""
import copy
import json
import os
import sys
import tempfile
import unittest
import urllib.error
import urllib.parse
from decimal import Decimal

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play_prices as p  # noqa: E402


def money(cur, units, nanos=0):
    return {"currencyCode": cur, "units": str(units), "nanos": nanos}


def solo():
    return {"productId": "bot.tafs.solo.monthly", "basePlans": [{"basePlanId": "monthly", "state": "ACTIVE", "regionalConfigs": [
        {"regionCode": "FR", "newSubscriberAvailability": True, "price": money("EUR", 12, 490_000_000)},
        {"regionCode": "DE", "newSubscriberAvailability": True, "price": money("EUR", 12, 490_000_000)},
        {"regionCode": "US", "newSubscriberAvailability": True, "price": money("USD", 9, 990_000_000)},
        {"regionCode": "JP", "newSubscriberAvailability": True, "price": money("JPY", 1600)},
        {"regionCode": "IN", "newSubscriberAvailability": False, "price": money("INR", 499)},
    ]}]}


def pack():
    return {"productId": "bot.tafs.credits.500", "regionsVersion": {"version": "2025/03"},
            "listings": [{"languageCode": "en-US", "title": "500 credits"}, {"languageCode": "fr-FR", "title": "500 crédits"}],
            "taxAndComplianceSettings": {"isTokenizedDigitalAsset": False}, "purchaseOptions": [
        {"purchaseOptionId": "buy", "state": "ACTIVE", "buyOption": {"legacyCompatible": True}, "regionalPricingAndAvailabilityConfigs": [
            {"regionCode": "FR", "availability": "AVAILABLE", "price": money("EUR", 11, 490_000_000)},
            {"regionCode": "US", "availability": "AVAILABLE", "price": money("USD", 11, 990_000_000)}]}]}


class Answer:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return json.dumps(self.body).encode()


class PlayPrices(unittest.TestCase):
    def setUp(self):
        self.calls = []
        # Play reads a one-time product at oneTimeProducts/{id} and writes it at onetimeproducts/{id}: a read at the
        # lower-case path answers 404, as Play did on 4 Dec.
        self.store = {"/subscriptions/bot.tafs.solo.monthly": solo(), "/oneTimeProducts/bot.tafs.credits.500": pack()}
        # What Play does to a price it saves: as given, unless a test makes it charm.
        self.charm = None
        self.real = p.urllib.request.urlopen

        def urlopen(req, timeout=0):
            path = req.full_url.replace(p.API, "")
            base, _, query = path.partition("?")
            self.calls.append((req.get_method(), base, urllib.parse.parse_qs(query), json.loads(req.data) if req.data else None))
            if req.get_method() == "PATCH" and base.startswith("/onetimeproducts/"):
                base = "/oneTimeProducts/" + base.split("/", 2)[2]
            if base not in self.store:
                raise urllib.error.HTTPError(req.full_url, 404, "not found", {}, None)
            if req.get_method() == "PATCH":
                body = json.loads(req.data)
                if self.charm:
                    self.charm(body)
                self.store[base] = body
            return Answer(copy.deepcopy(self.store[base]))

        p.urllib.request.urlopen = urlopen

    def tearDown(self):
        p.urllib.request.urlopen = self.real

    def table(self, rows):
        f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
        json.dump(rows, f)
        f.close()
        self.addCleanup(os.unlink, f.name)
        return p.load(f.name)

    FR = {"product": "bot.tafs.solo.monthly", "base_plan": "monthly", "region": "FR", "currency": "EUR", "price": "12.45"}

    def test_the_table_in_the_repository_starts_with_solo_in_france(self):
        self.assertEqual(p.load()[0], self.FR)

    def test_a_dry_run_only_reads(self):
        lines, right = p.run("tok", self.table([self.FR]), apply=False)
        self.assertTrue(right)
        self.assertEqual([c[0] for c in self.calls], ["GET"])
        self.assertEqual(lines, ["bot.tafs.solo.monthly · monthly · FR · 12.49 EUR → 12.45 EUR"])

    def test_apply_sets_the_one_cell_exactly_and_reads_it_back(self):
        lines, right = p.run("tok", self.table([self.FR]), apply=True)
        self.assertTrue(right, lines)
        self.assertEqual([c[0] for c in self.calls], ["GET", "PATCH", "GET"])
        _, _, query, body = self.calls[1]
        self.assertEqual(query, {"updateMask": ["basePlans"], "regionsVersion.version": ["2022/02"]})
        want = solo()
        want["basePlans"][0]["regionalConfigs"][0]["price"] = money("EUR", 12, 450_000_000)
        # Only France's price moved: every other country, its availability and the base plan are as Play gave them.
        self.assertEqual(body, want)
        self.assertTrue(lines[0].endswith("read back 12.45 EUR · ok"), lines)

    def test_a_charmed_price_fails_the_run_and_stops_before_the_next_product(self):
        def charm(body):
            for plan in body.get("basePlans") or []:
                for c in plan["regionalConfigs"]:
                    if c["regionCode"] == "FR":
                        c["price"] = money("EUR", 12, 990_000_000)
        self.charm = charm
        rows = [self.FR, {"product": "bot.tafs.credits.500", "region": "FR", "currency": "EUR", "price": "11.70"}]
        lines, right = p.run("tok", self.table(rows), apply=True)
        self.assertFalse(right)
        self.assertIn("MISMATCH", lines[0])
        patched = [c[1] for c in self.calls if c[0] == "PATCH"]
        self.assertEqual(patched, ["/subscriptions/bot.tafs.solo.monthly"], "the pack was written after a charm")

    def test_a_one_time_product_is_written_under_its_own_regions_version(self):
        row = {"product": "bot.tafs.credits.500", "region": "US", "currency": "USD", "price": "9.95"}
        lines, right = p.run("tok", self.table([row]), apply=True)
        self.assertTrue(right, lines)
        self.assertEqual(self.calls[0][:2], ("GET", "/oneTimeProducts/bot.tafs.credits.500"))
        method, base, query, body = self.calls[1]
        self.assertEqual((method, base), ("PATCH", "/onetimeproducts/bot.tafs.credits.500"))
        self.assertEqual(self.calls[2][:2], ("GET", "/oneTimeProducts/bot.tafs.credits.500"))
        self.assertEqual(query, {"updateMask": ["purchaseOptions"], "regionsVersion.version": ["2025/03"]})
        prices = {c["regionCode"]: c["price"] for c in body["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"]}
        self.assertEqual(prices, {"FR": money("EUR", 11, 490_000_000), "US": money("USD", 9, 950_000_000)})

    def test_any_refusal_writes_nothing_at_all(self):
        bad = [
            dict(self.FR, region="BR"),             # a country the base plan isn't offered in: never added
            dict(self.FR, currency="USD"),          # not the currency Play holds for France
            dict(self.FR, base_plan="yearly"),      # no such base plan
        ]
        for row in bad:
            self.calls.clear()
            with self.assertRaises(ValueError):
                p.run("tok", self.table([{"product": "bot.tafs.credits.500", "region": "US", "currency": "USD", "price": "9.95"}, row]), apply=True)
            self.assertNotIn("PATCH", [c[0] for c in self.calls], row)

    def test_the_table_refuses_a_bad_row_before_any_call(self):
        for row, why in [
            (dict(self.FR, price="12.99"), ".99"),
            ({"product": "bot.tafs.solo.monthly", "base_plan": "monthly", "region": "JP", "currency": "JPY", "price": "1599"}, "ends in 99"),
            (dict(self.FR, price="12.459"), "plain amount"),
            (dict(self.FR, price="0"), "above zero"),
            (dict(self.FR, price=12.45), "plain amount"),
            (dict(self.FR, region="fr"), "region"),
            (dict(self.FR, note="x"), "unknown fields"),
            (dict(self.FR, purchase_option="buy"), "both"),
        ]:
            with self.assertRaises(ValueError) as e:
                self.table([row])
            self.assertIn(why, str(e.exception))
        with self.assertRaises(ValueError):
            self.table([self.FR, dict(self.FR, price="12.40")])
        self.assertEqual(self.calls, [])

    def test_only_its_four_calls_are_made(self):
        for method, path in [("POST", "/subscriptions/bot.tafs.solo.monthly/basePlans/monthly:migratePrices"),
                             ("POST", "/pricing:convertRegionPrices"), ("DELETE", "/subscriptions/bot.tafs.solo.monthly"),
                             ("PATCH", "/inappproducts/bot.tafs.credits.500?x=1")]:
            with self.assertRaises(SystemExit):
                p.call(method, p.API + path, "tok", body={})
        self.assertEqual(self.calls, [])

    def test_the_workflows_guard_finds_none_of_its_names_in_the_script(self):
        # .github/workflows/play-prices.yml greps the script for these before any token exists: a mention fails the run too.
        import re as _re
        with open(p.__file__, encoding="utf-8") as f:
            self.assertIsNone(_re.search("convertRegionPrices|migratePrices|batchMigratePrices", f.read()))

    def test_money_is_exact(self):
        self.assertEqual(p.money("EUR", Decimal("12.45")), money("EUR", 12, 450_000_000))
        self.assertEqual(p.money("JPY", Decimal("1490")), money("JPY", 1490))
        self.assertEqual(p.read_money(money("EUR", 12, 450_000_000)), ("EUR", Decimal("12.45")))


class Plan(PlayPrices):
    BANDS = {"bands": {"A-EU": {"currency": "EUR", "countries": ["FR", "DE", "IT"]},
                       "A": {"currency": "USD", "countries": ["US", "JP", "IN"]}},
             "products": {"bot.tafs.solo.monthly": {"kind": "subscription", "prices": {"A-EU": "12.45", "A": "9.95"}},
                          "bot.tafs.credits.500": {"kind": "one_time", "prices": {"A-EU": "11.70", "A": "9.95"}},
                          "bot.tafs.credits.1000": {"kind": "one_time", "prices": {"A-EU": "21.80", "A": "18.90"}}}}

    def test_the_plan_moves_each_country_by_its_band_base_and_writes_nothing(self):
        rows, notes = p.plan("tok", self.BANDS)
        self.assertEqual({c[0] for c in self.calls}, {"GET"})
        got = {(r["product"], r["region"]): (r["price"], r["currency"]) for r in rows}
        self.assertEqual(got[("bot.tafs.solo.monthly", "FR")], ("12.45", "EUR"))
        self.assertEqual(got[("bot.tafs.solo.monthly", "DE")], ("12.45", "EUR"))
        # US is A's base: 9.99 → 9.95. Japan ¥1,600 × 9.95 / 9.99 = 1,593.59…, whole yen, rounded down.
        self.assertEqual(got[("bot.tafs.solo.monthly", "US")], ("9.95", "USD"))
        self.assertEqual(got[("bot.tafs.solo.monthly", "JP")], ("1593", "JPY"))
        # India ₹499 is a whole price of 100 or more: 499 × 9.95 / 9.99 = 497.00…
        self.assertEqual(got[("bot.tafs.solo.monthly", "IN")], ("497", "INR"))
        # The pack goes up in A-EU (€11.70) and down in A.
        self.assertEqual(got[("bot.tafs.credits.500", "FR")], ("11.70", "EUR"))
        self.assertEqual(got[("bot.tafs.credits.500", "US")], ("9.95", "USD"))
        self.assertIn("bot.tafs.credits.1000: not on Play yet, nothing planned", notes)
        # A pack Play has is read, with its purchase option's state and shape (field names and languages, no text).
        self.assertIn("bot.tafs.credits.500: purchase option buy ACTIVE, priced in 2 countries; buyOption ['legacyCompatible']", notes)
        self.assertIn("bot.tafs.credits.500: regions version 2025/03, listings in en-US, fr-FR, fields productId, regionsVersion, "
                      "taxAndComplianceSettings", notes)
        self.assertFalse(any("500 crédits" in n for n in notes), "a listing's text was printed")
        self.assertIn("bot.tafs.solo.monthly · A-EU: not priced on Play in IT, left as they are", notes)
        self.assertIn("bot.tafs.solo.monthly · A-EU: base FR 12.49 EUR → 12.45", notes)
        # Every row it writes is a row the table takes.
        self.table(rows)

    def test_a_price_in_no_band_keeps_its_amount_with_only_the_ending_fixed(self):
        self.assertEqual(p.fix_ending("GBP", Decimal("25.99")), Decimal("25.98"))
        self.assertEqual(p.fix_ending("EUR", Decimal("29.99")), Decimal("29.98"))
        self.assertEqual(p.fix_ending("USD", Decimal("11.49")), Decimal("11.49"))
        self.assertEqual(p.fix_ending("JPY", Decimal("1499")), Decimal("1498"))
        self.assertEqual(p.fix_ending("KRW", Decimal("19900")), Decimal("19900"))
        # A whole price of 100 or more counts as whole in any currency: its 99 ending is fixed too.
        self.assertEqual(p.fix_ending("HUF", Decimal("3699")), Decimal("3698"))
        self.assertEqual(p.fix_ending("IDR", Decimal("149999")), Decimal("149998"))
        self.assertEqual(p.fix_ending("ILS", Decimal("199.00")), Decimal("198"))
        self.assertEqual(p.fix_ending("INR", Decimal("499")), Decimal("498"))
        # Under 100 in a currency with cents, a whole 99.00 has cents of 00: it stays.
        self.assertEqual(p.fix_ending("USD", Decimal("99")), Decimal("99"))
        for cur, x in (("EUR", "9.99"), ("USD", "0.99"), ("JPY", "3699"), ("VND", "99")):
            fixed = p.fix_ending(cur, Decimal(x))
            self.assertGreater(fixed, 0)
            self.assertLess(fixed, Decimal(x))
            self.assertFalse(str(fixed).endswith("99"), (cur, x, fixed))

    def test_the_plan_fixes_only_the_ending_in_countries_in_no_band_and_lists_them_apart(self):
        self.store["/subscriptions/bot.tafs.solo.monthly"]["basePlans"][0]["regionalConfigs"].append(
            {"regionCode": "GB", "newSubscriberAvailability": True, "price": money("GBP", 9, 990_000_000)})
        self.store["/subscriptions/bot.tafs.solo.monthly"]["basePlans"][0]["regionalConfigs"].append(
            {"regionCode": "CH", "newSubscriberAvailability": True, "price": money("CHF", 10, 0)})
        rows, notes = p.plan("tok", self.BANDS)
        got = {(r["product"], r["region"]): r["price"] for r in rows}
        self.assertEqual(got[("bot.tafs.solo.monthly", "GB")], "9.98")
        self.assertNotIn(("bot.tafs.solo.monthly", "CH"), got, "a no-band price not ending in .99 was changed")
        self.assertIn("bot.tafs.solo.monthly · no band · GB: 9.99 GBP → 9.98", notes)
        self.table(rows)

    def test_the_table_refuses_a_whole_price_ending_in_99(self):
        for cur, price in (("HUF", "3699"), ("IDR", "149999"), ("ILS", "199"), ("JPY", "1999")):
            with self.assertRaises(ValueError) as e:
                self.table([{"product": "bot.tafs.solo.monthly", "base_plan": "monthly", "region": "FR", "currency": cur, "price": price}])
            self.assertIn("ends in 99", str(e.exception))
        self.assertEqual(p.round_down(Decimal("3699.7"), "HUF", Decimal("3800")), Decimal("3698"))
        self.assertEqual(p.round_down(Decimal("199.5"), "INR", Decimal("200")), Decimal("198"))

    def test_rounding_never_lands_on_99(self):
        self.assertEqual(p.round_down(Decimal("10.996"), "USD", Decimal("11.49")), Decimal("10.98"))
        self.assertEqual(p.round_down(Decimal("10.954"), "USD", Decimal("11.49")), Decimal("10.95"))
        # A whole price ending in 99 goes one unit lower, as a .99 goes one cent lower.
        self.assertEqual(p.round_down(Decimal("2499.7"), "EGP", Decimal("2500")), Decimal("2498"))
        self.assertEqual(p.round_down(Decimal("1593.6"), "JPY", Decimal("1600")), Decimal("1593"))

    def test_an_unchanged_cell_is_left_out(self):
        self.store["/subscriptions/bot.tafs.solo.monthly"]["basePlans"][0]["regionalConfigs"][2]["price"] = money("USD", 9, 950_000_000)
        bands = {"bands": {"A": {"currency": "USD", "countries": ["US"]}},
                 "products": {"bot.tafs.solo.monthly": {"kind": "subscription", "prices": {"A": "9.95"}}}}
        rows, _ = p.plan("tok", bands)
        # The United States is already at its band price, so it's left out. India (₹499, in no band here) is the only
        # row: a whole price ending in 99, its ending fixed.
        self.assertEqual([(r["region"], r["price"]) for r in rows], [("IN", "498")])

    def test_the_bands_in_the_repository_hold_together(self):
        with open(p.BANDS, encoding="utf-8") as f:
            bands = json.load(f)
        countries = [c for b in bands["bands"].values() for c in b["countries"]]
        self.assertEqual(len(countries), len(set(countries)), "a country in two bands")
        self.assertEqual(len(countries), 121)
        for product, spec in bands["products"].items():
            self.assertEqual(set(spec["prices"]), set(bands["bands"]), product)
            for price in spec["prices"].values():
                p.amount(price)

    def test_the_reviewed_table_follows_the_bands_and_never_ends_in_99(self):
        # load() refuses a price ending in .99 (amount), a field it doesn't know and a cell set twice.
        rows = p.load()
        self.assertFalse([r for r in rows if r["price"].endswith(".99")])
        with open(p.BANDS, encoding="utf-8") as f:
            bands = json.load(f)
        band_of = {c: name for name, b in bands["bands"].items() for c in b["countries"]}
        for r in rows:
            self.assertIn(r["product"], bands["products"], r)
            self.assertIn(r["region"], band_of, f"{r['region']} is in no band, so the plan never prices it")
        # Each band's base country (its first country priced in the band's currency) is at the band price exactly.
        # A product not on Play yet (a new pack) has no rows: play_packs.py prices it as it creates it.
        for product, spec in bands["products"].items():
            if not any(r["product"] == product for r in rows):
                continue
            for band, price in spec["prices"].items():
                b = bands["bands"][band]
                mine = {r["region"]: r for r in rows if r["product"] == product and band_of[r["region"]] == band}
                base = next((c for c in b["countries"] if c in mine and mine[c]["currency"] == b["currency"]), None)
                self.assertIsNotNone(base, f"{product} · {band}: no base country in the table")
                self.assertEqual(p.amount(mine[base]["price"]), p.amount(price), mine[base])



class Paths(unittest.TestCase):
    def test_a_one_time_product_is_read_and_written_only_at_play_s_own_paths(self):
        self.assertEqual(p.product_url(False, "bot.tafs.credits.500"), p.API + "/oneTimeProducts/bot.tafs.credits.500")
        self.assertEqual(p.product_url(False, "bot.tafs.credits.500", write=True), p.API + "/onetimeproducts/bot.tafs.credits.500")
        self.assertEqual(p.product_url(True, "bot.tafs.solo.monthly", write=True), p.API + "/subscriptions/bot.tafs.solo.monthly")
        # The lower-case read and a camel-case write are refused before any request.
        for method, path in (("GET", "/onetimeproducts/bot.tafs.credits.500"), ("PATCH", "/oneTimeProducts/bot.tafs.credits.500?x=1")):
            with self.assertRaises(SystemExit):
                p.call(method, p.API + path, "tok")

if __name__ == "__main__":
    unittest.main()
