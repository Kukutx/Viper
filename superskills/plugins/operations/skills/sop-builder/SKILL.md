---
name: sop-builder
description: Turn a repeated process into a short executable SOP with trigger, inputs, decision points, checks and definition of done. Use when the work recurs, not for one-time tasks or roadmaps.
license: MIT
---

# SOP Builder

## Use

Use when the same process runs again and again and someone else, or the user next month, has to run it the same way. Work that happens once (a one-off migration, a single launch) gets a one-off checklist or plan, and the reply says so; planning a change to how people work belongs to `operations/change-management`, and a multi-workstream roadmap to `planning/project-planner`. Domain steps inside the SOP (a release, a support reply, a close) follow that domain's owner.

## Rules

- **Trigger and done state first**: what starts a run, and what is true when it is finished. Everything else serves the path between them.
- **Only repeatable actions, in execution order**, each starting with a verb and ending in a concrete output. Commentary, background and optional optimizations come out; optional steps that stay are visibly marked optional.
- **Exceptions are written down**: "usually X, sometimes Y" is where an SOP earns its keep. Each decision point names who decides and on what condition, as a step, not buried in prose.
- **A step that can fail** states the expected result and what to do when it does not appear. A check sits next to the step it validates.
- **A procedure that changes a live system** ends with how to undo it and who to contact.
- **One level deep**: a minor choice is a line in the step, not a nested procedure.
- Roles, timing and escalation are added only when the process needs them. Refining an SOP usually makes it shorter.

## Output

- **Trigger / goal**
- **Required inputs** and tools
- **Steps**, with checks beside them
- **Decision and exception rules** where needed
- **Definition of done**, checkable by someone who did not write the SOP
