from __future__ import annotations

import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from tools.build_manifests import (
    marketplace_root,
    ManifestError,
    set_version,
    stale_documents,
    stale_manifests,
    stale_readme,
    stale_skill_index,
    write_manifests,
)
from tools.package_web_skills import PackageError, package


class DistributionTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        for category in ("development", "writing"):
            self.write_plugin(category, f"Test {category}.")
        self.write("plugins/writing/skills/resume-writing/SKILL.md", "---\nname: resume-writing\ndescription: Test.\nlicense: MIT\n---\n\n# Resume\n")
        self.write("plugins/development/skills/foo/SKILL.md", "---\nname: foo\ndescription: Test.\nlicense: MIT. LICENSE.txt has the upstream notices\n---\n\n# Foo\n")
        self.write("plugins/development/skills/foo/references/details.md", "# Details\n")
        self.write("plugins/development/skills/foo/LICENSE.txt", "MIT License\n")
        self.write("maintenance/development/foo/sources.md", "# Sources\n")

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write(self, relative: str, content: str) -> None:
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def write_plugin(self, category: str, description: str) -> None:
        manifest = {"name": f"superskills-{category}", "version": "1.0.0", "description": description}
        self.write(f"plugins/{category}/plugin.json", json.dumps(manifest))

    def load(self, relative: str) -> dict:
        return json.loads((self.root / relative).read_text(encoding="utf-8"))

    def test_both_marketplaces_list_every_category_plugin(self) -> None:
        write_manifests(self.root)
        claude = self.load(".claude-plugin/marketplace.json")
        codex = self.load(".agents/plugins/marketplace.json")
        self.assertEqual(
            [("superskills-development", "./plugins/development"), ("superskills-writing", "./plugins/writing")],
            [(plugin["name"], plugin["source"]) for plugin in claude["plugins"]],
        )
        self.assertEqual(
            ["./plugins/development", "./plugins/writing"],
            [plugin["source"]["path"] for plugin in codex["plugins"]],
        )
        self.assertEqual([], stale_manifests(self.root))

    def test_generated_files_have_lf_line_endings_on_every_platform(self) -> None:
        set_version(self.root, "1.2.0")
        write_manifests(self.root)
        for relative in (".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json", "plugins/writing/plugin.json"):
            self.assertNotIn(b"\r", (self.root / relative).read_bytes(), relative)

    def test_manifests_become_stale_when_a_plugin_changes(self) -> None:
        write_manifests(self.root)
        self.write_plugin("writing", "Changed.")
        self.assertEqual([".claude-plugin/marketplace.json"], stale_manifests(self.root))

    def test_marketplaces_live_at_the_repository_root_and_keep_other_entries(self) -> None:
        repo = self.root / "monorepo"
        (repo / ".git").mkdir(parents=True)
        nested = repo / "superskills"
        for category in ("development", "writing"):
            manifest = {"name": f"superskills-{category}", "version": "1.0.0", "description": f"Test {category}."}
            path = nested / "plugins" / category / "plugin.json"
            path.parent.mkdir(parents=True)
            path.write_text(json.dumps(manifest), encoding="utf-8")
        other = {"name": "tradepilot212", "source": "./tradepilot212", "description": "Other project."}
        stale_entry = {"name": "superskills-removed", "source": "./superskills/plugins/removed"}
        claude_path = repo / ".claude-plugin/marketplace.json"
        claude_path.parent.mkdir()
        claude_path.write_text(json.dumps({"name": "viper", "description": "Kept.", "plugins": [other, stale_entry]}), encoding="utf-8")
        self.assertEqual([".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"], stale_manifests(nested))
        write_manifests(nested)
        self.assertFalse((nested / ".claude-plugin").exists())
        claude = json.loads(claude_path.read_text(encoding="utf-8"))
        self.assertEqual("Kept.", claude["description"])
        self.assertEqual(
            [
                ("tradepilot212", "./tradepilot212"),
                ("superskills-development", "./superskills/plugins/development"),
                ("superskills-writing", "./superskills/plugins/writing"),
            ],
            [(plugin["name"], plugin["source"]) for plugin in claude["plugins"]],
        )
        codex = json.loads((repo / ".agents/plugins/marketplace.json").read_text(encoding="utf-8"))
        self.assertEqual(["./superskills/plugins/development", "./superskills/plugins/writing"], [plugin["source"]["path"] for plugin in codex["plugins"]])
        self.assertEqual([], stale_manifests(nested))

    def test_readme_plugin_table_is_generated_from_plugin_manifests(self) -> None:
        self.write("README.md", "# Title\n\n<!-- BEGIN GENERATED: plugin table (tools/build_manifests.py) -->\nold\n<!-- END GENERATED: plugin table -->\n\nTail.\n")
        self.assertEqual(["README.md"], stale_readme(self.root))
        write_manifests(self.root)
        text = (self.root / "README.md").read_text(encoding="utf-8")
        self.assertIn("| `development` | `superskills-development` | 1 | Test development. |", text)
        self.assertIn("| `writing` | `superskills-writing` | 1 | Test writing. |", text)
        self.assertIn("共 2 个插件、2 个 Skill，版本 1.0.0。", text)
        self.assertTrue(text.startswith("# Title\n") and text.endswith("\n\nTail.\n"))
        self.assertEqual([], stale_readme(self.root))
        self.write_plugin("writing", "Changed.")
        self.assertEqual(["README.md"], stale_readme(self.root))

    def test_readme_without_markers_is_an_error(self) -> None:
        self.write("README.md", "# Title\n")
        with self.assertRaises(ManifestError):
            stale_readme(self.root)

    SKILL_INDEX = (
        "# Skills\n\nGenerated; see the Router Catalog.\n\n"
        "<!-- BEGIN GENERATED: skill index (tools/build_manifests.py) -->\nold\n"
        "<!-- END GENERATED: skill index -->\n"
    )

    def test_skill_index_lists_every_skill_per_plugin_from_frontmatter(self) -> None:
        self.write("docs/skills.md", self.SKILL_INDEX)
        self.assertEqual(["docs/skills.md"], stale_skill_index(self.root))
        write_manifests(self.root)
        text = (self.root / "docs/skills.md").read_text(encoding="utf-8")
        self.assertTrue(text.startswith("# Skills\n\nGenerated; see the Router Catalog.\n"))
        self.assertTrue(text.endswith("\n<!-- END GENERATED: skill index -->\n"))
        self.assertIn("共 2 个插件、2 个 Skill。标 † 的 1 个改编自其他项目", text)
        self.assertIn("[development](#development) · [writing](#writing)", text)
        self.assertIn("## development\n\n`superskills-development` · 1 个 Skill · Test development.", text)
        self.assertIn(
            "| [`foo`](../plugins/development/skills/foo/) [†](../plugins/development/skills/foo/LICENSE.txt) "
            "| Foo | Test. |",
            text,
        )
        self.assertIn("| [`resume-writing`](../plugins/writing/skills/resume-writing/) | Resume | Test. |", text)
        self.assertLess(text.index("## development"), text.index("## writing"))
        self.assertEqual([], stale_skill_index(self.root))
        self.assertEqual([], stale_documents(self.root))

    def test_skill_index_escapes_table_cells_and_falls_back_to_the_name(self) -> None:
        self.write("docs/skills.md", self.SKILL_INDEX)
        self.write("plugins/writing/skills/resume-writing/SKILL.md", "---\nname: resume-writing\ndescription: CVs | resumes.\n---\n\nNo heading.\n")
        write_manifests(self.root)
        text = (self.root / "docs/skills.md").read_text(encoding="utf-8")
        self.assertIn("| Resume Writing | CVs \\| resumes. |", text)

    def test_skill_index_goes_stale_when_a_description_title_or_license_changes(self) -> None:
        self.write("docs/skills.md", self.SKILL_INDEX)
        write_manifests(self.root)
        self.write("plugins/writing/skills/resume-writing/SKILL.md", "---\nname: resume-writing\ndescription: Changed.\nlicense: MIT\n---\n\n# Resume\n")
        self.assertEqual(["docs/skills.md"], stale_skill_index(self.root))
        write_manifests(self.root)
        self.write("plugins/writing/skills/resume-writing/SKILL.md", "---\nname: resume-writing\ndescription: Changed.\nlicense: MIT\n---\n\n# Resumes\n")
        self.assertEqual(["docs/skills.md"], stale_documents(self.root))
        write_manifests(self.root)
        (self.root / "plugins/development/skills/foo/LICENSE.txt").unlink()
        self.assertEqual(["docs/skills.md"], stale_skill_index(self.root))

    def test_skill_index_is_optional_but_needs_its_markers(self) -> None:
        self.assertEqual([], stale_skill_index(self.root))
        write_manifests(self.root)
        self.assertFalse((self.root / "docs/skills.md").exists())
        self.write("docs/skills.md", "# Skills\n")
        with self.assertRaisesRegex(ManifestError, "docs/skills.md"):
            stale_skill_index(self.root)

    def test_set_version_updates_every_plugin(self) -> None:
        set_version(self.root, "1.2.0")
        versions = {self.load(f"plugins/{category}/plugin.json")["version"] for category in ("development", "writing")}
        self.assertEqual({"1.2.0"}, versions)
        with self.assertRaises(ManifestError):
            set_version(self.root, "next")

    def test_web_package_has_skill_folder_as_root_and_only_runtime_files(self) -> None:
        archives = package(self.root)
        self.assertEqual(["foo.zip", "resume-writing.zip"], sorted(path.name for path in archives))
        with zipfile.ZipFile(self.root / "dist/claude-web/foo.zip") as bundle:
            # LICENSE.txt travels with the Skill: an uploaded ZIP is the only copy its user receives.
            self.assertEqual(["foo/LICENSE.txt", "foo/SKILL.md", "foo/references/details.md"], sorted(bundle.namelist()))

    def test_web_package_is_reproducible_and_can_select_skills(self) -> None:
        first = package(self.root, routes=["development/foo"])[0].read_bytes()
        second = package(self.root, routes=["development/foo"])[0].read_bytes()
        self.assertEqual(first, second)
        self.assertEqual(["foo.zip"], [path.name for path in (self.root / "dist/claude-web").glob("*.zip")])
        with self.assertRaises(PackageError):
            package(self.root, routes=["development/missing"])

    def test_web_package_of_one_skill_keeps_the_other_archives(self) -> None:
        package(self.root)
        package(self.root, routes=["development/foo"])
        names = sorted(path.name for path in (self.root / "dist/claude-web").glob("*.zip"))
        self.assertEqual(["foo.zip", "resume-writing.zip"], names)

    def test_a_source_archive_without_git_keeps_its_marketplaces_at_the_top(self) -> None:
        repo = (self.root / "unpacked").resolve()
        nested = repo / "superskills"
        nested.mkdir(parents=True)
        (repo / ".claude-plugin").mkdir()
        (repo / ".claude-plugin/marketplace.json").write_text("{}", encoding="utf-8")
        self.assertEqual(repo, marketplace_root(nested))

    def test_web_package_leaves_unrelated_archives_in_the_output_directory(self) -> None:
        unrelated = self.root / "downloads" / "holiday-photos.zip"
        unrelated.parent.mkdir()
        unrelated.write_bytes(b"not ours")
        package(self.root, unrelated.parent)
        self.assertEqual(b"not ours", unrelated.read_bytes())
        self.assertTrue((unrelated.parent / "foo.zip").is_file())

    def test_web_package_failure_leaves_no_truncated_archive(self) -> None:
        with mock.patch.object(zipfile.ZipFile, "writestr", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                package(self.root, routes=["development/foo"])
        self.assertEqual([], list((self.root / "dist/claude-web").iterdir()))


if __name__ == "__main__":
    unittest.main()
