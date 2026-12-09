"""ios.yml's ui-tests job boots the simulator, and waits for it, before any UI test runs (tafs#3149)."""
import os
import re
import unittest

WORKFLOW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".github", "workflows", "ios.yml")


def job(text, name):
    """The lines of one job, from its key to the next job's."""
    lines = text.splitlines()
    start = next(i for i, line in enumerate(lines) if line == f"  {name}:")
    end = next((i for i in range(start + 1, len(lines)) if re.match(r"^  [A-Za-z0-9_-]+:$", lines[i])), len(lines))
    return lines[start:end]


class UITestsBootFirst(unittest.TestCase):
    def setUp(self):
        with open(WORKFLOW, encoding="utf-8") as f:
            self.lines = job(f.read(), "ui-tests")

    def test_the_simulator_boots_and_is_waited_for_before_any_test(self):
        boots = [i for i, line in enumerate(self.lines) if 'xcrun simctl bootstatus "$DEVICE_ID" -b' in line]
        tests = [i for i, line in enumerate(self.lines) if "xcodebuild test-without-building" in line]
        self.assertEqual(len(boots), 1, "one boot step, waited for")
        self.assertTrue(tests, "the job runs UI tests")
        self.assertLess(boots[0], min(tests), "the boot comes before every test step")

    def test_the_boot_is_on_the_destination_the_tests_use(self):
        destinations = {line.strip() for line in self.lines if "-destination" in line and "test-without-building" not in line}
        self.assertTrue(destinations)
        self.assertTrue(all('"id=$DEVICE_ID"' in d for d in destinations), destinations)

    def test_the_boot_time_is_in_the_log(self):
        self.assertTrue(any("The simulator booted in" in line for line in self.lines))


if __name__ == "__main__":
    unittest.main()
