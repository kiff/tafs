"""The rule a pull request merges by itself on: each condition, broken in turn."""
import contextlib
import io
import json
import os
import re
import subprocess
import unittest
from unittest import mock

import automerge

with open(automerge.CONFIG, encoding="utf-8") as f:
    CONFIG = json.load(f)

HEAD = "a" * 40
REPO = {"full_name": "kiff/tafs"}


def pr(**over):
    base = {
        "state": "open", "draft": False, "mergeable": True, "title": "iOS: a line", "labels": [],
        "user": {"login": "kiff-qa"},
        "base": {"ref": "main", "repo": REPO},
        "head": {"ref": "claude/ios-line", "sha": HEAD, "repo": REPO},
    }
    base.update(over)
    return base


FILES = ["ios/Tafs/Views/TafsBar.swift", "ios/TafsTests/BarTests.swift", "docs/ios-app.md", "changes/claude-ios-line.md"]
# When the latest commit's first check suite was made, and a time after it.
SUITE, AFTER, BEFORE = "2026-01-05T10:00:00Z", "2026-01-05T10:20:00Z", "2026-01-05T09:50:00Z"
APPROVAL = [{"user": {"login": "agentgabo"}, "state": "APPROVED", "commit_id": HEAD, "submitted_at": AFTER}]
# A second listed reviewer, by the config's own list: the rule needs two approvals.
SECOND = CONFIG["reviewers"][-1]
FIRST, AUTHOR, THIRD = APPROVAL[0]["user"]["login"], pr()["user"]["login"], CONFIG["reviewers"][1]
APPROVALS = APPROVAL + [{"user": {"login": SECOND}, "state": "APPROVED", "commit_id": HEAD, "submitted_at": AFTER}]


def run(name, workflow="iOS", conclusion="success", status="completed"):
    """A check run on the latest commit, as `read` gives it: with its workflow and its suite's time."""
    return {"name": name, "status": status, "conclusion": conclusion, "workflow": workflow, "suite_created_at": SUITE}


def yes(who, at=AFTER, commit=HEAD):
    return {"user": {"login": who}, "state": "APPROVED", "commit_id": commit, "submitted_at": at}


CHECKS = [
    run("test"),
    run("ui-tests (host-blocked)"),
    run("ipad", conclusion="skipped"),
    run("references", workflow="References"),
]
ANDROID_CHECKS = [run("test", "Android"), run("ui", "Android"), run("references", workflow="References")]


