"""python3 -m unittest chrome/store/test_package.py"""
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import package  # noqa: E402


def tree(root, extra=None):
    """A small extension on disk."""
    files = {
        "manifest.json": json.dumps({"version": "1.2.3", "default_locale": "en", "background": {"service_worker": "src/sw.js", "type": "module"},
                                     "side_panel": {"default_path": "sidepanel/index.html"}, "icons": {"16": "icons/i16.png"}, "action": {"default_icon": {"16": "icons/i16.png"}}}),
        "src/sw.js": 'import { a } from "./a.js";\n',
        "src/a.js": "export const a = 1;\n",
        "sidepanel/index.html": '<script type="module" src="panel.js"></script>',
        "sidepanel/panel.js": 'import { a } from "../src/a.js";\n',
        "_locales/en/messages.json": "{}",
        "icons/i16.png": "png",
        "test/core.test.js": "x",
        "store/privacy.md": "x",
        "package.json": "{}",
    }
    files.update(extra or {})
    for rel, text in files.items():
        if text is None:
            continue
        p = Path(root) / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text)
    return Path(root)


class PackageTest(unittest.TestCase):
    def test_the_extension_is_in_and_its_tests_and_paper_are_out(self):
        with tempfile.TemporaryDirectory() as d:
            root = tree(d)
            self.assertEqual(package.files(root), ["_locales/en/messages.json", "icons/i16.png", "manifest.json", "sidepanel/index.html", "sidepanel/panel.js", "src/a.js", "src/sw.js"])
            self.assertEqual(package.problems(root), [])

    def test_the_zip_has_the_manifest_at_its_root_and_is_the_same_bytes_twice(self):
        with tempfile.TemporaryDirectory() as d:
            root = tree(Path(d) / "x")
            one = package.build(Path(d) / "one", root)
            two = package.build(Path(d) / "two", root)
            self.assertEqual(one.name, "tafs-chrome-1.2.3.zip")
            self.assertEqual(one.read_bytes(), two.read_bytes())
            with zipfile.ZipFile(one) as z:
                self.assertIn("manifest.json", z.namelist())
                self.assertEqual(z.read("manifest.json"), (root / "manifest.json").read_bytes())
                self.assertFalse([n for n in z.namelist() if n.startswith(("test/", "store/")) or n.endswith("package.json")])

    def test_a_file_the_manifest_names_that_is_missing_is_a_problem(self):
        with tempfile.TemporaryDirectory() as d:
            root = tree(d, {"icons/i16.png": None})
            self.assertTrue(any("icons/i16.png" in p for p in package.problems(root)), package.problems(root))

    def test_an_import_of_a_file_that_is_not_in_the_package_is_a_problem(self):
        with tempfile.TemporaryDirectory() as d:
            root = tree(d, {"sidepanel/panel.js": 'import { b } from "../test/helper.js";\n', "test/helper.js": "export const b = 1;"})
            bad = package.problems(root)
            self.assertTrue(any("test/helper.js" in p for p in bad), bad)

    def test_the_real_extension_is_complete(self):
        self.assertEqual(package.problems(), [])


class BuildName(unittest.TestCase):
    FIXTURES = Path(__file__).resolve().parent.parent / "test" / "fixtures"

    def test_the_zip_the_stores_package_and_an_install_have_one_name_the_extensions(self):
        # The same value chrome/test/core.test.js pins for the extension's own manifestHashOf.
        want = "7115c37c947222f0ee2a356c3ce381c8da0cb61b99973857eaa8a0dd15a69d40"
        for name in ("uploaded", "store-package", "installed"):
            raw = (self.FIXTURES / f"manifest-0.2.24-{name}.json").read_bytes()
            self.assertEqual(package.build_name(raw), want, name)

    def test_anything_else_in_the_manifest_changes_the_name(self):
        m = json.loads((self.FIXTURES / "manifest-0.2.24-uploaded.json").read_bytes())
        m["permissions"].append("history")
        self.assertNotEqual(package.build_name(json.dumps(m).encode()), package.build_name((self.FIXTURES / "manifest-0.2.24-uploaded.json").read_bytes()))

    def test_a_manifest_canonical_json_would_write_differently_is_refused(self):
        with self.assertRaises(ValueError):
            package.build_name(b'{"version": "1", "x": 1.5}')


if __name__ == "__main__":
    unittest.main()
