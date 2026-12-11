---
name: implementation-plan
description: Turn a settled technical direction into file-level changes, ordered tasks, tests and rollout steps. Use when that plan is the deliverable, not for undecided architecture or a roadmap.
license: MIT. LICENSE.txt has the upstream notices
---

# Implementation Plan

## Use

Use when the user knows what should be built and the main technical direction is already decided, but needs a concrete execution sequence.

If ownership, data contracts or architecture are still materially unresolved, that is `development/technical-design`. A feature whose requirements are still open and needs a written spec first is `development/spec-driven-development`. A plan across non-code workstreams or a broad roadmap is `planning/project-planner`. When the user asks for the change itself rather than a plan, do the work and plan internally.

## Workflow

1. Inspect the actual repository/file structure when available.
2. Restate only the technical decisions the plan depends on; do not redesign them silently.
3. Identify the smallest coherent implementation sequence. Cut tasks as vertical slices: each task ends in something that can be run or demonstrated, not in one finished layer.
4. Put enabling refactors first, so the behavior change lands on a shape that already fits it.
5. Separate schema/data migrations from application changes.
6. For a wide change to a shared name, type or contract, order the work as expand, migrate, contract: add the new form, move every caller, and remove the old form only after the last caller has moved.
7. Order tasks so risky assumptions and contracts are validated early.
8. Put tests/validation next to the task that creates the behavior, not as an afterthought. Write each acceptance criterion as an observation that would prove it false, and confirm it really fails before the work starts.
9. Include rollout/rollback only when the change has deployment or data risk.

If a new architectural blocker appears while planning, surface it explicitly rather than hiding a design decision inside a task list.

## Output

Default:

1. **Implementation summary**
2. **Files/components to change**
3. **Ordered tasks**
4. **Data/API/interface changes** when relevant
5. **Tests / validation**
6. **Migration / rollback** when relevant
7. **Open blockers** only when unresolved

## Constraints

- Do not invent exact file paths when the repository has not been inspected; label suggested paths as suggestions.
- Do not repeat the PRD or technical design in full.
- Do not reopen settled architecture without evidence that it blocks implementation.
- Every task names the files or components it touches and the check that proves it done; “implement backend” or “add tests” is not a task.
- Domain-specific implementation should follow the relevant domain Skill rather than generic patterns.

## References

| Need | Load |
| --- | --- |
| the project or the user works test-first, or the plan is for a bugfix | [references/test-driven-development.md](references/test-driven-development.md) |
