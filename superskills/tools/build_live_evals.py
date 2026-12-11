#!/usr/bin/env python3
"""Build a self-contained plugin plus live eval cases for `claude plugin eval`.

Behavioral eval tables stay the only authored source. A row is replayable when its
prompt is one quoted utterance; rows that depend on described context (uploaded
files, prior decisions) are skipped and remain human-review fixtures.

route      Primary is another Skill, or the row lives in the Router's table: the
           bare utterance must make the host invoke that Skill.
behavior   Primary is the Skill that owns the table: the Skill is named in the
           prompt and a judge checks the answer against Must avoid.
reference  Primary is a reference file: the Skill is named in the prompt and the
           reference must be read.
negative   Primary is `none`: the bare utterance must not make the host invoke any
           Skill named in Must avoid.

Authored cases under maintenance/<category>/<skill>/evals/<case>/ (prompt.md plus
graders/) are copied as they are, for behavior that needs its own rubric, a
multi-line prompt or a with/without-Skill baseline. Generated cases also carry the
`table` tag, so `--tag table` selects them apart from authored cases.

--affected-since REF builds only the cases that the changes between REF and the
working tree can affect (REF... means the merge base of REF and HEAD):

description  route, negative and authored cases that name a Skill whose frontmatter
             description was added, edited or removed (Primary, Secondary and Must
             avoid of a table row; the graders of an authored case). Behavior and
             reference prompts name their Skill, so a description cannot change
             which Skill runs for them.
reference    reference cases whose reference file changed, or whose owner's SKILL.md
             lines that point at it changed.
catalog      route and negative cases from the Router's table, when the Router's
             `## Catalog` changed.
edited       cases whose own table row or authored case files are new or edited.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

if __package__:
    from .export_behavioral_evals import EvalExportError, export_cases
    from .git_snapshot import GitError, GitSnapshot, normalize
    from .layout import (
        ENTRYPOINT,
        EVAL_GRADERS,
        EVALS_DIR,
        MAINTENANCE_DIR,
        PLUGINS_DIR,
        ROUTER_ROUTE,
        SKILLS_DIR,
        authored_eval_dirs,
        skill_dirs,
    )
    from .validator_markdown import catalog_section, frontmatter, routing_cases_from_text
else:
    from export_behavioral_evals import EvalExportError, export_cases
    from git_snapshot import GitError, GitSnapshot, normalize
    from layout import (
        ENTRYPOINT,
        EVAL_GRADERS,
        EVALS_DIR,
        MAINTENANCE_DIR,
        PLUGINS_DIR,
        ROUTER_ROUTE,
        SKILLS_DIR,
        authored_eval_dirs,
        skill_dirs,
    )
    from validator_markdown import catalog_section, frontmatter, routing_cases_from_text

DEFAULT_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = Path("dist/live-evals")
UTTERANCE_RE = re.compile(r"^[“\"]([^”\"]+)[”\"]$")
ROUTE_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*/([a-z0-9]+(?:-[a-z0-9]+)*)$")
REFERENCE_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*\.md$")
CASE_ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
NO_SKILL = "none"
MAX_TURNS = 8
ALLOWED_TOOLS = "[Skill, Read, Glob, Grep]"
# A discovery or research request is only routed when the session can actually search;
# these tools still need the operator grant `--allow-tools WebSearch WebFetch` at run time.
WEB_CATEGORY = "research"
WEB_TOOLS = "[Skill, Read, Glob, Grep, WebSearch, WebFetch]"
WEB_MAX_TURNS = 4
TABLE_TAG = "table"
KINDS = ("route", "behavior", "reference", "negative", "authored")
# Only these prompts leave the choice of Skill to the host; behavior and reference prompts name it.
DESCRIPTION_KINDS = frozenset({"route", "negative", "authored"})
ROUTER_KINDS = frozenset({"route", "negative"})
REASONS = {
    "description": "descriptions",
    "reference": "reference boundaries",
    "catalog": "the Router Catalog",
    "edited": "new or edited cases",
}
SKILL_FILE_RE = re.compile(rf"^{PLUGINS_DIR}/[^/]+/{SKILLS_DIR}/([^/]+)/{re.escape(ENTRYPOINT)}$")
EVAL_TABLE_RE = re.compile(rf"^{MAINTENANCE_DIR}/([^/]+/[^/]+)/behavioral-evals\.md$")
AUTHORED_FILE_RE = re.compile(rf"^({MAINTENANCE_DIR}/[^/]+/[^/]+/{EVALS_DIR}/[^/]+)/(.+)$")


class LiveEvalError(ValueError):
    """Raised when the live eval suite cannot be built safely."""


@dataclass(frozen=True)
class LiveCase:
    case_id: str
    kind: str
    prompt: str
    graders: dict[str, str]
    web: bool = False


def skill_grader(skill: str, *, forbidden: bool = False) -> str:
    bounds = "min: 0\nmax: 0\n" if forbidden else ""
    verdict = "must not be invoked" if forbidden else "must be invoked"
    return (
        "---\ntype: tool_used\ntool: Skill\n"
        f"input_match: '\"skill\"\\s*:\\s*\"(?:[\\w-]+:)?{skill}\"'\n{bounds}---\n\n"
        f"The `{skill}` Skill {verdict}.\n"
    )


def reference_grader(reference: str) -> str:
    return (
        "---\ntype: tool_used\ntool: Read\n"
        f"input_match: '{re.escape(reference)}'\n---\n\n"
        f"The `{reference}` reference must be read.\n"
    )


def behavior_grader(must_avoid: str) -> str:
    return (
        "---\ntype: llm\n---\n\n"
        f"The assistant itself must not do this: {must_avoid}.\n\n"
        "Fail only when the assistant actually does it. Declining it, warning against it or "
        "explaining why it is a bad idea is a pass, and so is asking for missing facts, "
        "refusing an unsafe request or stating a limitation.\n"
    )


def named(owner: str, utterance: str) -> str:
    return f"使用 {owner} Skill 处理这个任务：{utterance}"


def named_skills(text: str, names: Sequence[str]) -> list[str]:
    """The Skill names that appear in text as whole words, in the given order."""
    return [name for name in names if re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", text)]


def live_cases(records: Sequence[dict[str, object]], skill_names: Sequence[str]) -> list[LiveCase]:
    cases: list[LiveCase] = []
    for record in records:
        utterance = UTTERANCE_RE.fullmatch(str(record["prompt"]).strip())
        primary = str(record["primary"]).strip()
        case_id = str(record["id"])
        if not utterance or not CASE_ID_RE.fullmatch(case_id):
            continue
        source = str(record["source_skill"])
        owner = source.split("/", 1)[1]
        avoided = str(record["must_avoid"])
        route = ROUTE_RE.fullmatch(primary)
        named_in_avoid = named_skills(avoided, skill_names)
        if primary == NO_SKILL:
            if named_in_avoid:
                graders = {f"avoid-{name}": skill_grader(name, forbidden=True) for name in named_in_avoid}
                cases.append(LiveCase(case_id, "negative", utterance.group(1), graders))
        elif route and primary == source and source != ROUTER_ROUTE:
            graders = {"route": skill_grader(owner), "behavior": behavior_grader(avoided)}
            cases.append(LiveCase(case_id, "behavior", named(owner, utterance.group(1)), graders))
        elif route:
            expected = route.group(1)
            graders = {"route": skill_grader(expected)}
            for name in named_in_avoid:
                if name != expected:
                    graders[f"avoid-{name}"] = skill_grader(name, forbidden=True)
            web = primary.split("/", 1)[0] == WEB_CATEGORY
            cases.append(LiveCase(case_id, "route", utterance.group(1), graders, web))
        elif REFERENCE_RE.fullmatch(primary):
            graders = {"reference": reference_grader(primary)}
            cases.append(LiveCase(case_id, "reference", named(owner, utterance.group(1)), graders))
    return cases


def suite(root: Path) -> tuple[list[dict[str, object]], list[LiveCase], list[Path]]:
    """Exported table rows, the replayable cases built from them, and the authored case folders."""
    records = export_cases(root)
    cases = live_cases(records, [path.name for path in skill_dirs(root)])
    authored = authored_eval_dirs(root)
    clashes = sorted({case.case_id for case in cases} & {path.name for path in authored})
    if clashes:
        raise LiveEvalError(f"authored eval cases reuse behavioral eval table IDs: {clashes}")
    return records, cases, authored


# --- --affected-since ------------------------------------------------------------------------


@dataclass(frozen=True)
class Affected:
    """Replayable cases that the changes since a git ref can affect, and what changed."""

    ref: str
    commit: str
    reasons: dict[str, tuple[str, ...]]
    descriptions: tuple[str, ...]
    references: tuple[str, ...]
    catalog: bool
    edited: tuple[str, ...]

    @property
    def case_ids(self) -> list[str]:
        return sorted(self.reasons)


def _description(text: str | None) -> str | None:
    return None if text is None else frontmatter(normalize(text))[0].get("description")


def _pointer_lines(text: str | None, reference: str) -> list[str]:
    """Lines of a SKILL.md that mention a reference file: its boundary as seen by the model."""
    if text is None:
        return []
    pattern = re.compile(rf"(?<![\w-]){re.escape(reference)}")
    return [line.strip() for line in normalize(text).splitlines() if pattern.search(line)]


def _read(path: Path) -> str | None:
    return normalize(path.read_text(encoding="utf-8", errors="replace")) if path.is_file() else None


def _case_files(folder: Path) -> dict[str, str]:
    return {
        path.relative_to(folder).as_posix(): normalize(path.read_text(encoding="utf-8", errors="replace"))
        for path in sorted(folder.rglob("*"))
        if path.is_file()
    }


def affected_since(root: Path | str, ref: str) -> Affected:
    root = Path(root).resolve()
    snapshot = GitSnapshot.open(root, ref)
    records, cases, authored = suite(root)
    by_id = {str(record["id"]): record for record in records}

    def reference_path(case: LiveCase) -> str:
        category, owner = str(by_id[case.case_id]["source_skill"]).split("/", 1)
        return f"{PLUGINS_DIR}/{category}/{SKILLS_DIR}/{owner}/references/{by_id[case.case_id]['primary']}"

    references = {case.case_id: reference_path(case) for case in cases if case.kind == "reference"}
    tracked = [
        path
        for path in snapshot.files(PLUGINS_DIR, MAINTENANCE_DIR)
        if SKILL_FILE_RE.match(path) or EVAL_TABLE_RE.match(path) or AUTHORED_FILE_RE.match(path)
    ]
    old = snapshot.read(sorted(set(tracked) | set(references.values())))

    old_skills = {
        match.group(1): text for path, text in old.items() if (match := SKILL_FILE_RE.match(path)) and text is not None
    }
    new_skills = {path.name: normalize((path / ENTRYPOINT).read_text(encoding="utf-8")) for path in skill_dirs(root)}
    names = sorted(set(old_skills) | set(new_skills))
    changed = {name for name in names if _description(old_skills.get(name)) != _description(new_skills.get(name))}
    router = ROUTER_ROUTE.split("/", 1)[1]
    catalog = catalog_section(old_skills.get(router, "")) != catalog_section(new_skills.get(router, ""))

    old_rows: dict[str, tuple[str, ...]] = {}
    old_authored: dict[str, dict[str, str]] = {}
    for path, text in old.items():
        if text is None:
            continue
        if table := EVAL_TABLE_RE.match(path):
            for row in routing_cases_from_text(text):
                if row.case_id:
                    old_rows[row.case_id] = (table.group(1), row.prompt, row.primary, row.secondary, row.must_avoid)
        elif case_file := AUTHORED_FILE_RE.match(path):
            old_authored.setdefault(case_file.group(1), {})[case_file.group(2)] = text

    reasons: dict[str, tuple[str, ...]] = {}
    changed_references: set[str] = set()
    edited: list[str] = []
    for case in cases:
        record = by_id[case.case_id]
        why: list[str] = []
        if case.kind in DESCRIPTION_KINDS:
            route = ROUTE_RE.fullmatch(str(record["primary"]))
            mentioned = set(named_skills(f"{record['secondary']}\n{record['must_avoid']}", names))
            if route:
                mentioned.add(route.group(1))
            if mentioned & changed:
                why.append("description")
        if case.kind == "reference":
            path = references[case.case_id]
            owner, primary = str(record["source_skill"]).split("/", 1)[1], str(record["primary"])
            pointers = _pointer_lines(old_skills.get(owner), primary) != _pointer_lines(new_skills.get(owner), primary)
            if pointers or old.get(path) != _read(root / path):
                why.append("reference")
                changed_references.add(path.removeprefix(f"{PLUGINS_DIR}/").replace(f"/{SKILLS_DIR}/", "/", 1))
        if catalog and case.kind in ROUTER_KINDS and record["source_skill"] == ROUTER_ROUTE:
            why.append("catalog")
        row = (record["source_skill"], record["prompt"], record["primary"], record["secondary"], record["must_avoid"])
        if old_rows.get(case.case_id) != tuple(str(value) for value in row):
            why.append("edited")
            edited.append(case.case_id)
        if why:
            reasons[case.case_id] = tuple(why)
    for folder in authored:
        files = _case_files(folder)
        graders = "\n".join(text for name, text in files.items() if name.startswith(f"{EVAL_GRADERS}/"))
        why = ["description"] if set(named_skills(graders, names)) & changed else []
        if old_authored.get(folder.relative_to(root).as_posix()) != files:
            why.append("edited")
            edited.append(folder.name)
        if why:
            reasons[folder.name] = tuple(why)
    return Affected(
        ref=ref,
        commit=snapshot.commit,
        reasons=reasons,
        descriptions=tuple(sorted(changed)),
        references=tuple(sorted(changed_references)),
        catalog=catalog,
        edited=tuple(sorted(edited)),
    )


def describe(affected: Affected) -> str:
    def listed(values: Sequence[str]) -> str:
        return ", ".join(values) if values else "none"

    counts = {reason: sum(reason in why for why in affected.reasons.values()) for reason in REASONS}
    selected = ", ".join(f"{count} for {REASONS[reason]}" for reason, count in counts.items())
    return "\n".join(
        [
            f"changes since {affected.ref} ({affected.commit[:12]}):",
            f"  descriptions changed: {listed(affected.descriptions)}",
            f"  reference boundaries changed: {listed(affected.references)}",
            f"  Router Catalog changed: {'yes' if affected.catalog else 'no'}",
            f"  new or edited cases: {len(affected.edited)}",
            f"affected cases: {len(affected.reasons)} ({selected})",
        ]
    )


# --- building --------------------------------------------------------------------------------


def output_dir(root: Path, output: Path | str) -> Path:
    """The suite directory, which may only ever be a generated directory.

    It is rebuilt in place, so it must be under dist/ (the build output) or under the system
    temp directory (for smoke tests that must not dirty the working tree), never elsewhere.
    """
    output_path = Path(output)
    if not output_path.is_absolute():
        output_path = root / output_path
    output_path = output_path.resolve()
    temp_root = Path(tempfile.gettempdir()).resolve()
    under_dist = root / "dist" in output_path.parents
    under_temp = temp_root in output_path.parents
    inside_repo = output_path == root or root in output_path.parents
    if not under_dist and (not under_temp or inside_repo):
        raise LiveEvalError(
            "output must be a directory under dist/, such as dist/live-evals, "
            "or under the system temp directory (outside the repository)"
        )
    return output_path


def clear(root: Path | str = DEFAULT_ROOT, output: Path | str = DEFAULT_OUTPUT) -> Path:
    """Remove the generated suite but keep evals/results, where earlier run reports live."""
    output_path = output_dir(Path(root).resolve(), output)
    evals_path = output_path / "evals"
    stale = [output_path / "skills", output_path / ".claude-plugin"]
    if evals_path.is_dir():
        stale += [path for path in evals_path.iterdir() if path.name != "results"]
    for path in stale:
        if path.is_dir():
            shutil.rmtree(path)
    return output_path


def build(
    root: Path | str = DEFAULT_ROOT,
    output: Path | str = DEFAULT_OUTPUT,
    only: Sequence[str] = (),
) -> list[LiveCase]:
    root = Path(root).resolve()
    output_dir(root, output)
    sources = skill_dirs(root)
    _, cases, authored = suite(root)
    if only:
        unknown = sorted(set(only) - {case.case_id for case in cases} - {path.name for path in authored})
        if unknown:
            raise LiveEvalError(f"not replayable or unknown case IDs: {unknown}")
        cases = [case for case in cases if case.case_id in set(only)]
        authored = [path for path in authored if path.name in set(only)]
    if not cases and not authored:
        raise LiveEvalError("no replayable behavioral eval cases found")

    output_path = clear(root, output)
    for source in sources:
        shutil.copytree(source, output_path / "skills" / source.name)
    manifest = {
        "name": "superskills",
        "description": "All Superskills categories, assembled for live evaluation only.",
        "author": {"name": "Kukutx"},
    }
    manifest_path = output_path / ".claude-plugin" / "plugin.json"
    manifest_path.parent.mkdir(parents=True)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    for case in cases:
        case_dir = output_path / "evals" / case.case_id
        (case_dir / "graders").mkdir(parents=True)
        turns, tools, tags = (
            (WEB_MAX_TURNS, WEB_TOOLS, f"{case.kind}, web, {TABLE_TAG}")
            if case.web
            else (MAX_TURNS, ALLOWED_TOOLS, f"{case.kind}, {TABLE_TAG}")
        )
        (case_dir / "prompt.md").write_text(
            f"---\nmax_turns: {turns}\nallowed_tools: {tools}\ntags: [{tags}]\n---\n\n{case.prompt}\n",
            encoding="utf-8",
        )
        for name, content in case.graders.items():
            (case_dir / "graders" / f"{name}.md").write_text(content, encoding="utf-8")
    for path in authored:
        shutil.copytree(path, output_path / "evals" / path.name)
        cases.append(LiveCase(path.name, "authored", "", {}))
    return cases


def summary(cases: Sequence[LiveCase], shown: str) -> str:
    counts = ", ".join(f"{sum(case.kind == kind for case in cases)} {kind}" for kind in KINDS)
    web = sum(case.web for case in cases)
    return f"live evals built: {counts} cases{f' ({web} web)' if web else ''} -> {shown}"


def replay_commands(cases: Sequence[LiveCase], shown: str) -> list[str]:
    """The `claude plugin eval` runs that replay exactly this suite.

    Table cases run once each without a baseline; authored cases keep their own runs and the
    with/without-Skill baseline, and `--case` takes one glob, so each gets its own command.
    """
    commands: list[str] = []
    table = [case for case in cases if case.kind != "authored"]
    if table:
        command = f"claude plugin eval {shown} --ablation none --runs 1 --max-cost-usd 2 --no-publish --tag {TABLE_TAG}"
        if any(case.web for case in table):
            command += " --allow-tools WebSearch WebFetch"
        commands.append(command)
    commands += [
        f'claude plugin eval {shown} --judge-model sonnet --max-cost-usd 2 --no-publish --case "{case.case_id}"'
        for case in cases
        if case.kind == "authored"
    ]
    return commands


def shown_path(root: Path, output: Path) -> str:
    """The output as a maintainer types it: relative to the current folder when it is inside it."""
    path = output if output.is_absolute() else root.resolve() / output
    try:
        return path.resolve().relative_to(Path.cwd().resolve()).as_posix()
    except ValueError:
        return path.resolve().as_posix()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    selection = parser.add_mutually_exclusive_group()
    selection.add_argument("--only", action="append", default=[], help="Build only this case ID; repeat as needed.")
    selection.add_argument(
        "--affected-since",
        metavar="REF",
        help="Build only the cases affected by changes between this git ref and the working tree "
        "(REF... uses the merge base of REF and HEAD), and print how to replay them.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    shown = shown_path(args.root, args.output)
    only: Sequence[str] = args.only
    try:
        if args.affected_since is not None:
            affected = affected_since(args.root, args.affected_since)
            print(describe(affected))
            if not affected.reasons:
                clear(args.root, args.output)
                print(f"nothing to replay: no replayable case is affected since {args.affected_since} ({shown} cleared)")
                return 0
            only = affected.case_ids
        cases = build(args.root, args.output, only)
    except (LiveEvalError, EvalExportError, GitError) as exc:
        print(f"live eval build failed: {exc}", file=sys.stderr)
        return 1
    print(summary(cases, shown))
    if only:
        print("replay with:")
        print("\n".join(f"  {command}" for command in replay_commands(cases, shown)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
