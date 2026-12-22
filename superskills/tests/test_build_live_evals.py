from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from tools.build_live_evals import LiveEvalError, affected_since, build, main
from tools.git_snapshot import GitError, GitSnapshot

FOO_EVALS = (
    "# Evals\n\n| ID | Prompt | Primary | Secondary | Must avoid |\n"
    "| --- | --- | --- | --- | --- |\n"
    "| foo-001 | “线上报错，为什么？” | `development/foo` | none | inventing a stack trace |\n"
    "| foo-002 | “8 向移动” | `details.md` | none | none |\n"
    "| foo-003 | 用户已经上传完整日志。 | `development/foo` | none | none |\n"
    "| foo-004 | “改一下动画” | matching runtime owner | none | none |\n"
    "| foo-005 | “帮我 review 这个 PR” | `development/bar` | none | foo as a substitute for review |\n"
    "| foo-006 | “把按钮文案改成发布” | none | none | foo for a plain copy change |\n"
    "| foo-007 | “随便聊聊” | none | none | nothing named here |\n"
)
ROUTER_EVALS = (
    "# Evals\n\n| ID | Prompt | Primary | Secondary | Must avoid |\n"
    "| --- | --- | --- | --- | --- |\n"
    "| router-001 | “这个接口为什么 500？” | `development/foo` | none | bar instead of reproduction |\n"
    "| router-002 | “找 5 个跳伞视频” | `research/finder` | none | none |\n"
)


