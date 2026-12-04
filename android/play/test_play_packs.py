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
import play_packs as k  # noqa: E402
import play_prices as pp  # noqa: E402


def money(cur, units, nanos=0):
    return {"currencyCode": cur, "units": str(units), "nanos": nanos}


def template():
    """The 1,500 as Play gives it: one purchase option, sold in five countries, one of them not available."""
    return {"packageName": pp.PACKAGE, "productId": "bot.tafs.credits.1500", "regionsVersion": {"version": "2026/01"},
            "listings": [{"languageCode": "en-US", "title": "1,500 credits", "description": "text"}],
            "purchaseOptions": [{"purchaseOptionId": "buy", "state": "ACTIVE", "buyOption": {"legacyCompatible": True},
                                 "taxAndComplianceSettings": {"withdrawalRightType": "WITHDRAWAL_RIGHT_DIGITAL_CONTENT"},
                                 "regionalPricingAndAvailabilityConfigs": [
                                     {"regionCode": "FR", "availability": "AVAILABLE", "price": money("EUR", 29, 990_000_000)},
                                     {"regionCode": "DE", "availability": "AVAILABLE", "price": money("EUR", 29, 990_000_000)},
                                     {"regionCode": "US", "availability": "AVAILABLE", "price": money("USD", 31, 990_000_000)},
                                     {"regionCode": "JP", "availability": "AVAILABLE", "price": money("JPY", 4900)},
                                     {"regionCode": "GB", "availability": "AVAILABLE", "price": money("GBP", 25, 990_000_000)},
                                     {"regionCode": "RU", "availability": "NO_LONGER_AVAILABLE"}]}]}


BANDS = {"bands": {"A-EU": {"currency": "EUR", "countries": ["FR", "DE"]}, "A": {"currency": "USD", "countries": ["US", "JP"]}},
         "products": {"bot.tafs.credits.1500": {"kind": "one_time", "prices": {"A-EU": "29.84", "A": "25.95"}},
                      "bot.tafs.credits.1000": {"kind": "one_time", "prices": {"A-EU": "21.80", "A": "18.90"}}}}
SPEC = {"like": "bot.tafs.credits.1500", "packs": [{"product": "bot.tafs.credits.1000", "listings": [
    {"languageCode": "en-US", "title": "1,000 credits", "description": "1,000 credits for your tafs. Credits from a pack never expire."}]}]}


