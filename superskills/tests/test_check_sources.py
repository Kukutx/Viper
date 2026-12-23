from __future__ import annotations

import io
import tempfile
import unittest
from contextlib import redirect_stdout
from dataclasses import replace
from datetime import date
from pathlib import Path

from tools.check_sources import (
    COMMITS_PER_PAGE,
    busy_sources,
    collect_sources,
    main,
    online_findings,
    render_report,
    review_findings,
    upstream_changes,
    with_changes,
)

REGISTER = (
    "# Sources\n\n"
    "| Source | Canonical URL | Used for | Last reviewed |\n"
    "| --- | --- | --- | --- |\n"
    "| Docs | https://docs.example.org/ | engine behavior | 2026-09 |\n"
    "| Repo | https://github.com/example/repo | patterns | 2026-01 |\n\n"
    "- Unregistered anchor\n  - https://example.org/guide\n"
)


REPO_API = "https://api.github.com/repos/example/repo"


class CheckSourcesTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        path = self.root / "maintenance/development/foo/sources.md"
        path.parent.mkdir(parents=True)
        path.write_text(REGISTER, encoding="utf-8")
        self.sources = collect_sources(self.root)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_collects_registered_and_prose_urls(self) -> None:
        self.assertEqual(
            [("https://docs.example.org/", "2026-09"), ("https://github.com/example/repo", "2026-01"),
             ("https://example.org/guide", None)],
            [(source.url, source.reviewed) for source in self.sources],
        )

    def test_only_reviews_older_than_limit_are_reported(self) -> None:
        findings = review_findings(self.sources, date(2026, 10, 4), 6)
        self.assertEqual(["https://github.com/example/repo"], [finding.source.url for finding in findings])
        self.assertIn("9 months ago", findings[0].reason)

    def test_online_reports_missing_pages_and_archived_repositories(self) -> None:
        def fetch(url: str) -> tuple[int, dict]:
            if url == REPO_API:
                return 200, {"archived": True}
            if url == "https://example.org/guide":
                return 404, {}
            return 200, {}

        reasons = [finding.reason for finding in online_findings(self.sources, fetch)]
        self.assertEqual(["repository is archived", "no longer exists (HTTP 404)"], reasons)

    def test_bot_protection_status_is_not_reported(self) -> None:
        self.assertEqual([], online_findings(self.sources, lambda url: (429, {})))

    def test_site_that_answers_404_to_every_script_is_not_reported(self) -> None:
        asked: list[str] = []

        def fetch(url: str) -> tuple[int, dict]:
            asked.append(url)
            return (404, {}) if url.startswith("https://example.org/") else (200, {})

        guide = self.sources[-1]
        self.assertEqual([], online_findings([*self.sources, guide], fetch))
        self.assertEqual(1, asked.count("https://example.org/"), "the home page is asked once per site")
        # A registered home page is still reported, and does not change the answer for the other pages.
        home = replace(guide, url="https://example.org/")
        self.assertEqual([home], [finding.source for finding in online_findings([home, guide], fetch)])

    def test_missing_home_page_and_missing_repository_are_reported(self) -> None:
        def fetch(url: str) -> tuple[int, dict]:
            return (404, {}) if url in ("https://docs.example.org/", REPO_API) else (200, {})

        self.assertEqual(
            ["https://docs.example.org/", "https://github.com/example/repo"],
            [finding.source.url for finding in online_findings(self.sources, fetch)],
        )

    def test_repository_registered_as_archived_is_not_reported_again(self) -> None:
        path = self.root / "maintenance/development/foo/sources.md"
        path.write_text(REGISTER.replace("| Repo |", "| Repo (archived) |"), encoding="utf-8")
        sources = collect_sources(self.root)

        def fetch(archived: bool, status: int = 200):
            return lambda url: (status, {"archived": archived}) if url == REPO_API else (200, {})

        self.assertEqual([], online_findings(sources, fetch(archived=True)))
        self.assertEqual(1, len(online_findings(sources, fetch(archived=True, status=404))))
        # Its review date still counts.
        self.assertEqual(1, len(review_findings(sources, date(2026, 10, 4), 6)))

    def test_one_dropped_connection_is_retried(self) -> None:
        asked: set[str] = set()

        def fetch(url: str) -> tuple[int, dict]:
            if url not in asked:
                asked.add(url)
                raise TimeoutError("timed out")
            return 200, {}

        self.assertEqual([], online_findings(self.sources, fetch))

    def test_unreachable_source_is_a_finding_not_a_crash(self) -> None:
        def fetch(url: str) -> tuple[int, dict]:
            raise TimeoutError("timed out")

        self.assertEqual(3, len(online_findings(self.sources, fetch)))

    def reasons_with(self, answer: tuple[int, dict | list]) -> list[str]:
        findings = review_findings(self.sources, date(2026, 10, 4), 6)
        changes = upstream_changes(self.sources, lambda url: answer)
        return [finding.reason for finding in with_changes(findings, changes)]

    def test_due_repository_says_how_much_changed(self) -> None:
        for commits, words in ((0, "no commits"), (1, "1 commit upstream"), (37, "37 commits"),
                               (COMMITS_PER_PAGE, "100 or more commits")):
            with self.subTest(commits=commits):
                reasons = self.reasons_with((200, [{}] * commits))
                self.assertEqual(1, len(reasons))
                self.assertIn("9 months ago; ", reasons[0])
                self.assertIn(words, reasons[0])

    def test_unreadable_commits_are_not_called_unchanged(self) -> None:
        for answer in ((403, {}), (200, {"message": "odd"}), (409, {})):
            with self.subTest(answer=answer):
                self.assertNotIn("commit", self.reasons_with(answer)[0])

        def fetch(url: str) -> tuple[int, dict | list]:
            raise TimeoutError("timed out")

        self.assertEqual({}, upstream_changes(self.sources, fetch))

    def test_commits_are_counted_from_the_review_month_and_only_for_registered_repositories(self) -> None:
        asked: list[str] = []

        def fetch(url: str) -> tuple[int, dict | list]:
            asked.append(url)
            return 200, []

        upstream_changes([*self.sources, *self.sources], fetch)
        self.assertEqual(
            ["https://api.github.com/repos/example/repo/commits?since=2026-01-01T00:00:00Z&per_page=100"], asked
        )

    def test_busy_repository_is_listed_only_while_its_review_is_not_due(self) -> None:
        changes = upstream_changes(self.sources, lambda url: (200, [{}] * COMMITS_PER_PAGE))
        due = review_findings(self.sources, date(2026, 10, 4), 6)
        self.assertEqual([], busy_sources(due, changes))
        self.assertEqual(["https://github.com/example/repo"], busy_sources([], changes))
        report = render_report([], 3, online=True, busy=busy_sources([], changes))
        self.assertIn("All registered sources are current.", report)
        self.assertIn("## Changed a lot, review not due yet", report)
        self.assertNotIn("Changed a lot", render_report([], 3, online=True))

    def test_report_states_when_everything_is_current(self) -> None:
        self.assertIn("All registered sources are current.", render_report([], 3, online=True))