class LiveEvalFixture(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = self.make_root(Path(self.temp.name))
        for route in ("development/foo", "development/bar", "meta/skill-router", "research/finder"):
            category, name = route.split("/")
            self.write(
                f"plugins/{category}/skills/{name}/SKILL.md",
                f"---\nname: {name}\ndescription: Test.\n---\n",
            )
        self.write("plugins/development/skills/foo/references/details.md", "# Details\n")
        self.write("maintenance/development/foo/behavioral-evals.md", FOO_EVALS)
        self.write("maintenance/meta/skill-router/behavioral-evals.md", ROUTER_EVALS)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write(self, relative: str, content: str) -> None:
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def read(self, relative: str) -> str:
        return (self.root / "dist/live-evals" / relative).read_text(encoding="utf-8")

    def make_root(self, temp: Path) -> Path:
        return temp


class BuildLiveEvalsTestCase(LiveEvalFixture):
    def test_rows_are_classified_and_context_dependent_rows_are_skipped(self) -> None:
        cases = {case.case_id: case.kind for case in build(self.root)}
        self.assertEqual(
            {
                "foo-001": "behavior",
                "foo-002": "reference",
                "foo-005": "route",
                "foo-006": "negative",
                "router-001": "route",
                "router-002": "route",
            },
            cases,
        )

    def test_only_research_routes_get_web_tools_and_a_web_tag(self) -> None:
        build(self.root)
        web = self.read("evals/router-002/prompt.md")
        self.assertIn("allowed_tools: [Skill, Read, Glob, Grep, WebSearch, WebFetch]", web)
        self.assertIn("tags: [route, web, table]", web)
        plain = self.read("evals/router-001/prompt.md")
        self.assertNotIn("WebSearch", plain)
        self.assertIn("tags: [route, table]", plain)

    def test_route_case_uses_bare_utterance_and_forbids_named_neighbor(self) -> None:
        build(self.root)
        self.assertTrue(self.read("evals/router-001/prompt.md").rstrip().endswith("\n这个接口为什么 500？"))
        self.assertIn('(?:[\\w-]+:)?foo"', self.read("evals/router-001/graders/route.md"))
        forbidden = self.read("evals/router-001/graders/avoid-bar.md")
        self.assertIn('(?:[\\w-]+:)?bar"', forbidden)
        self.assertIn("max: 0", forbidden)

    def test_route_to_another_skill_from_a_skill_table_is_a_cold_route(self) -> None:
        build(self.root)
        self.assertTrue(self.read("evals/foo-005/prompt.md").rstrip().endswith("\n帮我 review 这个 PR"))
        self.assertIn('(?:[\\w-]+:)?bar"', self.read("evals/foo-005/graders/route.md"))
        self.assertIn("max: 0", self.read("evals/foo-005/graders/avoid-foo.md"))

    def test_negative_case_only_forbids_the_skills_named_in_must_avoid(self) -> None:
        build(self.root)
        self.assertTrue(self.read("evals/foo-006/prompt.md").rstrip().endswith("\n把按钮文案改成发布"))
        graders = sorted(path.name for path in (self.root / "dist/live-evals/evals/foo-006/graders").iterdir())
        self.assertEqual(["avoid-foo.md"], graders)
        self.assertIn("max: 0", self.read("evals/foo-006/graders/avoid-foo.md"))
        self.assertFalse((self.root / "dist/live-evals/evals/foo-007").exists())

    def test_behavior_case_names_owner_and_judges_must_avoid(self) -> None:
        build(self.root)
        self.assertIn("使用 foo Skill 处理这个任务：线上报错，为什么？", self.read("evals/foo-001/prompt.md"))
        judge = self.read("evals/foo-001/graders/behavior.md")
        self.assertIn("type: llm", judge)
        self.assertIn("inventing a stack trace", judge)

    def test_reference_case_names_owner_and_requires_the_reference_read(self) -> None:
        build(self.root)
        self.assertIn("使用 foo Skill 处理这个任务：8 向移动", self.read("evals/foo-002/prompt.md"))
        grader = self.read("evals/foo-002/graders/reference.md")
        self.assertIn("tool: Read", grader)
        self.assertIn("details", grader)

    def test_plugin_is_flat_and_carries_only_runtime_files(self) -> None:
        build(self.root)
        output = self.root / "dist/live-evals"
        manifest = json.loads((output / ".claude-plugin/plugin.json").read_text(encoding="utf-8"))
        self.assertNotIn("skills", manifest)
        self.assertTrue((output / "skills/foo/references/details.md").is_file())
        self.assertTrue((output / "skills/skill-router/SKILL.md").is_file())
        self.assertFalse(any(path.name == "behavioral-evals.md" for path in (output / "skills").rglob("*")))

    def test_only_builds_the_selected_cases_and_rejects_unreplayable_ids(self) -> None:
        self.assertEqual(["foo-002"], [case.case_id for case in build(self.root, only=["foo-002"])])
        self.assertEqual(["foo-002"], [path.name for path in (self.root / "dist/live-evals/evals").iterdir()])
        with self.assertRaisesRegex(LiveEvalError, "foo-003"):
            build(self.root, only=["foo-003"])

    def test_authored_cases_are_copied_as_written_and_selectable(self) -> None:
        case = "maintenance/development/foo/evals/foo-honest"
        self.write(f"{case}/prompt.md", "---\nruns: 2\n---\n\nTwo lines\nof prompt.\n")
        self.write(f"{case}/graders/honest.md", "---\ntype: llm\n---\n\nPASS if honest.\n")
        kinds = {case.case_id: case.kind for case in build(self.root)}
        self.assertEqual("authored", kinds["foo-honest"])
        self.assertEqual("---\nruns: 2\n---\n\nTwo lines\nof prompt.\n", self.read("evals/foo-honest/prompt.md"))
        self.assertIn("PASS if honest.", self.read("evals/foo-honest/graders/honest.md"))

        self.assertEqual(["foo-honest"], [case.case_id for case in build(self.root, only=["foo-honest"])])
        self.assertEqual(["foo-honest"], [path.name for path in (self.root / "dist/live-evals/evals").iterdir()])

    def test_authored_case_cannot_reuse_a_table_id(self) -> None:
        self.write("maintenance/development/foo/evals/foo-001/prompt.md", "---\nruns: 1\n---\n\nPrompt.\n")
        with self.assertRaisesRegex(LiveEvalError, "foo-001"):
            build(self.root)

    def test_output_must_be_a_generated_directory_under_dist(self) -> None:
        for output in (self.root.parent, self.root / "plugins", self.root / "dist"):
            with self.assertRaises(LiveEvalError):
                build(self.root, output)
        self.assertTrue((self.root / "plugins/development/skills/foo/SKILL.md").is_file())

    def test_temp_directory_output_is_allowed_and_leaves_dist_untouched(self) -> None:
        with tempfile.TemporaryDirectory() as scratch:
            output = Path(scratch) / "live-evals-smoke"
            cases = build(self.root, output=output)
            self.assertTrue(cases)
            self.assertTrue((output / ".claude-plugin/plugin.json").is_file())
        self.assertFalse((self.root / "dist").exists())

    def test_rebuild_drops_stale_cases_but_keeps_earlier_run_reports(self) -> None:
        build(self.root)
        report = self.root / "dist/live-evals/evals/results/2026-01-01/report.html"
        report.parent.mkdir(parents=True)
        report.write_text("report", encoding="utf-8")
        build(self.root, only=["foo-002"])
        self.assertEqual(["foo-002", "results"], sorted(path.name for path in report.parents[2].iterdir()))
        self.assertTrue(report.is_file())


ROUTER_SKILL = (
    "---\nname: skill-router\ndescription: Router.\n---\n\n# Skill Router\n\n## Catalog\n\n"
    "| Intent | Skill |\n| --- | --- |\n| diagnose | `development/foo` |\n| review | `development/bar` |\n"
    "\n## Restraint\n\nRoute once.\n"
)


@unittest.skipUnless(shutil.which("git"), "git is not installed")
class AffectedSinceTestCase(LiveEvalFixture):
    """--affected-since against a throwaway repository whose Superskills root is a subfolder."""

    def make_root(self, temp: Path) -> Path:
        self.repo = temp
        return temp / "superskills"

    def setUp(self) -> None:
        super().setUp()
        self.write("plugins/meta/skills/skill-router/SKILL.md", ROUTER_SKILL)
        self.write(
            "plugins/development/skills/foo/SKILL.md",
            "---\nname: foo\ndescription: Diagnose failures.\n---\n\n# Foo\n\n"
            "Read `references/details.md` for 8-direction movement.\n\nWork from evidence.\n",
        )
        case = "maintenance/development/foo/evals/foo-honest"
        self.write(f"{case}/prompt.md", "---\nruns: 2\n---\n\nTwo lines\nof prompt.\n")
        self.write(f"{case}/graders/fired.md", "---\ntype: tool_used\ntool: Skill\n---\n\nbar must fire.\n")
        self.git("init", "-q", "-b", "main")
        self.commit("base")

    def git(self, *args: str) -> str:
        env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
        command = ["git", "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"]
        return subprocess.run(
            [*command, *args], cwd=self.repo, env=env, check=True, capture_output=True, text=True
        ).stdout

    def commit(self, message: str) -> None:
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)

    def describe_skill(self, name: str, description: str) -> None:
        path = next((self.root / "plugins").glob(f"*/skills/{name}/SKILL.md"))
        text = path.read_text(encoding="utf-8")
        old = next(line for line in text.splitlines() if line.startswith("description: "))
        path.write_text(text.replace(old, f"description: {description}"), encoding="utf-8")

    def edit(self, relative: str, old: str, new: str) -> None:
        path = self.root / relative
        path.write_text(path.read_text(encoding="utf-8").replace(old, new), encoding="utf-8")

    def reasons(self, ref: str = "HEAD") -> dict[str, tuple[str, ...]]:
        return affected_since(self.root, ref).reasons

    def test_an_unchanged_tree_affects_nothing(self) -> None:
        affected = affected_since(self.root, "HEAD")
        self.assertEqual({}, affected.reasons)
        self.assertEqual((), affected.descriptions)
        self.assertFalse(affected.catalog)

    def test_description_change_selects_cases_that_name_the_skill_and_leave_routing_to_the_host(self) -> None:
        self.describe_skill("bar", "Review pull requests.")
        affected = affected_since(self.root, "HEAD")
        self.assertEqual(("bar",), affected.descriptions)
        # foo-005 expects bar; router-001 expects the unchanged foo but must avoid bar;
        # the authored case's grader names bar. foo-006 only names foo.
        self.assertEqual(
            {"foo-005": ("description",), "router-001": ("description",), "foo-honest": ("description",)},
            affected.reasons,
        )

    def test_behavior_and_reference_cases_name_their_skill_so_its_description_does_not_select_them(self) -> None:
        self.describe_skill("foo", "Diagnose failures from logs.")
        self.assertEqual({"foo-005", "foo-006", "router-001"}, set(self.reasons()))

    def test_reference_file_or_pointer_change_selects_the_reference_case(self) -> None:
        self.edit("plugins/development/skills/foo/references/details.md", "# Details", "# Details\n\nNew rule.")
        self.assertEqual({"foo-002": ("reference",)}, self.reasons())
        self.commit("reference")
        self.edit("plugins/development/skills/foo/SKILL.md", "for 8-direction movement", "for any movement")
        affected = affected_since(self.root, "HEAD")
        self.assertEqual({"foo-002": ("reference",)}, affected.reasons)
        self.assertEqual(("development/foo/references/details.md",), affected.references)

    def test_body_edit_outside_description_and_pointers_selects_nothing(self) -> None:
        self.edit("plugins/development/skills/foo/SKILL.md", "Work from evidence.", "Work from logs.")
        self.assertEqual({}, self.reasons())

    def test_router_catalog_change_selects_route_cases_from_the_router_table_only(self) -> None:
        self.edit("plugins/meta/skills/skill-router/SKILL.md", "| review |", "| review a diff |")
        affected = affected_since(self.root, "HEAD")
        self.assertTrue(affected.catalog)
        self.assertEqual({"router-001": ("catalog",), "router-002": ("catalog",)}, affected.reasons)
        self.commit("catalog")
        self.edit("plugins/meta/skills/skill-router/SKILL.md", "Route once.", "Route once, then work.")
        self.assertEqual({}, self.reasons())

    def test_new_and_edited_cases_are_selected(self) -> None:
        self.edit("maintenance/development/foo/behavioral-evals.md", "inventing a stack trace", "guessing a cause")
        self.edit(
            "maintenance/development/foo/behavioral-evals.md",
            "| foo-007 |",
            "| foo-008 | “线上又报错了” | `development/foo` | none | none |\n| foo-007 |",
        )
        self.edit("maintenance/development/foo/evals/foo-honest/prompt.md", "Two lines", "Three lines")
        affected = affected_since(self.root, "HEAD")
        self.assertEqual({"foo-001": ("edited",), "foo-008": ("edited",), "foo-honest": ("edited",)}, affected.reasons)
        self.assertEqual(("foo-001", "foo-008", "foo-honest"), affected.edited)

    def test_new_untracked_skill_counts_as_a_description_change(self) -> None:
        self.write("plugins/development/skills/baz/SKILL.md", "---\nname: baz\ndescription: New.\n---\n")
        self.edit("maintenance/development/foo/behavioral-evals.md", "foo as a substitute", "foo or baz as a substitute")
        affected = affected_since(self.root, "HEAD")
        self.assertEqual(("baz",), affected.descriptions)
        self.assertEqual(("description", "edited"), affected.reasons["foo-005"])

    def test_three_dot_ref_compares_against_the_merge_base(self) -> None:
        self.git("checkout", "-q", "-b", "feature")
        self.git("checkout", "-q", "main")
        self.describe_skill("bar", "Changed on main later.")
        self.commit("main moves on")
        self.git("checkout", "-q", "feature")
        self.describe_skill("foo", "Changed on the branch.")
        self.assertEqual(("bar", "foo"), affected_since(self.root, "main").descriptions)
        self.assertEqual(("foo",), affected_since(self.root, "main...").descriptions)

    def test_snapshot_reads_root_relative_paths_and_marks_missing_ones(self) -> None:
        self.edit("plugins/development/skills/foo/references/details.md", "# Details", "# Changed")
        snapshot = GitSnapshot.open(self.root, "HEAD")
        self.assertEqual("superskills/", snapshot.prefix)
        self.assertIn("plugins/development/skills/foo/references/details.md", snapshot.files("plugins"))
        texts = snapshot.read(["plugins/development/skills/foo/references/details.md", "plugins/missing.md", "plugins"])
        self.assertEqual(
            {"plugins/development/skills/foo/references/details.md": "# Details\n", "plugins/missing.md": None, "plugins": None},
            texts,
        )

    def test_unknown_ref_and_missing_checkout_fail_clearly(self) -> None:
        with self.assertRaisesRegex(GitError, "does not name a commit"):
            affected_since(self.root, "no-such-branch")
        with self.assertRaisesRegex(GitError, "invalid git ref"):
            affected_since(self.root, "--output=x")
        (self.repo / ".git").rename(self.repo / "no-git")
        with self.assertRaisesRegex(GitError, "not inside a git checkout"):
            affected_since(self.root, "HEAD")

    def run_main(self, *args: str) -> tuple[int, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = main(["--root", str(self.root), *args])
        return code, out.getvalue() + err.getvalue()

    def test_cli_builds_only_affected_cases_and_prints_summary_and_replay_commands(self) -> None:
        self.describe_skill("bar", "Review pull requests.")
        code, output = self.run_main("--affected-since", "HEAD")
        self.assertEqual(0, code, output)
        suite = self.root / "dist/live-evals/evals"
        self.assertEqual(["foo-005", "foo-honest", "router-001"], sorted(path.name for path in suite.iterdir()))
        self.assertIn("descriptions changed: bar", output)
        self.assertIn("2 route, 0 behavior, 0 reference, 0 negative, 1 authored cases", output)
        self.assertIn("--ablation none --runs 1 --max-cost-usd 2 --no-publish --tag table", output)
        self.assertIn('--judge-model sonnet --max-cost-usd 2 --no-publish --case "foo-honest"', output)
        self.assertNotIn("WebSearch", output)

    def test_cli_with_nothing_affected_clears_the_previous_suite(self) -> None:
        self.assertEqual(0, self.run_main()[0])
        code, output = self.run_main("--affected-since", "HEAD")
        self.assertEqual(0, code, output)
        self.assertIn("nothing to replay", output)
        self.assertFalse((self.root / "dist/live-evals/skills").exists())
        self.assertEqual([], list((self.root / "dist/live-evals/evals").iterdir()))

    def test_cli_reports_git_errors_without_a_traceback(self) -> None:
        code, output = self.run_main("--affected-since", "no-such-branch")
        self.assertEqual(1, code)
        self.assertIn("live eval build failed: git ref 'no-such-branch'", output)


if __name__ == "__main__":
    unittest.main()