class Packs(unittest.TestCase):
    def setUp(self):
        self.calls = []
        # Play: read at oneTimeProducts/{id}, written at onetimeproducts/{id}; a new product starts inactive.
        self.store = {"bot.tafs.credits.1500": template()}
        self.charm = None
        self.real = k.urllib.request.urlopen

        def urlopen(req, timeout=0):
            path = req.full_url.replace(pp.API, "")
            base, _, query = path.partition("?")
            method = req.get_method()
            sent = json.loads(req.data) if req.data else None
            self.calls.append((method, base, urllib.parse.parse_qs(query), sent))
            pid = base.split("/")[2].split(":")[0] if base.count("/") >= 2 else ""
            if method == "GET" and base.startswith("/oneTimeProducts/") and pid in self.store:
                return Answer(copy.deepcopy(self.store[pid]))
            if method == "PATCH" and base.startswith("/onetimeproducts/"):
                made = copy.deepcopy(sent)
                made["regionsVersion"] = {"version": urllib.parse.parse_qs(query)["regionsVersion.version"][0]}
                for o in made["purchaseOptions"]:
                    o["state"] = "DRAFT"
                if self.charm:
                    self.charm(made)
                self.store[pid] = made
                return Answer(copy.deepcopy(made))
            if method == "POST" and base.endswith("/purchaseOptions:batchUpdateStates") and pid in self.store:
                for r in sent["requests"]:
                    for o in self.store[pid]["purchaseOptions"]:
                        if o["purchaseOptionId"] == r["activatePurchaseOptionRequest"]["purchaseOptionId"]:
                            o["state"] = "ACTIVE"
                return Answer({})
            raise urllib.error.HTTPError(req.full_url, 404, "not found", {}, None)

        k.urllib.request.urlopen = urlopen

    def tearDown(self):
        k.urllib.request.urlopen = self.real

    def table(self):
        return k.plan("tok", SPEC, BANDS)

    def test_the_plan_copies_the_template_and_prices_each_country_by_its_band(self):
        t = self.table()
        self.assertEqual({c[0] for c in self.calls}, {"GET"})
        self.assertEqual(len(t), 1)
        p = t[0]
        self.assertEqual((p["product"], p["purchase_option"], p["regions_version"]), ("bot.tafs.credits.1000", "buy", "2026/01"))
        self.assertEqual(p["buy_option"], {"legacyCompatible": True})
        self.assertEqual(p["tax"], {"withdrawalRightType": "WITHDRAWAL_RIGHT_DIGITAL_CONTENT"})
        got = {c["region"]: (c.get("price"), c.get("currency"), c["availability"]) for c in p["configs"]}
        # The bands' base countries get the band price exactly.
        self.assertEqual(got["FR"], ("21.80", "EUR", "AVAILABLE"))
        self.assertEqual(got["US"], ("18.90", "USD", "AVAILABLE"))
        # Germany keeps its place in A-EU: €29.99 × 21.80 / 29.99.
        self.assertEqual(got["DE"], ("21.80", "EUR", "AVAILABLE"))
        # Japan, in A: ¥4,900 × 18.90 / 31.99 = 2,894.9…, whole yen, rounded down.
        self.assertEqual(got["JP"], ("2894", "JPY", "AVAILABLE"))
        # The United Kingdom is in no band: the 1,500's own local price × the 1,000's band A step from the 1,500 in
        # bands.json, £25.99 × 18.90 / 25.95 = 18.929…, to the cent, down, ending fixed.
        self.assertEqual(got["GB"], ("18.92", "GBP", "AVAILABLE"))
        self.assertTrue(next(c for c in p["configs"] if c["region"] == "GB")["no_band"])
        self.assertNotIn("no_band", next(c for c in p["configs"] if c["region"] == "US"))
        # A country the template isn't sold in stays that way, with no price.
        self.assertEqual(got["RU"], (None, None, "NO_LONGER_AVAILABLE"))
        k.check_table(t)

    def test_a_no_band_country_keeps_the_ladder_s_steps(self):
        # A no-band price of 9.99 for the 1,500: the 1,000, 3,000 and 12,000 step from it as their band A prices do.
        tmpl = self.store["bot.tafs.credits.1500"]["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"]
        tmpl.append({"regionCode": "NG", "availability": "AVAILABLE", "price": money("USD", 9, 990_000_000)})
        spec = copy.deepcopy(SPEC)
        bands = copy.deepcopy(BANDS)
        for pid, a, eu in (("bot.tafs.credits.3000", "46.80", "51"), ("bot.tafs.credits.12000", "187.20", "204")):
            spec["packs"].append({"product": pid, "listings": SPEC["packs"][0]["listings"]})
            bands["products"][pid] = {"kind": "one_time", "prices": {"A-EU": eu, "A": a}}
        t = k.plan("tok", spec, bands)
        ng = {p["product"]: next(c["price"] for c in p["configs"] if c["region"] == "NG") for p in t}
        # 9.99 × 18.90 / 25.95 = 7.276; × 46.80 / 25.95 = 18.016; × 187.20 / 25.95 = 72.066.
        self.assertEqual(ng, {"bot.tafs.credits.1000": "7.27", "bot.tafs.credits.3000": "18.01", "bot.tafs.credits.12000": "72.06"})

    def test_no_price_ends_in_98_or_99(self):
        self.store["bot.tafs.credits.1500"]["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"][3]["price"] = money("USD", 10, 0)
        bands = copy.deepcopy(BANDS)
        bands["bands"]["A"]["countries"].append("PA")
        self.store["bot.tafs.credits.1500"]["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"].append(
            {"regionCode": "PA", "availability": "AVAILABLE", "price": money("USD", 31, 999_000_000)})
        t = k.plan("tok", SPEC, bands)
        for c in t[0]["configs"]:
            if "price" in c:
                self.assertFalse(pp.bad_ending(c["currency"], Decimal(c["price"])), c)
        k.check_table(t)
        t[0]["configs"][0]["price"] = "21.99"
        with self.assertRaises(ValueError):
            k.check_table(t)
        # A whole …99 in a currency without cents is refused too, before any call.
        t = k.plan("tok", SPEC, bands)
        jp = next(c for c in t[0]["configs"] if c["region"] == "JP")
        jp["price"], jp["currency"] = "2899", "JPY"
        with self.assertRaises(ValueError) as e:
            k.check_table(t)
        self.assertIn("2899 JPY ends in 98 or 99", str(e.exception))

    def test_a_pack_already_on_play_is_refused_by_the_plan_and_by_create(self):
        self.store["bot.tafs.credits.1000"] = template()
        with self.assertRaises(ValueError):
            self.table()
        del self.store["bot.tafs.credits.1000"]
        t = self.table()
        self.store["bot.tafs.credits.1000"] = template()
        self.calls.clear()
        with self.assertRaises(SystemExit):
            k.create("tok", t)
        self.assertEqual({c[0] for c in self.calls}, {"GET"}, "something was written over a pack Play has")

    def test_create_writes_each_pack_reads_it_back_then_activates(self):
        t = self.table()
        self.calls.clear()
        lines = k.create("tok", t)
        methods = [(c[0], c[1]) for c in self.calls]
        self.assertEqual(methods, [
            ("GET", "/oneTimeProducts/bot.tafs.credits.1000"),
            ("PATCH", "/onetimeproducts/bot.tafs.credits.1000"),
            ("GET", "/oneTimeProducts/bot.tafs.credits.1000"),
            ("POST", "/oneTimeProducts/bot.tafs.credits.1000/purchaseOptions:batchUpdateStates"),
            ("GET", "/oneTimeProducts/bot.tafs.credits.1000")])
        _, _, query, sent = self.calls[1]
        self.assertEqual(query["allowMissing"], ["true"])
        self.assertEqual(query["regionsVersion.version"], ["2026/01"])
        self.assertEqual(sent["productId"], "bot.tafs.credits.1000")
        self.assertEqual(sent["listings"], SPEC["packs"][0]["listings"])
        prices = {c["regionCode"]: c.get("price") for c in sent["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"]}
        self.assertEqual(prices["US"], money("USD", 18, 900_000_000))
        self.assertIsNone(prices["RU"])
        self.assertEqual(lines[-1], "bot.tafs.credits.1000: ACTIVE")
        self.assertEqual(self.store["bot.tafs.credits.1000"]["purchaseOptions"][0]["state"], "ACTIVE")

    def test_a_pack_that_reads_back_wrong_is_never_put_on_sale(self):
        t = self.table()

        def charm(made):
            for c in made["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"]:
                if c["regionCode"] == "US":
                    c["price"] = money("USD", 18, 990_000_000)
        self.charm = charm
        with self.assertRaises(SystemExit) as e:
            k.create("tok", t)
        self.assertIn("US: 18.99 USD, not 18.90 USD", str(e.exception))
        self.assertNotIn("POST", [c[0] for c in self.calls])
        self.assertEqual(self.store["bot.tafs.credits.1000"]["purchaseOptions"][0]["state"], "DRAFT")

    def test_every_pack_reads_back_before_any_is_activated(self):
        spec = copy.deepcopy(SPEC)
        spec["packs"].append({"product": "bot.tafs.credits.3000", "listings": SPEC["packs"][0]["listings"]})
        bands = copy.deepcopy(BANDS)
        bands["products"]["bot.tafs.credits.3000"] = {"kind": "one_time", "prices": {"A-EU": "51", "A": "46.80"}}
        t = k.plan("tok", spec, bands)
        self.calls.clear()
        k.create("tok", t)
        kinds = [c[0] for c in self.calls]
        self.assertLess(max(i for i, m in enumerate(kinds) if m == "PATCH"), kinds.index("POST"))

    def test_create_refuses_a_table_whose_digest_isn_t_the_go_ahead_s(self):
        t = self.table()
        d = tempfile.mkdtemp()
        table = os.path.join(d, "new_packs_table.json")
        with open(table, "w", encoding="utf-8") as f:
            json.dump(t, f)
        old = (k.TABLE, sys.argv, os.environ.get("PLAY_ACCESS_TOKEN"))
        k.TABLE, os.environ["PLAY_ACCESS_TOKEN"] = table, "tok"
        try:
            self.calls.clear()
            sys.argv = ["play_packs.py", "--create", "0" * 16]
            with self.assertRaises(SystemExit) as e:
                k.main()
            self.assertIn(f"digest is {k.digest(t)}, not {'0' * 16}", str(e.exception))
            self.assertEqual(self.calls, [], "Play was called before the digest matched")
            # With the table's own digest, the same run goes ahead.
            sys.argv = ["play_packs.py", "--create", k.digest(t)]
            k.main()
            self.assertEqual(self.store["bot.tafs.credits.1000"]["purchaseOptions"][0]["state"], "ACTIVE")
        finally:
            k.TABLE, sys.argv = old[0], old[1]
            if old[2] is None:
                os.environ.pop("PLAY_ACCESS_TOKEN", None)
            else:
                os.environ["PLAY_ACCESS_TOKEN"] = old[2]

    def test_a_pack_that_doesn_t_read_back_active_fails_the_run(self):
        t = self.table()
        # Play takes the activation, but the option then reads INACTIVE.
        orig = k.urllib.request.urlopen

        def urlopen(req, timeout=0):
            out = orig(req, timeout)
            if req.get_method() == "POST":
                for o in self.store["bot.tafs.credits.1000"]["purchaseOptions"]:
                    o["state"] = "INACTIVE"
            return out
        k.urllib.request.urlopen = urlopen
        with self.assertRaises(SystemExit) as e:
            k.create("tok", t)
        self.assertIn("activated, but Play reads it as INACTIVE", str(e.exception))

    def test_play_holding_more_countries_than_the_table_is_a_mismatch(self):
        t = self.table()

        def extra(made):
            made["purchaseOptions"][0]["regionalPricingAndAvailabilityConfigs"].append(
                {"regionCode": "ZZ", "availability": "AVAILABLE", "price": money("USD", 5, 0)})
        self.charm = extra
        with self.assertRaises(SystemExit) as e:
            k.create("tok", t)
        self.assertIn("Play holds 7 countries, the table 6", str(e.exception))
        self.assertNotIn("POST", [c[0] for c in self.calls])

    def test_the_digest_follows_every_cell(self):
        t = self.table()
        d = k.digest(t)
        self.assertRegex(d, r"^[0-9a-f]{16}$")
        t2 = copy.deepcopy(t)
        t2[0]["configs"][0]["price"] = "21.70"
        self.assertNotEqual(k.digest(t2), d)

    def test_only_its_three_calls(self):
        for method, path in (("GET", "/onetimeproducts/bot.tafs.credits.1000"), ("PATCH", "/onetimeproducts/bot.tafs.credits.1000?updateMask=x"),
                             ("PATCH", "/subscriptions/bot.tafs.solo.monthly?allowMissing=true&x=1"), ("DELETE", "/oneTimeProducts/bot.tafs.credits.1000"),
                             ("POST", "/oneTimeProducts/bot.tafs.credits.1000/purchaseOptions:batchDelete")):
            with self.assertRaises(SystemExit):
                k.call(method, path, "tok")

    def test_the_reviewed_table_in_the_repository_checks_out(self):
        # new_packs_table.json is a packs-plan run's table, as it came out: every cell passes the table check (plain amounts
        # above zero, none ending in 98 or 99), each pack is one new_packs.json names, and none is the pack they're made like.
        with open(k.TABLE, encoding="utf-8") as f:
            table = json.load(f)
        k.check_table(table)
        spec = k.load_packs()
        self.assertEqual([t["product"] for t in table], [p["product"] for p in spec["packs"]])
        for t in table:
            self.assertEqual(t["like"], spec["like"])
            self.assertEqual(t["listings"], next(p["listings"] for p in spec["packs"] if p["product"] == t["product"]))
            self.assertTrue(all("price" in c for c in t["configs"] if c.get("availability") == "AVAILABLE"), t["product"])

    def test_the_packs_file_is_checked(self):
        f = os.path.join(os.path.dirname(os.path.abspath(__file__)), "new_packs.json")
        spec = k.load_packs(f)
        self.assertEqual(spec["like"], "bot.tafs.credits.1500")
        self.assertEqual([p["product"] for p in spec["packs"]], ["bot.tafs.credits.1000", "bot.tafs.credits.3000", "bot.tafs.credits.12000"])
        with open(pp.BANDS, encoding="utf-8") as b:
            bands = json.load(b)
        for p in spec["packs"]:
            self.assertEqual(bands["products"][p["product"]]["kind"], "one_time")
        bad = copy.deepcopy(spec)
        bad["packs"][0]["listings"][0]["title"] = "x" * 56
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
            json.dump(bad, tf)
        with self.assertRaises(ValueError):
            k.load_packs(tf.name)


class Answer:
    def __init__(self, body):
        self.body = body

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self):
        return json.dumps(self.body).encode()


if __name__ == "__main__":
    unittest.main()