class Decide(unittest.TestCase):
    def decide(self, p=None, files=FILES, reviews=APPROVALS, checks=CHECKS, hold="", events=()):
        return automerge.decide(p or pr(), files, reviews, checks, CONFIG, hold, events)

    def test_a_green_approved_pull_request_in_one_lane_merges(self):
        self.assertEqual(self.decide(), (True, "ios", ""))
        android = ["android/app/src/main/kotlin/A.kt", "docs/android-app.md"]
        qa = [yes(AUTHOR), yes(SECOND)]
        self.assertEqual(self.decide(pr(user={"login": "gabosarmiento"}), files=android, reviews=qa, checks=ANDROID_CHECKS), (True, "android", ""))

    def test_a_file_outside_the_lanes_waits(self):
        for name in ["runtime/src/cloud/handler.ts", "app/strings/en.json", ".github/workflows/ios.yml", ".github/automerge.json",
                     "scripts/automerge.py", "docs/drive.md", "docs/api.md", "CHANGELOG.md", "README.md", "iosx/A.swift", "docs/ios-app.md.bak"]:
            ok, _, why = self.decide(files=FILES + [name])
            self.assertFalse(ok, name)
            self.assertIn(name, why)

    def test_two_lanes_in_one_pull_request_wait(self):
        ok, _, why = self.decide(files=["ios/A.swift", "android/app/B.kt"])
        self.assertFalse(ok)
        self.assertIn("more than one lane", why)

    def test_only_its_own_fragment_is_allowed_under_changes(self):
        self.assertTrue(self.decide(files=["ios/A.swift", "changes/claude-ios-line.md"])[0])
        for other in ["changes/another-branch.md", "changes/README.md", "changes/claude-ios-line.md.txt"]:
            self.assertFalse(self.decide(files=["ios/A.swift", other])[0], other)
        # The fragment alone, or nothing at all, is no lane's work.
        self.assertFalse(self.decide(files=["changes/claude-ios-line.md"])[0])
        self.assertFalse(self.decide(files=[])[0])

    def test_it_needs_an_approval_of_its_latest_commit(self):
        self.assertFalse(self.decide(reviews=[])[0])
        stale = [yes(FIRST, commit="b" * 40), yes(SECOND, commit="b" * 40)]
        self.assertEqual(self.decide(reviews=stale)[2], "no listed reviewer approved its latest commit after its checks started")
        commented = [{"user": {"login": "agentgabo"}, "state": "COMMENTED", "commit_id": HEAD, "submitted_at": AFTER}]
        self.assertFalse(self.decide(reviews=commented + APPROVALS[1:])[0])

    def test_it_needs_two_listed_reviewers_each_its_own_login(self):
        self.assertEqual(CONFIG["approvals"], 2)
        self.assertEqual(self.decide(reviews=APPROVAL), (False, "ios", "1 of the 2 listed reviewers it needs approved its latest commit"))
        # The same login twice is one approval.
        self.assertFalse(self.decide(reviews=APPROVAL + [yes(FIRST)])[0])
        # The author's own approval and a stranger's add none.
        self.assertFalse(self.decide(reviews=APPROVAL + [yes(AUTHOR)])[0])
        self.assertFalse(self.decide(reviews=APPROVAL + [yes("someone-else")])[0])
        # One of the two on an earlier commit: one is left.
        self.assertFalse(self.decide(reviews=APPROVAL + [yes(SECOND, commit="b" * 40)])[0])
        self.assertTrue(self.decide(reviews=APPROVALS)[0])

    def test_an_approval_counts_only_after_its_latest_commits_checks_started(self):
        early = [yes(FIRST), yes(SECOND, at=BEFORE)]
        self.assertEqual(self.decide(reviews=early)[2], "1 of the 2 listed reviewers it needs approved its latest commit")
        self.assertFalse(self.decide(reviews=[yes(FIRST, at=BEFORE), yes(SECOND, at=BEFORE)])[0])
        # One given right as the suite was made counts; one with no time doesn't.
        self.assertTrue(self.decide(reviews=[yes(FIRST), yes(SECOND, at=SUITE)])[0])
        untimed = [yes(FIRST), {"user": {"login": SECOND}, "state": "APPROVED", "commit_id": HEAD}]
        self.assertFalse(self.decide(reviews=untimed)[0])
        # Checks with no suite's time (none of them from a workflow): no approval can be placed after them.
        bare = [{k: v for k, v in c.items() if k != "suite_created_at"} for c in CHECKS]
        self.assertEqual(self.decide(checks=bare)[2], "no listed reviewer approved its latest commit after its checks started")
        # The earliest suite is the one: a later workflow's suite doesn't move it.
        late = CHECKS + [dict(run("strings", workflow="Strings"), suite_created_at="2026-01-05T11:00:00Z")]
        self.assertTrue(self.decide(checks=late)[0])
        # A named reviewer's approval from before the checks started doesn't count either.
        asked = pr(requested_reviewers=[{"login": "kiff-admin"}])
        self.assertFalse(self.decide(asked, reviews=APPROVALS + [yes("kiff-admin", at=BEFORE)])[0])
        self.assertTrue(self.decide(asked, reviews=APPROVALS + [yes("kiff-admin")])[0])

    def test_the_author_and_strangers_dont_approve_it(self):
        own = [yes(AUTHOR), yes(SECOND)]
        self.assertFalse(self.decide(reviews=own)[0], "the author's own account")
        stranger = [yes("someone-else"), yes(SECOND)]
        self.assertFalse(self.decide(reviews=stranger)[0])

    def test_changes_requested_stops_it_until_that_reviewer_approves(self):
        asked = APPROVALS + [{"user": {"login": "gabosarmiento"}, "state": "CHANGES_REQUESTED", "commit_id": HEAD}]
        self.assertEqual(self.decide(reviews=asked)[2], "a reviewer asked for changes")
        settled = asked + [yes(THIRD)]
        self.assertTrue(self.decide(reviews=settled)[0])
        # A later comment from the one who approved doesn't take the approval back.
        self.assertTrue(self.decide(reviews=APPROVALS + [{"user": {"login": "agentgabo"}, "state": "COMMENTED", "commit_id": HEAD}])[0])

    def test_every_reviewer_still_asked_must_approve_its_latest_commit(self):
        # Two asked, one approved: the other is still asked, and it waits for them.
        asked = pr(requested_reviewers=[{"login": "kiff-qa"}], user={"login": "build-qa"})
        self.assertEqual(self.decide(asked)[2], "it waits for kiff-qa to approve its latest commit")
        both = APPROVALS + [yes(AUTHOR)]
        self.assertTrue(self.decide(asked, reviews=both)[0])
        # Someone asked who isn't a listed reviewer is waited for too, though their approval
        # alone never merges it.
        other = pr(requested_reviewers=[{"login": "kiff-admin"}])
        self.assertEqual(self.decide(other)[2], "it waits for kiff-admin to approve its latest commit")
        theirs = [yes("kiff-admin")]
        self.assertEqual(self.decide(other, reviews=theirs)[2], "no listed reviewer approved its latest commit after its checks started")
        self.assertTrue(self.decide(other, reviews=APPROVALS + theirs)[0])

    def test_a_reviewer_asked_before_who_only_commented_is_still_waited_for(self):
        # GitHub stops listing a reviewer as asked once they leave any review, a comment too:
        # the request in the events still names them.
        asked = [{"event": "review_requested", "requested_reviewer": {"login": "agentgabo"}},
                 {"event": "review_requested", "requested_reviewer": {"login": "kiff-qa"}}]
        p = pr(user={"login": "build-qa"})
        commented = APPROVALS + [{"user": {"login": "kiff-qa"}, "state": "COMMENTED", "commit_id": HEAD}]
        self.assertEqual(self.decide(p, reviews=commented, events=asked)[2], "it waits for kiff-qa to approve its latest commit")
        # Their approval of an earlier commit isn't one of the latest.
        stale = APPROVALS + [yes(AUTHOR, commit="b" * 40)]
        self.assertFalse(self.decide(p, reviews=stale, events=asked)[0])
        # A dismissed approval is no approval.
        dismissed = stale[:2] + [{"user": {"login": "kiff-qa"}, "state": "DISMISSED", "commit_id": HEAD}]
        self.assertFalse(self.decide(p, reviews=dismissed, events=asked)[0])
        self.assertTrue(self.decide(p, reviews=commented + [yes(AUTHOR)], events=asked)[0])
        # A request taken back names them no more, and asking again names them again.
        removed = asked + [{"event": "review_request_removed", "requested_reviewer": {"login": "kiff-qa"}}]
        self.assertTrue(self.decide(p, reviews=APPROVALS, events=removed)[0])
        again = removed + [{"event": "review_requested", "requested_reviewer": {"login": "kiff-qa"}}]
        self.assertFalse(self.decide(p, reviews=APPROVALS, events=again)[0])
        # Other events, and a team's request (no reviewer in it), name no one.
        noise = [{"event": "labeled"}, {"event": "review_requested", "requested_team": {"slug": "x"}}]
        self.assertTrue(self.decide(p, events=noise)[0])

    def test_a_listed_reviewer_who_reviewed_is_waited_for_and_a_stranger_isnt(self):
        commented = APPROVALS + [{"user": {"login": "gabosarmiento"}, "state": "COMMENTED", "commit_id": HEAD}]
        self.assertEqual(self.decide(reviews=commented)[2], "it waits for gabosarmiento to approve its latest commit")
        # Anyone can leave a review on a public repository: a stranger's names no one.
        stranger = APPROVALS + [{"user": {"login": "someone-else"}, "state": "COMMENTED", "commit_id": HEAD}]
        self.assertTrue(self.decide(reviews=stranger)[0])
        self.assertTrue(self.decide(reviews=APPROVALS + [{"user": {"login": "someone-else"}, "state": "CHANGES_REQUESTED", "commit_id": HEAD}])[0])
        # The author's own comment names no one either.
        own = APPROVALS + [{"user": {"login": "kiff-qa"}, "state": "COMMENTED", "commit_id": HEAD}]
        self.assertTrue(self.decide(reviews=own)[0])

    def test_a_named_reviewer_asking_for_changes_stops_it(self):
        asked = pr(requested_reviewers=[{"login": "kiff-admin"}])
        changes = APPROVALS + [{"user": {"login": "kiff-admin"}, "state": "CHANGES_REQUESTED", "commit_id": HEAD}]
        self.assertEqual(self.decide(asked, reviews=changes)[2], "a reviewer asked for changes")

    def test_a_team_asked_or_events_that_cant_be_read_wait(self):
        team = pr(requested_teams=[{"slug": "maintainers"}])
        self.assertEqual(self.decide(team)[2], "a team is asked to review it")
        self.assertEqual(self.decide(events=None)[2], "its review requests couldn't be read")

    def test_every_check_must_have_finished_and_passed(self):
        self.assertFalse(self.decide(checks=[])[0])
        running = CHECKS + [run("ui", status="in_progress", conclusion=None)]
        self.assertEqual(self.decide(checks=running)[2], "ui hasn't finished")
        for bad in ["failure", "cancelled", "timed_out", "action_required", None]:
            failed = CHECKS + [run("ui", conclusion=bad)]
            self.assertFalse(self.decide(checks=failed)[0], bad)

    def test_the_lanes_own_tests_must_have_run_not_only_the_quick_checks(self):
        # Right after a push, the quick checks finish before the app's tests have even started.
        quick = [run("references", workflow="References"), run("strings", workflow="Strings"),
                 run("changelog", workflow="References")]
        self.assertEqual(self.decide(checks=quick), (False, "ios", "its lane's iOS/test hasn't run on its latest commit"))
        # Skipped isn't run.
        skipped = quick + [run("test", conclusion="skipped"), run("ui-tests (host-blocked)")]
        self.assertFalse(self.decide(checks=skipped)[0])
        self.assertTrue(self.decide(checks=quick + [run("test"), run("ui-tests (host-blocked)")])[0])
        # Android's are its unit tests and its screens' tests: both.
        android, qa = ["android/app/src/main/kotlin/A.kt"], APPROVALS
        author = pr(user={"login": "gabosarmiento"})
        unit = quick + [run("test", "Android")]
        self.assertEqual(self.decide(author, files=android, reviews=qa, checks=unit)[2], "its lane's Android/ui hasn't run on its latest commit")
        self.assertTrue(self.decide(author, files=android, reviews=qa, checks=unit + [run("ui", "Android")])[0])
        # A change to the app's page in docs/ alone starts no app tests, and waits for none.
        self.assertTrue(self.decide(files=["docs/ios-app.md", "changes/claude-ios-line.md"], checks=quick)[0])

    def test_a_hold_stops_everything(self):
        self.assertEqual(self.decide(hold="the evals are running")[2], "merging is on hold: the evals are running")
        labelled = pr(labels=[{"name": "hold-merge"}])
        self.assertFalse(self.decide(labelled)[0])

    def test_the_hold_label_refuses_a_pull_request_that_would_otherwise_merge(self):
        # A maintainer holding a pull request puts this label on it: the label is the stop, by this name.
        self.assertEqual(CONFIG["hold_label"], "hold-merge")
        self.assertTrue(self.decide()[0])
        for labels in ([{"name": "hold-merge"}], [{"name": "ios"}, {"name": "hold-merge"}]):
            self.assertEqual(self.decide(pr(labels=labels)), (False, None, "it carries the hold-merge label"))
        # Android's lane the same, with its own tests green.
        android = ["android/app/src/main/kotlin/A.kt"]
        self.assertTrue(self.decide(pr(user={"login": THIRD}), files=android, checks=ANDROID_CHECKS)[0])
        held = pr(user={"login": THIRD}, labels=[{"name": "hold-merge"}])
        self.assertEqual(self.decide(held, files=android, checks=ANDROID_CHECKS), (False, None, "it carries the hold-merge label"))
        # Another label isn't the hold.
        self.assertTrue(self.decide(pr(labels=[{"name": "hold"}, {"name": "merge"}]))[0])

    def test_a_file_a_release_starts_from_waits_for_a_maintainer(self):
        author, code = pr(user={"login": THIRD}), "android/app/src/main/kotlin/A.kt"
        self.assertTrue(self.decide(author, files=[code], checks=ANDROID_CHECKS)[0])
        for build in ["android/app/build.gradle.kts", "android/wear/build.gradle.kts", "android/watchlink/build.gradle.kts"]:
            self.assertEqual(self.decide(author, files=[code, build], checks=ANDROID_CHECKS),
                             (False, None, f"{build} can start or change a release"))
            # Alone, or listed before the app's code: the same.
            self.assertFalse(self.decide(author, files=[build, code], checks=ANDROID_CHECKS)[0])
            self.assertFalse(self.decide(author, files=[build], checks=ANDROID_CHECKS)[0])

    def test_every_build_file_that_sets_a_versioncode_is_a_release_file(self):
        # Android's version job sends a build to Play when a merge raises a form's versionCode: each file
        # that sets one must be in `release`, or a merge by itself could start a release.
        root = os.path.dirname(automerge.HERE)
        setters = []
        for folder, _, names in os.walk(os.path.join(root, "android")):
            for name in names:
                if name.endswith((".kts", ".gradle")):
                    path = os.path.join(folder, name)
                    with open(path, encoding="utf-8") as f:
                        if re.search(r"^\s*versionCode\s*=", f.read(), re.M):
                            setters.append(os.path.relpath(path, root).replace(os.sep, "/"))
        self.assertIn("android/app/build.gradle.kts", setters)
        self.assertIn("android/wear/build.gradle.kts", setters)
        with open(os.path.join(root, ".github", "workflows", "android.yml"), encoding="utf-8") as f:
            forms = re.findall(r"\$\(raised (\w+)\)", f.read())
        self.assertEqual(sorted(forms), ["app", "wear"])
        for path in setters + [f"android/{form}/build.gradle.kts" for form in forms]:
            with self.subTest(path=path):
                self.assertEqual(automerge.lane_of([path], "claude/x", CONFIG)[2], f"{path} can start or change a release")

    def test_what_a_release_runs_with_its_keys_waits_for_a_maintainer(self):
        # Android's release and wear-release jobs build with Gradle and upload with the Play scripts, holding
        # the upload key and Play's access: each file they run, and Gradle's own build files, is a release file.
        root = os.path.dirname(automerge.HERE)
        with open(os.path.join(root, ".github", "workflows", "android.yml"), encoding="utf-8") as f:
            workflow = f.read()
        jobs = re.split(r"\n  (?=[a-z][a-z-]*:\n)", workflow)
        release = [j for j in jobs if j.startswith(("release:", "wear-release:"))]
        self.assertEqual(len(release), 2)
        ran = set()
        for job in release:
            ran |= {"android/" + p for p in re.findall(r"(?<![\w/.-])(play/[\w./-]+\.(?:py|sh))", job)}
            if "./gradlew" in job:
                ran.add("android/gradlew")
        self.assertIn("android/play/play_internal.py", ran)
        self.assertIn("android/gradlew", ran)
        build = ["android/build.gradle.kts", "android/settings.gradle.kts", "android/gradle.properties",
                 "android/gradle/libs.versions.toml", "android/gradle/wrapper/gradle-wrapper.properties",
                 "android/gradlew.bat", "android/release.sh", "android/make-upload-key.sh"]
        for path in sorted(ran) + build:
            with self.subTest(path=path):
                self.assertTrue(os.path.exists(os.path.join(root, path)), path)
                self.assertEqual(automerge.lane_of([path], "claude/x", CONFIG)[2], f"{path} can start or change a release")
        # The app's own code and its tests still merge by themselves.
        for path in ["android/app/src/main/kotlin/A.kt", "android/app/src/test/kotlin/B.kt", "android/wear/src/main/kotlin/C.kt"]:
            self.assertEqual(automerge.lane_of([path], "claude/x", CONFIG)[:2], ("android", True))

    def test_only_an_open_ready_pull_request_of_this_repository_against_main(self):
        for change in [{"state": "closed"}, {"draft": True}, {"mergeable": False}, {"mergeable": None},
                       {"base": {"ref": "release", "repo": REPO}},
                       {"head": {"ref": "claude/ios-line", "sha": HEAD, "repo": {"full_name": "someone/tafs"}}},
                       {"user": {"login": "dependabot[bot]"}}, {"user": {"login": "someone-else"}}]:
            self.assertFalse(self.decide(pr(**change))[0], change)

    def test_the_config_lists_no_lane_beyond_the_two_apps(self):
        self.assertEqual(sorted(CONFIG["lanes"]), ["android", "ios"])
        self.assertEqual(CONFIG["lanes"]["ios"], ["ios/", "docs/ios-app.md"])
        self.assertEqual(CONFIG["lanes"]["android"], ["android/", "docs/android-app.md"])
        self.assertEqual(CONFIG["required"], {"ios": ["iOS/test", "iOS/ui-tests (host-blocked)"], "android": ["Android/test", "Android/ui"]})
        self.assertEqual(CONFIG["release"], ["android/*/build.gradle.kts", "android/*.gradle.kts", "android/gradle.properties",
                                             "android/gradle/*", "android/gradlew*", "android/play/*", "android/*.sh"])

    def test_the_ui_tests_are_required_and_a_skipped_or_missing_one_waits(self):
        # The iPhone's screens' tests, skipped (no screen changed, or the change couldn't be told) or not
        # there at all: the change hasn't had them, and it waits for a maintainer.
        unit = [c for c in CHECKS if c["name"] != "ui-tests (host-blocked)"]
        self.assertEqual(self.decide(checks=unit)[2], "its lane's iOS/ui-tests (host-blocked) hasn't run on its latest commit")
        self.assertEqual(self.decide(checks=unit + [run("ui-tests (host-blocked)", conclusion="skipped")])[2],
                         "its lane's iOS/ui-tests (host-blocked) hasn't run on its latest commit")
        # Android's screens' tests, the same.
        author, files = pr(user={"login": THIRD}), ["android/app/src/main/kotlin/A.kt"]
        no_ui = [c for c in ANDROID_CHECKS if c["name"] != "ui"]
        self.assertFalse(self.decide(author, files=files, checks=no_ui)[0])
        self.assertFalse(self.decide(author, files=files, checks=no_ui + [run("ui", "Android", conclusion="skipped")])[0])

    def test_a_required_job_is_its_own_workflows_never_another_of_the_same_name(self):
        # Chrome's, tafs cloud's and Android's jobs are named "test" too.
        others = [c for c in CHECKS if c["name"] != "test"] + [run("test", "Chrome"), run("test", "Android")]
        self.assertEqual(self.decide(checks=others)[2], "its lane's iOS/test hasn't run on its latest commit")
        # A check with no workflow (another app's, or one whose run couldn't be matched) is none of them.
        bare = [c for c in CHECKS if c["name"] != "test"] + [dict(name="test", status="completed", conclusion="success", suite_created_at=SUITE)]
        self.assertFalse(self.decide(checks=bare)[0])
        self.assertTrue(self.decide(checks=CHECKS)[0])


