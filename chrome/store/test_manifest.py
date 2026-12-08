"""python3 -m unittest chrome/store/test_manifest.py

The manifest as the owner chose it: the extension asks Chrome once, at install, for every https site, as
Claude in Chrome does, and never per site. What stops a taf reaching a site its connection doesn't list is then the extension's own
checks (docs/chrome.md, "Runs"), not Chrome's permission, so the manifest must say exactly this and nothing wider.
"""
import json
import re
import unittest
from pathlib import Path

MANIFEST = json.loads((Path(__file__).resolve().parent.parent / "manifest.json").read_text())
# What the manifest must never ask for (chrome/store/privacy-practices.md, "Not requested").
FORBIDDEN = {"debugger", "downloads", "cookies", "history", "bookmarks", "webRequestBlocking", "nativeMessaging", "clipboardRead", "notifications", "activeTab"}


class TheManifest(unittest.TestCase):
    def test_asks_for_all_urls_at_install_and_nothing_else(self):
        # `<all_urls>` (0.2.37): chrome.tabs.captureVisibleTab takes it or activeTab, and activeTab needs a click on the
        # extension, so with `https://*/*` the picture of an act and the look are refused by Chrome (e2e/pictures.e2e.test.js).
        # It is the capture's only reason: a run still opens, reads and acts on https sites alone (sites.js `not_https`), the
        # fence blocks plain http in a run's tab (runner.js), and the capture itself is of https pages only (shot.js `canCapture`).
        self.assertEqual(MANIFEST.get("host_permissions"), ["<all_urls>"])
        self.assertNotIn("optional_host_permissions", MANIFEST, "no per-site Allow any more")
        self.assertNotIn("content_scripts", MANIFEST, "no script is injected by Chrome on its own; a run's tab alone is read")

    def test_asks_for_nothing_it_does_not_need(self):
        self.assertFalse(FORBIDDEN & set(MANIFEST["permissions"]), sorted(FORBIDDEN & set(MANIFEST["permissions"])))
        # No "notifications" (0.2.29): the Chrome Web Store removed 0.2.28 for asking it with no notification shown, so there's no Web
        # Push wake-up, and each permission left has a call in the code.
        self.assertEqual(MANIFEST["permissions"], ["storage", "alarms", "scripting", "sidePanel", "tabs", "tabGroups", "webNavigation", "declarativeNetRequest", "webRequest"])

    def test_the_version_is_one_chrome_takes(self):
        self.assertRegex(MANIFEST["version"], r"^\d+\.\d+\.\d+$")
        self.assertGreaterEqual(tuple(map(int, MANIFEST["version"].split("."))), (0, 2, 0), "the all-sites manifest is a new version")


if __name__ == "__main__":
    unittest.main()