class CommandTestCase(unittest.TestCase):
    """The command as the monthly workflow runs it: one repository due, two reviewed this month."""

    def run_main(self, fetch, *, due: bool = True) -> tuple[str, str]:
        month = date.today().strftime("%Y-%m")
        rows = [("busy", month), ("quiet", month)] + ([("due", "2020-01")] if due else [])
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "maintenance/development/foo/sources.md"
            path.parent.mkdir(parents=True)
            path.write_text(
                "| Source | Canonical URL | Used for | Last reviewed |\n| --- | --- | --- | --- |\n"
                + "".join(f"| {name} | https://github.com/example/{name} | x | {seen} |\n" for name, seen in rows),
                encoding="utf-8",
            )
            with redirect_stdout(io.TextIOWrapper(io.BytesIO())):
                main(
                    ["--root", temp, "--online", "--report", str(root / "report.md"),
                     "--github-output", str(root / "output")],
                    fetch,
                )
            return (root / "report.md").read_text(encoding="utf-8"), (root / "output").read_text(encoding="utf-8")

    @staticmethod
    def answer(url: str) -> tuple[int, dict | list]:
        commits = {"busy": COMMITS_PER_PAGE, "quiet": COMMITS_PER_PAGE - 1, "due": 3}
        return 200, [{}] * commits[url.split("/")[5]] if "/commits?" in url else {}

    def test_a_busy_repository_alone_opens_no_issue(self) -> None:
        report, output = self.run_main(self.answer, due=False)
        self.assertEqual("findings=false\n", output)
        self.assertIn("## Changed a lot, review not due yet", report)
        self.assertIn("- https://github.com/example/busy\n", report)
        self.assertNotIn("example/quiet", report)
        self.assertNotIn("could not be read", report)

    def test_a_due_repository_opens_one_and_the_busy_one_stays_listed(self) -> None:
        report, output = self.run_main(self.answer)
        self.assertEqual("findings=true\n", output)
        self.assertIn("; 3 commits upstream since that month", report)
        self.assertIn("- https://github.com/example/busy\n", report)

    def test_a_missing_repository_opens_one_before_its_review_is_due(self) -> None:
        report, output = self.run_main(lambda url: (404, {}) if "/quiet" in url else self.answer(url), due=False)
        self.assertEqual("findings=true\n", output)
        self.assertIn("https://github.com/example/quiet — no longer exists (HTTP 404)", report)

    def test_unread_commits_are_said_and_come_after_missing_pages(self) -> None:
        asked: list[str] = []

        def fetch(url: str) -> tuple[int, dict | list]:
            asked.append(url)
            return (403, {}) if "/commits?" in url else (200, {})

        report, output = self.run_main(fetch, due=False)
        self.assertEqual("findings=false\n", output)
        self.assertIn("could not be read for 2 of the repositories", report)
        self.assertEqual([False, False, True, True], ["/commits?" in url for url in asked])


if __name__ == "__main__":
    unittest.main()
