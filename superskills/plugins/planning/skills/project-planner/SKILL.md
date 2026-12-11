---
name: project-planner
description: Turn a broad multi-workstream goal into a roadmap with deliverables, dependencies, risks and next actions. Use only when a roadmap is the requested output, not for file-level software plans.
license: MIT
---

# Project Planner

## Use

Use when the requested output is sequencing, prioritization or a roadmap across several deliverables or workstreams.

A single fix, a request to carry out the work, or a domain task with its own planning owner is not a roadmap: do the work, or use that owner. Unresolved software architecture belongs to `development/technical-design`; a settled software direction that needs files, tasks and tests belongs to `development/implementation-plan`. Whether the idea is worth doing at all belongs to `planning/idea-evaluation`. Ranking product features into a Now/Next/Later roadmap belongs to `product/roadmap-prioritization`.

## Planning rules

- Start from the outcome and the current starting point, and name the hard constraints: deadline, people, budget, tools and external dependencies.
- Split work by concrete deliverable or workstream, not by generic phases such as "research, implement, test".
- Order by dependency and risk, and put uncertain or high-risk work early enough to invalidate a bad assumption cheaply.
- Keep blocking decisions separate from executable tasks, and keep dependencies visible.
- Without a deadline from the user, use ordered phases, not dates; any duration is an assumption tied to the user's stated time.
- Plan people below full capacity, because meetings, support, context switching and time off take a real share and hours are not interchangeable. Without the user's own figures, about 75% to 80% for an individual contributor, and less for a manager or anyone on call, is a common working assumption; say it is one.
- Prefer a few concrete deliverables over a long checklist. File-by-file detail and domain implementation rules stay with the owners named above.

## Output

- **Goal / done state**
- **Workstreams / deliverables**
- **Sequence and dependencies**
- **Main risks and blocking decisions**
- **Next three actions**, small enough to start now

Add a timeline, owners or sprint structure only when the user's constraints support it.
