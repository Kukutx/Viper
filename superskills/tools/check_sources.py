#!/usr/bin/env python3
"""Report maintenance sources that are due for review or no longer resolve, and how much each repository changed."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path
from typing import Callable, Sequence
from urllib.parse import urljoin

if __package__:
    from .layout import MAINTENANCE_DIR
    from .validator_markdown import parse_markdown_tables
else:
    from layout import MAINTENANCE_DIR
    from validator_markdown import parse_markdown_tables

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_MAX_AGE_MONTHS = 3
# Other error statuses (403, 429, 5xx) are bot protection or transient, not evidence the source moved.
GONE_STATUSES = {404, 410}
URL_RE = re.compile(r"https?://[^\s|)>\]]+")
REVIEWED_RE = re.compile(r"^(\d{4})-(\d{2})$")
GITHUB_REPO_RE = re.compile(r"^https://github\.com/([^/\s]+)/([^/\s#?]+?)(?:\.git)?/?$")
USER_AGENT = "superskills-source-check"
TIMEOUT_SECONDS = 20
# One page of commits answers "none, some or a lot"; a full page is reported as "100 or more".
COMMITS_PER_PAGE = 100

Fetch = Callable[[str], tuple[int, dict | list]]


@dataclass(frozen=True)
class Source:
    file: str
    url: str
    reviewed: str | None
    archived: bool = False


@dataclass(frozen=True)
class Finding:
    source: Source
    reason: str


def collect_sources(root: Path) -> list[Source]:
    sources: list[Source] = []
    for path in sorted((root / MAINTENANCE_DIR).glob("*/*/sources.md")):
        text = path.read_text(encoding="utf-8")
        relative = path.relative_to(root).as_posix()
        rows_by_url: dict[str, tuple[str, bool]] = {}
        for table in parse_markdown_tables(text):
            if "canonical url" not in table.headers or "last reviewed" not in table.headers:
                continue
            url_index = table.headers.index("canonical url")
            reviewed_index = table.headers.index("last reviewed")
            for row in table.rows:
                match = URL_RE.search(row[url_index])
                if match:
                    # A row that says "(archived)" already states what the archive check would report.
                    archived = any("(archived)" in cell.lower() for cell in row)
                    rows_by_url[match.group(0)] = (row[reviewed_index].strip(), archived)
        for url in dict.fromkeys(URL_RE.findall(text)):
            sources.append(Source(relative, url, *rows_by_url.get(url, (None, False))))
    return sources


def months_between(reviewed: str, today: date) -> int | None:
    match = REVIEWED_RE.fullmatch(reviewed)
    if not match:
        return None
    return (today.year - int(match.group(1))) * 12 + today.month - int(match.group(2))


def review_findings(sources: Sequence[Source], today: date, max_age_months: int) -> list[Finding]:
    findings: list[Finding] = []
    for source in sources:
        if source.reviewed is None:
            continue
        age = months_between(source.reviewed, today)
        if age is None:
            findings.append(Finding(source, f"Last reviewed `{source.reviewed}` is not YYYY-MM"))
        elif age > max_age_months:
            findings.append(Finding(source, f"last reviewed {source.reviewed}, {age} months ago"))
    return findings


def http_fetch(url: str) -> tuple[int, dict | list]:
    headers = {"User-Agent": USER_AGENT, "Accept": "application/vnd.github+json, */*"}
    token = os.environ.get("GITHUB_TOKEN")
    if token and url.startswith("https://api.github.com/"):
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read() if url.startswith("https://api.github.com/") else b""
            return response.status, json.loads(body) if body else {}
    except urllib.error.HTTPError as error:
        return error.code, {}


def fetch_twice(fetch: Fetch, url: str) -> tuple[int, dict]:
    """One timeout or dropped connection is not evidence that a source moved."""
    try:
        return fetch(url)
    except OSError:  # URLError and TimeoutError included.
        return fetch(url)


def online_findings(sources: Sequence[Source], fetch: Fetch = http_fetch) -> list[Finding]:
    findings: list[Finding] = []
    refusing: dict[str, bool] = {}

    def refuses_scripts(url: str) -> bool:
        """Some sites (ftc.gov) answer 404 to every scripted request, their home page included."""
        home = urljoin(url, "/")
        if url == home:  # A registered home page that is gone is worth a look.
            return False
        if home not in refusing:
            try:
                refusing[home] = fetch_twice(fetch, home)[0] in GONE_STATUSES
            except OSError:
                refusing[home] = False
        return refusing[home]

    for source in sources:
        repo = GITHUB_REPO_RE.fullmatch(source.url)
        target = f"https://api.github.com/repos/{repo.group(1)}/{repo.group(2)}" if repo else source.url
        try:
            status, payload = fetch_twice(fetch, target)
        except OSError as error:
            findings.append(Finding(source, f"could not be reached ({error})"))
            continue
        if status in GONE_STATUSES and (repo or not refuses_scripts(source.url)):
            findings.append(Finding(source, f"no longer exists (HTTP {status})"))
        elif repo and payload.get("archived") and not source.archived:
            findings.append(Finding(source, "repository is archived"))
    return findings


def countable(source: Source) -> re.Match[str] | None:
    """The match of a GitHub repository whose commits since its last review can be counted."""
    if source.reviewed is None or not REVIEWED_RE.fullmatch(source.reviewed):
        return None
    return GITHUB_REPO_RE.fullmatch(source.url)


def upstream_changes(sources: Sequence[Source], fetch: Fetch = http_fetch) -> dict[Source, int]:
    """Commits of each registered GitHub repository since the first day of its review month, COMMITS_PER_PAGE at most.

    Counting from that first day can include commits the review already saw, but a zero is then a real zero. A source
    without a valid review month, or whose commits could not be read, is left out: unknown is not "unchanged"
    (unread_sources names the latter).
    """
    changes: dict[Source, int] = {}
    answers: dict[str, int | None] = {}
    for source in sources:
        repo = countable(source)
        if not repo:
            continue
        target = (
            f"https://api.github.com/repos/{repo.group(1)}/{repo.group(2)}/commits"
            f"?since={source.reviewed}-01T00:00:00Z&per_page={COMMITS_PER_PAGE}"
        )
        if target not in answers:
            try:
                status, payload = fetch_twice(fetch, target)
            except OSError:
                status, payload = 0, []
            answers[target] = len(payload) if status == 200 and isinstance(payload, list) else None
        commits = answers[target]
        if commits is not None:
            changes[source] = commits
    return changes


def unread_sources(sources: Sequence[Source], changes: dict[Source, int]) -> list[str]:
    """Repositories whose commits should have been counted and could not be read, once each."""
    return sorted({source.url for source in sources if countable(source) and source not in changes})


def describe_commits(commits: int) -> str:
    if commits >= COMMITS_PER_PAGE:
        return f"{COMMITS_PER_PAGE} or more commits"
    return {0: "no commits", 1: "1 commit"}.get(commits, f"{commits} commits")


def with_changes(findings: Sequence[Finding], changes: dict[Source, int]) -> list[Finding]:
    """The review-age findings, each saying how much there is to read again."""
    told = []
    for finding in findings:
        if finding.source in changes:
            commits = describe_commits(changes[finding.source])
            finding = replace(finding, reason=f"{finding.reason}; {commits} upstream since that month")
        told.append(finding)
    return told


def busy_sources(findings: Sequence[Finding], changes: dict[Source, int]) -> list[str]:
    """Repositories that changed a lot although their review is not due yet, once each."""
    due = {finding.source.url for finding in findings}
    return sorted({source.url for source, commits in changes.items() if commits >= COMMITS_PER_PAGE} - due)


def render_report(
    findings: Sequence[Finding], checked: int, online: bool, busy: Sequence[str] = (), unread: Sequence[str] = ()
) -> str:
    mode = "review age, missing pages, archived repositories and upstream commits" if online else "review age only"
    early = [
        "",
        "## Changed a lot, review not due yet",
        "",
        f"{COMMITS_PER_PAGE} or more commits since the month of the last review. These alone open no issue.",
        "",
        *(f"- {url}" for url in busy),
    ] if busy else []
    lines = ["# Skill source freshness", "", f"Checked {checked} sources ({mode})."]
    if unread:
        lines += [
            "",
            f"Upstream commits could not be read for {len(unread)} of the repositories, so whether they changed is "
            "unknown. Without `GITHUB_TOKEN` GitHub answers 60 requests an hour.",
        ]
    if not findings:
        return "\n".join([*lines, "", "All registered sources are current.", *early]) + "\n"
    lines += [
        "",
        "Re-read each source below, update the owning Skill only where a decision actually changes, "
        "then set its `Last reviewed` month. Nothing here is applied automatically.",
    ]
    by_file: dict[str, list[Finding]] = {}
    for finding in findings:
        by_file.setdefault(finding.source.file, []).append(finding)
    for file, items in by_file.items():
        lines += ["", f"## `{file}`", ""]
        lines += [f"- {item.source.url} — {item.reason}" for item in items]
    return "\n".join([*lines, *early]) + "\n"


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--max-age-months", type=int, default=DEFAULT_MAX_AGE_MONTHS)
    parser.add_argument("--online", action="store_true", help="Also request every source URL.")
    parser.add_argument("--report", type=Path, help="Write the Markdown report to this path.")
    parser.add_argument("--github-output", type=Path, help="Append findings=<true|false> for a workflow step.")
    return parser


def main(argv: Sequence[str] | None = None, fetch: Fetch = http_fetch) -> int:
    args = build_parser().parse_args(argv)
    sources = collect_sources(args.root.resolve())
    findings = review_findings(sources, date.today(), args.max_age_months)
    busy: list[str] = []
    unread: list[str] = []
    if args.online:
        # Missing and archived sources first: they matter more than the counts when the request limit runs out.
        unavailable = online_findings(sources, fetch)
        changes = upstream_changes(sources, fetch)
        busy = busy_sources(findings, changes)
        unread = unread_sources(sources, changes)
        findings = with_changes(findings, changes) + unavailable
    report = render_report(findings, len(sources), args.online, busy, unread)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(report, encoding="utf-8")
    if args.github_output:
        with args.github_output.open("a", encoding="utf-8") as output:
            output.write(f"findings={'true' if findings else 'false'}\n")
    sys.stdout.reconfigure(encoding="utf-8")
    print(report, end="")
    return 0


if __name__ == "__main__":
    sys.exit(main())
