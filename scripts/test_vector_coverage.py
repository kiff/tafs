"""Which test files count as running a shared file (scripts/vector_coverage.py), read from a small repository made here."""
import pathlib
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import vector_coverage as vc  # noqa: E402


class Naming(unittest.TestCase):
    """`tests_naming` over one commit of a repository with these test files."""

    FILES = {
        # Names the flow file with its folder.
        "tests/test_approval_flow.py": 'flow = read("contracts/flows/approval.json")\n',
        # Names it by its name alone, in a test that reads the flows folder itself.
        "tests/flows_test.rs": 'fn flow(name: &str) { join("shared/contracts/flows") }\nflow("rtl-lines.json");\n',
        # Names the flow file with its folder, without the contracts folder in front (a pinned path).
        "tests/test_approval_pinned.py": 'flow = read(SHARED / "flows/approval.json")\n',
        # The contract of the same name as a flow file: never the flow.
        "tests/test_welcome.py": 'cases = contract("welcome.json")\n',
        # The flow of the same name as a contract: never the contract.
        "tests/test_welcome_flow.py": 'flow = read("contracts/flows/welcome.json")\n',
        # Not a test: never counted.
        "src/flows.py": 'read("contracts/flows/sign-out.json")\n',
    }

    @classmethod
    def setUpClass(cls) -> None:
        cls.dir = tempfile.TemporaryDirectory()
        cls.repo = pathlib.Path(cls.dir.name)
        for path, text in cls.FILES.items():
            (cls.repo / path).parent.mkdir(parents=True, exist_ok=True)
            (cls.repo / path).write_text(text)
        git = ["git", "-C", str(cls.repo), "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
        subprocess.run([*git[:3], "init", "-q"], check=True)
        subprocess.run([*git, "add", "-A"], check=True)
        subprocess.run([*git, "commit", "-q", "-m", "files"], check=True)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.dir.cleanup()

    def named(self, name: str, kind: str) -> list[str]:
        return vc.tests_naming(self.repo, "HEAD", ["tests", "src"], name, kind)

    def test_a_flow_file_named_with_its_folder_counts(self) -> None:
        self.assertEqual(self.named("approval.json", vc.FLOWS), ["tests/test_approval_flow.py", "tests/test_approval_pinned.py"])

    def test_a_flow_file_named_alone_counts_in_a_test_that_reads_the_flows_folder(self) -> None:
        self.assertEqual(self.named("rtl-lines.json", vc.FLOWS), ["tests/flows_test.rs"])

    def test_the_contract_of_the_same_name_is_not_the_flow(self) -> None:
        self.assertEqual(self.named("welcome.json", vc.FLOWS), ["tests/test_welcome_flow.py"])

    def test_the_flow_of_the_same_name_is_not_the_contract(self) -> None:
        self.assertEqual(self.named("welcome.json", "contracts"), ["tests/test_welcome.py"])

    def test_a_file_that_is_not_a_test_never_counts(self) -> None:
        self.assertEqual(self.named("sign-out.json", vc.FLOWS), [])

    def test_planque_and_kiff_are_the_clients_not_for_a_flow_file(self) -> None:
        clients = {c[0] for c in vc.CLIENTS}
        self.assertEqual(set(vc.FLOW_NOT_FOR), {"planque", "KIFF"})
        self.assertTrue(set(vc.FLOW_NOT_FOR) <= clients)

    def test_a_flow_a_client_has_no_step_of_names_a_flow_file_and_a_client(self) -> None:
        clients = {c[0] for c in vc.CLIENTS}
        flows = {p.name for p in (vc.ROOT / "contracts" / "flows").glob("*.json")}
        for (f, client), why in vc.FLOW_FILE_NOT_FOR.items():
            self.assertIn(client, clients)
            self.assertIn(f, flows)
            self.assertTrue(why.strip())
            self.assertNotIn(client, vc.FLOW_NOT_FOR)


if __name__ == "__main__":
    unittest.main()
