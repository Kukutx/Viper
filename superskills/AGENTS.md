# Superskills repository instructions

Superskills is the `superskills/` folder of the Viper monorepo; run every command below from this folder. Its CI is `.github/workflows/superskills*.yml` at the repository root, and its releases are tagged `superskills/v<version>`.

When modifying it:

1. Read `docs/authoring-guide.md` before changing Skill structure, ownership or a `description`.
2. Skill layout (`plugins/<category>/skills/<skill>/SKILL.md`, `maintenance/<category>/<skill>/`) is enforced by `python3 tools/validate_repo.py`: folder shape, maintenance correspondence, no runtime links to maintenance.
3. Router `## Catalog` is the only authored Skill catalog and the only one that routes; every non-Router Skill appears there exactly once — enforced by `python3 tools/validate_repo.py`. `docs/skills.md` is an index for people generated from `plugin.json` and `SKILL.md` frontmatter by `python3 tools/sync_adapters.py`, not a second catalog: never hand-edit its generated block (staleness is rejected).
4. `plugins/<category>/plugin.json` is the only authored copy of a plugin's name, version and description; regenerate with `python3 tools/sync_adapters.py`. The marketplaces sit at the Viper root (`.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`) and are shared with other projects: the tool writes only the `superskills-*` entries; never hand-edit those, and leave the other entries alone. Staleness is rejected by `python3 tools/validate_repo.py`.
5. Prefer improving, renaming, splitting or merging an existing owner before creating a new Skill.
6. Default to one `SKILL.md`. Add one-level `references/` only for real task-dependent runtime depth.
7. A `description` is the only thing most hosts see before triggering: capability first, then when to use it, then the nearest task it must not take; 200 characters at most, plain text without `: `, ` #`, `<` or `>`. Frontmatter holds `name`, `description` and `license` only: `license: MIT`, or `license: MIT. LICENSE.txt has the upstream notices` for a Skill adapted from another project, whose folder then ships `LICENSE.txt` with the upstream license texts (maintenance/ is never distributed, so the notices must travel in the Skill folder).
8. Skill bodies must stand on their own. There is no separate global instructions file: OpenAI retired custom GPTs on 2026-12-11, so the former `gpts/default/project-instructions.md` (global autonomy, escalation and scope policy for ChatGPT only) was removed with the GPT bundle tooling; its substance now lives in `docs/authoring-guide.md` ("Autonomy and escalation ownership") and the full text remains in Git history. Hosts with a native Skill registry never loaded it, so domain Skills add domain-specific decision inputs, blockers and validation rules without depending on any shared runtime file.
9. Move ownership when splitting content; do not maintain the same rule in multiple references.
10. No prompt-template, generic examples, changelog or compatibility files unless a current decision genuinely requires one — Skill directories hold only `SKILL.md`, `references/`, the generated `skill.yaml` and, for adapted Skills, `LICENSE.txt` (enforced by `python3 tools/validate_repo.py`). New Skills start from `templates/skill-template.md`.
11. If a routing, ownership, autonomy or blocker boundary changes, update the smallest relevant `behavioral-evals.md` case set under `maintenance/`. A rule that exists because a plain model gets the behavior wrong gets an authored case at `maintenance/<category>/<skill>/evals/<case>/` (`prompt.md` plus `graders/`).
12. When tuning for a newer model, remove duplicated generic process instructions before adding new ones. Domain Skills should encode durable decisions, not generic plan/ask/confirm loops.
13. Preserve existing project conventions and avoid unrelated rewrites.

14. Before completion run the one command CI also runs:

```bash
python3 tools/check.py
```

It runs, in order and stopping at the first failure: `sync_adapters.py --check`, the unit tests, `validate_repo.py`, `export_behavioral_evals.py --check`, the Agent Skills reference validator (`tools/check_spec.py`; skipped with a notice until `python3 -m pip install --require-hashes -r tools/requirements-spec.txt` has installed it, required in CI via `--require-spec`) and smoke builds of the claude.ai ZIPs and live eval suite into a temp directory. Fix errors; treat size advisories as review prompts, not automatic reasons to split files. When a `description`, route or reference boundary changes, replay only the affected cases: `python3 tools/build_live_evals.py --affected-since <ref>` (for a branch, `origin/main...`) builds exactly those and prints the `claude plugin eval` commands (rules in `docs/authoring-guide.md` Behavioral evals); never replay the whole suite as a routine check — each case is a real model session, and without a replay, report the behavior as unverified.

15. Clone/reverse skills: see `docs/clone-reverse-policy.md` — defensive subset only (detecting clones of the user's own work, authorized review of their own code); no Skill that clones or reverse-engineers third-party apps.
