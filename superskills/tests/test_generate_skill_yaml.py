from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from tools.generate_openai_yaml import generate as generate_openai
from tools.generate_skill_yaml import derive_triggers, generate as generate_skill_yaml


class GeneratorTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        skill = self.root / "plugins/development/skills/foo"
        skill.mkdir(parents=True)
        (skill / "SKILL.md").write_text(
            "---\nname: foo\ndescription: Fix a broken build. Use when the build fails, not for a passing build.\n---\n\n# Foo\n",
            encoding="utf-8",
        )

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_skill_yaml_matches_frontmatter(self) -> None:
        generated = generate_skill_yaml(self.root)
        path = self.root / "plugins/development/skills/foo/skill.yaml"
        self.assertIn(path, generated)
        text = generated[path]
        self.assertIn("name: foo", text)
        self.assertIn("title: Foo", text)
        self.assertIn("description: Fix a broken build.", text)
        self.assertIn("category: development", text)
        self.assertIn("include_in_prompt: false", text)

    def test_a_title_yaml_would_misread_is_quoted(self) -> None:
        skill = self.root / "plugins/development/skills/foo/SKILL.md"
        skill.write_text(skill.read_text(encoding="utf-8").replace("# Foo\n", "# Foo: the basics\n"), encoding="utf-8")
        text = generate_skill_yaml(self.root)[skill.parent / "skill.yaml"]
        self.assertIn('title: "Foo: the basics"\n', text)

    def test_triggers_come_from_use_when_clause(self) -> None:
        triggers = derive_triggers(
            "foo", "Fix a broken build. Use when the build fails, not for a passing build."
        )
        self.assertEqual(["foo", "the build fails"], triggers)

    def test_openai_yaml_sits_in_the_skill_folder_in_openai_schema(self) -> None:
        generated = generate_openai(self.root)
        # Codex and ChatGPT read <skill>/agents/openai.yaml, with display fields under `interface`.
        path = self.root / "plugins/development/skills/foo/agents/openai.yaml"
        self.assertIn(path, generated)
        text = generated[path]
        self.assertIn('interface:\n  display_name: "Foo"\n', text)
        self.assertIn("policy:\n  allow_implicit_invocation: true\n", text)
        # The 25-64 character UI blurb is not the routing description, and no MCP tool is needed.
        self.assertNotIn("short_description", text)
        self.assertNotIn("dependencies", text)

    def test_router_is_explicit_only_on_openai_hosts(self) -> None:
        router = self.root / "plugins/meta/skills/skill-router"
        router.mkdir(parents=True)
        (router / "SKILL.md").write_text("---\nname: skill-router\ndescription: Route.\n---\n\n# Skill Router\n", encoding="utf-8")
        text = generate_openai(self.root)[router / "agents/openai.yaml"]
        self.assertIn("allow_implicit_invocation: false", text)

    def test_full_run_removes_the_legacy_top_level_tree(self) -> None:
        from tools.generate_openai_yaml import main as openai_main

        legacy = self.root / "agents/development/foo/openai.yaml"
        legacy.parent.mkdir(parents=True)
        legacy.write_text("display_name: Foo\n", encoding="utf-8")
        self.assertEqual(1, openai_main(["--root", str(self.root), "--check"]))
        self.assertEqual(0, openai_main(["--root", str(self.root)]))
        self.assertFalse((self.root / "agents").exists())
        self.assertEqual(0, openai_main(["--root", str(self.root), "--check"]))

    def test_check_mode_detects_missing_file(self) -> None:
        from tools.generate_skill_yaml import main as skill_main

        self.assertEqual(1, skill_main(["--root", str(self.root), "--check"]))

    def test_single_skill_run_never_deletes_other_openai_files(self) -> None:
        from tools.generate_openai_yaml import main as openai_main

        second = self.root / "plugins/development/skills/bar"
        second.mkdir(parents=True)
        (second / "SKILL.md").write_text(
            "---\nname: bar\ndescription: Bar work.\n---\n\n# Bar\n",
            encoding="utf-8",
        )
        self.assertEqual(0, openai_main(["--root", str(self.root)]))
        self.assertEqual(
            0, openai_main(["--root", str(self.root), "--skill", "development/foo"])
        )
        self.assertTrue((second / "agents/openai.yaml").is_file())
        self.assertTrue((self.root / "plugins/development/skills/foo/agents/openai.yaml").is_file())


if __name__ == "__main__":
    unittest.main()