class Pass(unittest.TestCase):
    """One run over the open pull requests, with GitHub's answers made up."""

    def run_pass(self, answers, argv=()):
        """Runs `main` with `answers` for GitHub: a path's start → what it answers, or an
        error to raise. Returns (exit code, what it printed, the merges it made)."""
        merged = []

        def gh(*args):
            if args[0] == "-X":
                refusal = answers.get("PUT " + args[2])
                if refusal is not None:
                    raise refusal
                merged.append(args[2])
                return {"merged": True}
            for start, answer in answers.items():
                if args[0].startswith(start):
                    if isinstance(answer, Exception):
                        raise answer
                    return answer
            raise AssertionError(f"not answered: {args[0]}")

        env = {"GITHUB_REPOSITORY": "kiff/tafs", "AUTOMERGE": "on"}
        out = io.StringIO()
        with mock.patch.object(automerge, "gh", gh), mock.patch.dict(os.environ, env, clear=True), contextlib.redirect_stdout(out):
            code = automerge.main(list(argv))
        return code, out.getvalue().splitlines(), merged

    def answers(self, numbers, broken=()):
        """Open pull requests `numbers`, each green and approved, with `broken` failing to read."""
        failed = subprocess.CalledProcessError(1, ["gh", "api"], stderr="HTTP 502")
        out = {"repos/kiff/tafs/pulls?state=open": [{"number": n} for n in numbers]}
        for n in numbers:
            out[f"repos/kiff/tafs/pulls/{n}/files"] = [{"filename": f} for f in FILES]
            out[f"repos/kiff/tafs/pulls/{n}/reviews"] = APPROVALS
            out[f"repos/kiff/tafs/issues/{n}/events"] = []
            out[f"repos/kiff/tafs/pulls/{n}"] = failed if n in broken else pr()
        out[f"repos/kiff/tafs/commits/{HEAD}/check-runs"] = {"check_runs": self.github_checks()}
        out[f"repos/kiff/tafs/actions/runs?head_sha={HEAD}"] = {"workflow_runs": [
            {"check_suite_id": 11, "name": "iOS", "created_at": SUITE},
            {"check_suite_id": 12, "name": "References", "created_at": "2026-01-05T10:00:05Z"}]}
        return out

    @staticmethod
    def github_checks():
        """The check runs as GitHub gives them: each names its suite, never its workflow."""
        suite = {"iOS": 11, "References": 12}
        return [{"name": c["name"], "status": c["status"], "conclusion": c["conclusion"], "check_suite": {"id": suite[c["workflow"]]}}
                for c in CHECKS]

    def test_each_check_is_read_with_its_workflow_and_its_suites_time(self):
        answers = self.answers([772])
        with mock.patch.object(automerge, "gh", lambda path: next(a for s, a in answers.items() if path.startswith(s))):
            _, _, _, _, checks = automerge.read("kiff/tafs", 772)
        self.assertEqual([(c["name"], c["workflow"], c["suite_created_at"]) for c in checks],
                         [("test", "iOS", SUITE), ("ui-tests (host-blocked)", "iOS", SUITE), ("ipad", "iOS", SUITE),
                          ("references", "References", "2026-01-05T10:00:05Z")])
        # A check whose suite is no workflow's (another app's) gets neither.
        answers[f"repos/kiff/tafs/commits/{HEAD}/check-runs"] = {"check_runs": [{"name": "deploy", "status": "completed", "conclusion": "success", "check_suite": {"id": 99}}]}
        with mock.patch.object(automerge, "gh", lambda path: next(a for s, a in answers.items() if path.startswith(s))):
            _, _, _, _, checks = automerge.read("kiff/tafs", 772)
        self.assertNotIn("workflow", checks[0])
        self.assertNotIn("suite_created_at", checks[0])

    def test_a_pull_request_that_cant_be_read_is_skipped_and_the_next_still_merges(self):
        code, lines, merged = self.run_pass(self.answers([772, 773], broken=[772]))
        self.assertEqual(lines, ["#772: couldn't be read, skipped", "#773: merged (ios)"])
        self.assertEqual(merged, ["repos/kiff/tafs/pulls/773/merge"])
        self.assertEqual(code, 0, "one read failed, not all: the run passes")

    def test_a_read_that_fails_part_way_merges_nothing_of_that_pull_request(self):
        # Its reviews can't be read: nothing is decided on half of what the rule needs.
        answers = self.answers([772, 773])
        answers["repos/kiff/tafs/pulls/772/reviews"] = subprocess.CalledProcessError(1, ["gh", "api"])
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines, ["#772: couldn't be read, skipped", "#773: merged (ios)"])
        self.assertEqual(merged, ["repos/kiff/tafs/pulls/773/merge"])
        # An answer that isn't the shape expected is unread too, never a crash.
        answers = self.answers([772, 773])
        answers["repos/kiff/tafs/pulls/772/files"] = [{"name": "no filename here"}]
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines[0], "#772: couldn't be read, skipped")
        self.assertEqual(merged, ["repos/kiff/tafs/pulls/773/merge"])
        self.assertEqual(code, 0)

    def test_events_that_cant_be_read_merge_nothing_of_that_pull_request(self):
        answers = self.answers([772, 773])
        answers["repos/kiff/tafs/issues/772/events"] = subprocess.CalledProcessError(1, ["gh", "api"], stderr="HTTP 502")
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines, ["#772: couldn't be read, skipped", "#773: merged (ios)"])
        self.assertEqual((code, merged), (0, ["repos/kiff/tafs/pulls/773/merge"]))

    def test_a_reviewer_asked_who_only_commented_holds_the_merge(self):
        answers = self.answers([772])
        answers["repos/kiff/tafs/issues/772/events"] = [{"event": "review_requested", "requested_reviewer": {"login": "build-qa"}}]
        answers["repos/kiff/tafs/pulls/772/reviews"] = APPROVALS + [{"user": {"login": "build-qa"}, "state": "COMMENTED", "commit_id": HEAD}]
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines, ["#772: waits for a maintainer: it waits for build-qa to approve its latest commit"])
        self.assertEqual((code, merged), (0, []))

    def test_a_run_where_nothing_could_be_read_fails(self):
        code, lines, merged = self.run_pass(self.answers([772, 773], broken=[772, 773]))
        self.assertEqual(lines, ["#772: couldn't be read, skipped", "#773: couldn't be read, skipped"])
        self.assertEqual(merged, [])
        self.assertEqual(code, 1)
        # One pull request asked for by number, unread: the same.
        code, lines, merged = self.run_pass(self.answers([772], broken=[772]), argv=["--pr", "772"])
        self.assertEqual((code, lines, merged), (1, ["#772: couldn't be read, skipped"], []))

    def test_a_merge_github_refuses_is_skipped_and_the_next_still_merges(self):
        # The head moved between the read and the merge: GitHub answers 409.
        answers = self.answers([772, 773])
        answers["PUT repos/kiff/tafs/pulls/772/merge"] = subprocess.CalledProcessError(1, ["gh", "api"], stderr="gh: Head branch was modified (HTTP 409)")
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines, ["#772: couldn't be merged, skipped (HTTP 409)", "#773: merged (ios)"])
        self.assertEqual(merged, ["repos/kiff/tafs/pulls/773/merge"])
        self.assertEqual(code, 0, "one merge was refused, not all: the run passes")
        # One that can't be merged after all (405), and a failure that names no status.
        answers["PUT repos/kiff/tafs/pulls/772/merge"] = subprocess.CalledProcessError(1, ["gh", "api"], stderr="gh: Pull Request is not mergeable (HTTP 405)")
        self.assertEqual(self.run_pass(answers)[1][0], "#772: couldn't be merged, skipped (HTTP 405)")
        answers["PUT repos/kiff/tafs/pulls/772/merge"] = subprocess.CalledProcessError(1, ["gh", "api"])
        self.assertEqual(self.run_pass(answers)[1][0], "#772: couldn't be merged, skipped (failed)")

    def test_a_run_where_every_pull_request_failed_on_github_fails(self):
        # One unread and one refused at the merge: nothing went through, so the run fails.
        answers = self.answers([772, 773], broken=[772])
        answers["PUT repos/kiff/tafs/pulls/773/merge"] = subprocess.CalledProcessError(1, ["gh", "api"], stderr="HTTP 409")
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines, ["#772: couldn't be read, skipped", "#773: couldn't be merged, skipped (HTTP 409)"])
        self.assertEqual((code, merged), (1, []))
        # One refused at the merge and one that only waits for a maintainer: that isn't every one failing.
        answers = self.answers([772, 773])
        answers["PUT repos/kiff/tafs/pulls/772/merge"] = subprocess.CalledProcessError(1, ["gh", "api"], stderr="HTTP 409")
        answers["repos/kiff/tafs/pulls/773/reviews"] = []
        code, lines, merged = self.run_pass(answers)
        self.assertEqual(lines, ["#772: couldn't be merged, skipped (HTTP 409)", "#773: waits for a maintainer: no listed reviewer approved its latest commit after its checks started"])
        self.assertEqual(code, 0)

    def test_a_run_with_every_pull_request_read_passes_as_before(self):
        code, lines, merged = self.run_pass(self.answers([772, 773]))
        self.assertEqual(lines, ["#772: merged (ios)", "#773: merged (ios)"])
        self.assertEqual(code, 0)
        # No open pull request at all is no failure.
        self.assertEqual(self.run_pass(self.answers([]))[0], 0)
        # A dry run reads and merges nothing.
        code, lines, merged = self.run_pass(self.answers([772]), argv=["--dry-run"])
        self.assertEqual((code, lines, merged), (0, ["#772: would merge (ios)"], []))


if __name__ == "__main__":
    unittest.main()
