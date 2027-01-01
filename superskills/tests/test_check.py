from __future__ import annotations

import contextlib
import io
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from tools import check, check_spec


@contextlib.contextmanager
def quiet():
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        yield


class SpecCheckTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        skill = self.root / "plugins/development/skills/foo"
        skill.mkdir(parents=True)
        (skill / "SKILL.md").write_text("---\nname: foo\ndescription: Test.\nlicense: MIT\n---\n\n# Foo\n", encoding="utf-8")

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_the_install_hint_names_the_interpreter_that_is_running(self) -> None:
        # Windows has no python3 command.
        self.assertTrue(check_spec.INSTALL_HINT.startswith(f'"{sys.executable}" -m pip install '), check_spec.INSTALL_HINT)

    def run_with(self, validator: object, *flags: str) -> int:
        modules = {"skills_ref": types.ModuleType("skills_ref"), "skills_ref.validator": validator}
        with mock.patch.dict(sys.modules, modules), quiet():
            return check_spec.main(["--root", str(self.root), *flags])

    def test_missing_validator_fails_unless_skipping_is_allowed(self) -> None:
        self.assertEqual(1, self.run_with(None))
        self.assertEqual(0, self.run_with(None, "--skip-missing"))

    def test_reference_validator_errors_fail_the_check(self) -> None:
        fake = types.ModuleType("skills_ref.validator")
        fake.validate = lambda folder: ["Unexpected fields in frontmatter: when_to_use"]
        self.assertEqual(1, self.run_with(fake))
        fake.validate = lambda folder: []
        self.assertEqual(0, self.run_with(fake))


class CheckRunnerTestCase(unittest.TestCase):
    def test_runs_in_order_and_stops_at_the_first_failure(self) -> None:
        calls: list[list[str]] = []

        def fake_run(command: list[str], **_: object) -> subprocess.CompletedProcess[str]:
            calls.append(command)
            return subprocess.CompletedProcess(command, 3 if len(calls) == 2 else 0)

        with mock.patch.object(check.subprocess, "run", side_effect=fake_run), quiet():
            self.assertEqual(3, check.main([]))
        self.assertEqual(2, len(calls))
        self.assertIn("sync_adapters.py", calls[0][1])
        self.assertEqual(["-m", "unittest"], calls[1][1:3])

    def test_spec_step_is_optional_locally_and_required_in_ci(self) -> None:
        root = Path("/repo")
        local = dict(check.steps(root, False, Path("/tmp/x")))["Agent Skills specification"]
        required = dict(check.steps(root, True, Path("/tmp/x")))["Agent Skills specification"]
        self.assertIn("--skip-missing", local)
        self.assertNotIn("--skip-missing", required)


if __name__ == "__main__":
    unittest.main()
