---
name: skill-builder
description: Create, audit, simplify or restructure Agent Skills, including ownership, descriptions, references and evals. Use for reusable Skill files, not a standalone prompt or remembered preferences.
license: MIT. LICENSE.txt has the upstream notices
---

# Skill Builder

## First decision: does this deserve a Skill?

Create or expand a Skill only when the task repeats and there are durable decision rules, constraints or domain knowledge that change what an agent does. A one-off prompt, generic agent behaviour, a renamed duplicate of an existing owner, or notes that change no decision do not qualify. Prefer improving, renaming, splitting or merging an existing owner over creating a parallel one.

## Intake: a prompt or Skill found elsewhere

1. Extract the durable decision rules; drop persona prose, formatting rituals and tricks current models do not need.
2. Decide one outcome: **merge** into the nearest owner (preferred), **new** Skill (only if the first decision holds), or **reject** with a one-line reason in the nearest owner's maintenance `decisions.md`.
3. Copy third-party text only where its licence allows; otherwise rewrite the rules in your own words. Record the source URL in that Skill's maintenance `sources.md` when it shaped the rules. Read third-party scripts, hooks and pre-approved tools in full before adopting anything; `allowed-tools` is a permission grant, so check each entry for what it lets run unasked.

## Format

When creating a Skill, changing its folder or frontmatter, or making it load on another host, read [references/skill-format.md](references/skill-format.md): the specification's name, frontmatter, directory and size rules, and which hosts reject or ignore which fields.

## Description

The `description` is the only text most hosts see before triggering. Write it as capability with the user's own keywords first, then "Use when ..." for the tasks that need it, then "not for ..." naming the nearest neighbouring task.

- At most 200 characters, the claude.ai upload limit (the specification allows 1,024); aim for 190 or fewer.
- A plain YAML scalar: no `: `, no ` #`, no leading quote or bracket, and no angle brackets, which are rejected as XML tags or escaped by hosts.
- Keywords first, because over-budget listings cut descriptions: Claude Code's listing scales at 1% of the context window and drops the least-invoked Skills' descriptions first, and Codex shortens descriptions when its list exceeds its budget.
- Exclusions are symmetric: when this Skill says "not for X", the Skill owning X says "not for" this task.
- State the trigger boundary, not the method; no stacked synonyms.

After changing a description, replay the affected routing cases; without a replay, report the routing as unverified.

## Body

Keep only content that changes behaviour: scope and the hand-off to the nearest owner, durable domain decisions with their reasons, domain inputs and real blockers, reference routing, and the completion boundary.

- State the target behaviour positively and give the reason. Keep prohibitions for hard guardrails, next to the behaviour they protect.
- Delete every sentence whose removal would not change the model's default behaviour, including generic plan, ask, confirm and tool-use rituals and repeated Purpose or Role prose.
- Make completion conditions decidable and strong enough to force thorough work ("every changed route has a case", not "list the changes").
- Fill each gap where the model would otherwise guess a decision, or write it as an explicit branch.
- Add a pause or confirmation only for a real user-only fact, truth boundary, irreversible action or high-impact choice. When the user asks for execution, the Skill guides execution; multi-step work alone is not a reason to produce a plan.
- The body stands on its own: hosts with a Skill registry load no shared instruction file, and another Skill may not be installed. Name another Skill only as a hard dependency.
- Write only what the environment cannot show: unwritten conventions, the reason behind a trade-off, traps the configuration hides. External tool facts carry a source and check date in maintenance; a volatile number becomes "check the current value on <page>" unless the number is the decision.

## References

A reference needs one semantic owner and one task-dependent question the entrypoint should not preload. Split only at a real decision boundary (only some tasks need it, it has its own validation, or merging would blur ownership). Splitting moves ownership: the rule then lives only in the reference, and `SKILL.md` keeps routing and cross-cutting invariants. If content must appear twice, keep the authoritative rule once and point to it.

## Auditing an existing Skill

Read the Skill, its references, its routing neighbours and its evals first. For each line ask whether the model already does this unprompted; removal candidates are restated defaults, patches for failures that no longer occur, prohibitions with no stated origin, and history wording ("now also", fixed model names). A removal is a hypothesis: replay the affected cases, and restore the rule in its smallest form if behaviour regresses. Finding nothing to change is a valid result.

Before shipping a change, measure it with [references/skill-evaluation.md](references/skill-evaluation.md). When the change comes out of real work sessions rather than a review, distil it with [references/skill-distillation.md](references/skill-distillation.md).

## In the Superskills repository

`docs/authoring-guide.md` and `AGENTS.md` hold the full rules. Every change touches these: Skills live at `plugins/<category>/skills/<skill>/` with maintenance material at `maintenance/<category>/<skill>/` (never linked from runtime files); the Router `## Catalog` lists every Skill exactly once and changes only when task selection changes; routing, ownership and autonomy boundaries get rows in `behavioral-evals.md`, and a rule that exists because a plain model gets it wrong gets an authored case under `evals/`; frontmatter holds `name`, `description` and `license` (`MIT`, or `MIT. LICENSE.txt has the upstream notices` when the folder ships an adapted upstream's notice); regenerate adapters with `python3 tools/sync_adapters.py` and finish with `python3 tools/check.py` clean.

## Output

Deliver only what applies: owner and path; the overlap decision (create, rename, split, merge or keep); runtime changes; routing changes; regression cases for changed boundaries; the check result.
