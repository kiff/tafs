"""play_status.py without a network: Play's calls are recorded, and only reads are made."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import play_status as p  # noqa: E402


class PlayStatus(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.real_urlopen = p.urllib.request.urlopen

        tracks = {"tracks": [
            {"track": "production", "releases": [{"name": "128 (1.41.3)", "status": "completed", "versionCodes": ["128"], "countryTargeting": {"countries": ["FR"]}}]},
            {"track": "internal", "releases": [{"name": "131 (1.42.0)", "status": "completed", "versionCodes": ["131"]}]},
            {"track": "wear:internal", "releases": []},
        ]}
        listings = {"listings": [
            {"language": "en-US", "title": "tafs", "fullDescription": "Hand a job to a taf."},
            {"language": "de-DE", "title": "tafs", "shortDescription": "Aufgaben abgeben"},
            {"language": "es-419", "title": "tafs"},
            # Anything that isn't a language code is never printed.
            {"language": "edit_1 secret"}, {"title": "no language"}, "not a listing",
        ]}

        class Answer:
            def __init__(self, body):
                self.body = body

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                import json
                return json.dumps(self.body).encode()

        def urlopen(req, timeout=0):
            path = req.full_url.replace(p.API, "")
            self.calls.append((req.get_method(), path))
            if req.get_method() == "POST":
                return Answer({"id": "edit_1"})
            if req.get_method() == "GET" and path.endswith("/listings"):
                return Answer(listings)
            if req.get_method() == "GET":
                return Answer(tracks)
            return Answer({})

        p.urllib.request.urlopen = urlopen

    def tearDown(self):
        p.urllib.request.urlopen = self.real_urlopen

    def test_it_opens_an_edit_reads_the_tracks_and_deletes_the_edit_unsaved(self):
        tracks, listings = p.read("tok")
        out = p.lines(tracks)
        self.assertEqual([("POST", "/edits"), ("GET", "/edits/edit_1/tracks"), ("GET", "/edits/edit_1/listings"), ("DELETE", "/edits/edit_1")], self.calls)
        self.assertEqual("listing: 3 languages: de-DE, en-US, es-419 (and 3 entries not shown)", p.languages(listings))
        # A three-part code is a language too.
        self.assertEqual("listing: 2 languages: en-US, sr-Latn-RS", p.languages([{"language": "sr-Latn-RS"}, {"language": "en-US"}]))
        self.assertEqual("listing: 0 languages: -", p.languages([]))
        self.assertEqual([
            "internal: 131 (1.42.0) · completed · 131",
            "production: 128 (1.41.3) · completed · 128",
            "wear:internal: no release",
        ], out)

    def test_a_staged_rollout_says_its_share_of_users(self):
        self.assertEqual([
            "production: 160 (1.60.0) · inProgress · 10% of users · 160",
            "production: 159 (1.59.0) · halted · 2.5% of users · 159",
            "production: 158 (1.58.0) · completed · 158",
        ], p.lines([{"track": "production", "releases": [
            {"name": "160 (1.60.0)", "status": "inProgress", "userFraction": 0.1, "versionCodes": ["160"]},
            {"name": "159 (1.59.0)", "status": "halted", "userFraction": 0.025, "versionCodes": ["159"]},
            # A share on a completed release says nothing.
            {"name": "158 (1.58.0)", "status": "completed", "userFraction": 0.5, "versionCodes": ["158"]},
        ]}]))
        # Anything but a fraction of users in (0, 1] says nothing.
        for odd in (None, True, "0.1", 0, -0.2, 1.5, float("nan")):
            self.assertEqual("", p.share({"status": "inProgress", "userFraction": odd}), odd)

    def test_a_completed_production_release_has_its_own_state_under_it(self):
        # Wear 0.4.0 read "completed" on wear:production for four days while Google reviewed it, then rejected it.
        kept = p.read, p.states, p.read_subscriptions
        try:
            asked = []
            p.read = lambda token: asked.append("the edit") or ([{"track": "wear:production", "releases": [{"name": "0.4.0", "status": "completed", "versionCodes": ["400000005"]}]}], [])
            p.states = lambda token: asked.append("the states") or ["production: 1.105.0 · RELEASE_LIFECYCLE_STATE_APPROVED", "wear:production: 0.4.0 · RELEASE_LIFECYCLE_STATE_IN_REVIEW"]
            p.read_subscriptions = lambda token: ["subscription: x"]
            self.assertEqual([
                "wear:production: 0.4.0 · completed · 400000005",
                "review: production: 1.105.0 · RELEASE_LIFECYCLE_STATE_APPROVED",
                "review: wear:production: 0.4.0 · RELEASE_LIFECYCLE_STATE_IN_REVIEW",
                "listing: 0 languages: -",
                "subscription: x",
            ], p.board("tok"))
            self.assertEqual(["the states", "the edit"], asked)
            # A refused read of the states says so, and the rest of the board stands.

            def refused(token):
                raise SystemExit("Play refused the releases' states: 403")
            p.states = refused
            self.assertEqual([
                "wear:production: 0.4.0 · completed · 400000005",
                "review: not read: Play refused the releases' states: 403",
                "listing: 0 languages: -",
                "subscription: x",
            ], p.board("tok"))
        finally:
            p.read, p.states, p.read_subscriptions = kept

    def test_only_track_name_status_and_codes_are_printed(self):
        tracks, listings = p.read("tok")
        text = "\n".join(p.lines(tracks) + [p.languages(listings)])
        self.assertNotIn("edit_1", text)
        self.assertNotIn("FR", text)
        self.assertNotIn("tok", text)
        # The listing's text never: only its languages' codes.
        self.assertNotIn("Hand a job", text)
        self.assertNotIn("Aufgaben", text)
        self.assertNotIn("secret", text)

    def test_it_refuses_any_call_but_the_three_reads(self):
        with self.assertRaises(SystemExit):
            p.call("POST", f"{p.API}/edits/edit_1:validate", "tok")
        with self.assertRaises(SystemExit):
            p.call("PUT", f"{p.API}/edits/edit_1/tracks/internal", "tok", body={})
        # A listing is read, never written: not one language's, nor its images.
        with self.assertRaises(SystemExit):
            p.call("PUT", f"{p.API}/edits/edit_1/listings/en-US", "tok", body={})
        with self.assertRaises(SystemExit):
            p.call("GET", f"{p.API}/edits/edit_1/listings/en-US/phoneScreenshots", "tok")
        # Subscriptions are listed, never one changed or its prices migrated.
        with self.assertRaises(SystemExit):
            p.call("PATCH", f"{p.API}/subscriptions/bot.tafs.solo", "tok", body={})
        with self.assertRaises(SystemExit):
            p.call("POST", f"{p.API}/subscriptions/bot.tafs.solo/basePlans/monthly:migratePrices", "tok", body={})
        self.assertEqual([], self.calls)

    def test_the_edit_is_deleted_even_when_the_read_fails(self):
        real = p.call

        def failing(method, url, token, body=None):
            if method == "GET":
                raise SystemExit("Play answered 500")
            return real(method, url, token, body)

        p.call = failing
        try:
            with self.assertRaises(SystemExit):
                p.read("tok")
        finally:
            p.call = real
        self.assertEqual(("DELETE", "/edits/edit_1"), self.calls[-1])

    def test_a_refusal_says_the_step_and_code_only(self):
        def refusing(req, timeout=0):
            import io
            raise p.urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, io.BytesIO(b'{"error":{"message":"edit_9 of dev.kiff.tafs, token abc"}}'))

        p.urllib.request.urlopen = refusing
        with self.assertRaises(SystemExit) as said:
            p.call("GET", f"{p.API}/edits/edit_9/tracks", "abc")
        self.assertEqual("Play answered 403 while reading the tracks", str(said.exception))

    def test_each_subscription_says_in_how_many_countries_it_is_offered(self):
        subs = [
            {"productId": "bot.tafs.solo", "basePlans": [
                {"basePlanId": "monthly", "state": "ACTIVE", "otherRegionsConfig": {"newSubscriberAvailability": True},
                 "regionalConfigs": [{"regionCode": "FR", "newSubscriberAvailability": True, "price": {"units": "12"}},
                                     {"regionCode": "DE", "newSubscriberAvailability": True},
                                     {"regionCode": "US", "newSubscriberAvailability": False},
                                     {"regionCode": "JP"}]},
            ]},
            {"productId": "bot.tafs.solo.max", "basePlans": [{"basePlanId": "monthly", "state": "DRAFT"}]},
            {"productId": "bot.tafs.empty"},
            {"productId": "bad id; DROP", "basePlans": [{"basePlanId": "x y", "state": "ACTIVE"}]},
            "not a subscription",
        ]
        out = p.offers(subs)
        self.assertEqual([
            "subscription: ? · ? · ACTIVE · offered in 0 of 0 countries",
            "subscription: bot.tafs.empty · no base plan",
            "subscription: bot.tafs.solo · monthly · ACTIVE · offered in 2 of 4 countries · and new countries",
            "subscription: bot.tafs.solo.max · monthly · DRAFT · offered in 0 of 0 countries",
        ], out)
        text = "\n".join(out)
        for hidden in ("FR", "DE", "JP", "12", "DROP"):
            self.assertNotIn(hidden, text)
        self.assertEqual(["subscription: none"], p.offers([]))

    def test_a_refused_subscriptions_read_is_one_line_not_the_end_of_the_board(self):
        def refusing(req, timeout=0):
            import io
            raise p.urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, io.BytesIO(b"{}"))

        p.urllib.request.urlopen = refusing
        self.assertEqual(["subscription: Play answered 403 while reading the subscriptions"], p.read_subscriptions("tok"))

    def test_the_file_never_names_plays_save_call(self):
        with open(p.__file__, encoding="utf-8") as f:
            self.assertNotIn("commit", f.read())


class PlayStore(unittest.TestCase):
    """--store and --states: the releases' lifecycle states, read with no edit; the countries from one deleted edit."""

    def setUp(self):
        self.calls = []
        self.real_urlopen = p.urllib.request.urlopen
        self.answers = {
            "/tracks/production/releases": {"releases": [
                {"releaseName": "186 (1.2.7)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_IN_REVIEW"},
                {"releaseName": "184 (1.2.6)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_PUBLISHED"}]},
            "/tracks/wear:production/releases": {"releases": [
                {"releaseName": "400000017 (0.4.12)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_PUBLISHED"}]},
            "/edits/edit_9/countryAvailability/production": {"countries": [{"countryCode": c} for c in ("FR", "DE", "PT")], "restOfWorld": False},
        }
        test = self

        class Answer:
            def __init__(self, body):
                self.body = body

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                import json
                return json.dumps(self.body).encode()

        def urlopen(req, timeout=0):
            path = req.full_url.replace(p.API, "")
            test.calls.append((req.get_method(), path))
            if req.get_method() == "POST":
                return Answer({"id": "edit_9"})
            return Answer(test.answers.get(path, {}))

        p.urllib.request.urlopen = urlopen

    def tearDown(self):
        p.urllib.request.urlopen = self.real_urlopen

    def test_only_a_published_release_is_live(self):
        out = p.store("t")
        self.assertEqual(out, {"phone": {"live": True, "version": "1.2.6", "next": {"version": "1.2.7", "state": "in_review"}}, "wear": {"live": True, "version": "0.4.12"}, "countries": 3})

    def test_the_newest_published_release_is_the_one_shown_whatever_the_order(self):
        self.answers["/tracks/production/releases"] = {"releases": [
            {"releaseName": "180 (1.2.2)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_PUBLISHED", "activeArtifacts": [{"versionCode": 180}]},
            {"releaseName": "184 (1.2.6)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_PUBLISHED", "activeArtifacts": [{"versionCode": "184"}]},
            {"releaseName": "186 (1.2.7)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_IN_REVIEW", "activeArtifacts": [{"versionCode": 186}]}]}
        self.assertEqual(p.store("t", kept_countries=110)["phone"],
                         {"live": True, "version": "1.2.6", "next": {"version": "1.2.7", "state": "in_review"}})

    def test_in_review_approved_or_refused_is_never_live(self):
        for state in ("IN_REVIEW", "APPROVED_NOT_PUBLISHED", "NOT_APPROVED", "DRAFT", "NOT_SENT_FOR_REVIEW"):
            self.answers["/tracks/wear:production/releases"] = {"releases": [
                {"releaseName": "400000000 (0.4.0)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_" + state}]}
            self.assertIs(p.store("t")["wear"]["live"], False, state)

    def test_what_the_newest_release_waits_for(self):
        for state, said in (("IN_REVIEW", "in_review"), ("APPROVED_NOT_PUBLISHED", "approved"), ("NOT_APPROVED", "refused"),
                            ("A_STATE_OF_TOMORROW", "unknown"), ("DRAFT", None), ("NOT_SENT_FOR_REVIEW", None), ("PUBLISHED", None)):
            # Listed last and with no artifact: its name says that it's the newest.
            self.answers["/tracks/production/releases"] = {"releases": [
                {"releaseName": "184 (1.2.6)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_PUBLISHED", "activeArtifacts": [{"versionCode": 184}]},
                {"releaseName": "186 (1.2.7)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_" + state}]}
            self.assertEqual(p.store("t")["phone"].get("next"), said and {"version": "1.2.7", "state": said}, state)

    def test_an_older_refused_release_says_nothing(self):
        self.answers["/tracks/production/releases"] = {"releases": [
            {"releaseName": "183 (1.2.5)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_NOT_APPROVED", "activeArtifacts": [{"versionCode": 183}]},
            {"releaseName": "184 (1.2.6)", "releaseLifecycleState": "RELEASE_LIFECYCLE_STATE_PUBLISHED", "activeArtifacts": [{"versionCode": 184}]}]}
        self.assertNotIn("next", p.store("t")["phone"])

    def test_the_states_are_read_with_no_edit(self):
        p.store("t", kept_countries=110)
        self.assertEqual(self.calls, [("GET", "/tracks/production/releases"), ("GET", "/tracks/wear:production/releases")])
        self.assertEqual(p.store("t", kept_countries=110)["countries"], 110)

    def test_the_countries_edit_is_deleted_unsaved(self):
        p.store("t")
        self.assertEqual(self.calls[2:], [("POST", "/edits"), ("GET", "/edits/edit_9/countryAvailability/production"), ("DELETE", "/edits/edit_9")])

    def test_the_countries_path_has_plays_own_case(self):
        # Play's path is case-sensitive: "countryAvailability", as its API names the resource. The lowercase path answered
        # 404, so stores.json was never written; the allow-list refuses it, so it can't come back unnoticed.
        allowed = lambda path: any(m == "GET" and shape.match(path) for m, shape in p.ALLOWED)
        self.assertTrue(allowed("/edits/edit_9/countryAvailability/production"))
        self.assertFalse(allowed("/edits/edit_9/countryavailability/production"))

    def test_countries_that_arent_a_plain_list_stop_the_read(self):
        self.answers["/edits/edit_9/countryAvailability/production"] = {"countries": [], "restOfWorld": True}
        with self.assertRaises(SystemExit):
            p.store("t")
        self.assertEqual(self.calls[-1], ("DELETE", "/edits/edit_9"))

    def test_a_live_phone_in_no_country_stops_the_read(self):
        # Each refusal on its own: no country (or none that's a plain code) is never a live phone's count.
        for got in ({"countries": [], "restOfWorld": False}, {"countries": [{"countryCode": "fr"}, {}], "restOfWorld": False}):
            self.answers["/edits/edit_9/countryAvailability/production"] = got
            with self.assertRaises(SystemExit):
                p.store("t")
            self.assertEqual(self.calls[-1], ("DELETE", "/edits/edit_9"))

    def test_no_live_phone_means_no_countries(self):
        self.answers["/tracks/production/releases"] = {"releases": []}
        self.assertEqual(p.store("t")["countries"], 0)
        self.assertNotIn(("POST", "/edits"), self.calls)

    def test_states_print_only_name_and_state(self):
        self.answers["/tracks/production/releases"]["releases"].append({"releaseName": "x", "releaseLifecycleState": "<b>", "activeArtifacts": [{"versionCode": 1}]})
        lines = p.states("t")
        self.assertEqual(lines[:2], ["production: 1.2.7 · RELEASE_LIFECYCLE_STATE_IN_REVIEW", "production: 1.2.6 · RELEASE_LIFECYCLE_STATE_PUBLISHED"])
        self.assertEqual(lines[2], "production: x · ?")
        self.assertEqual(lines[3], "wear:production: 0.4.12 · RELEASE_LIFECYCLE_STATE_PUBLISHED")

    def test_only_the_two_production_tracks_are_read(self):
        with self.assertRaises(SystemExit):
            p.call("GET", p.API + "/tracks/internal/releases", "t")


if __name__ == "__main__":
    unittest.main()
