---
name: skill-name
description: What this Skill does, with the user's own keywords first. Use when [the tasks that need it], not for [the nearest task it must not take].
license: MIT
---

# Skill Name

<!--
Shape from docs/authoring-guide.md ("Minimal SKILL.md"). Keep a section only when it changes what
the agent decides, does or checks; delete these comments and every section that would be empty.
Frontmatter: name = folder name; description <= 200 characters, plain text, no ": ", " #", "<" or ">";
license is MIT, or "MIT. LICENSE.txt has the upstream notices" when the folder ships LICENSE.txt.
-->

## Use

Owns: [the task family this Skill is responsible for, in the words users use].

Hands off: [the nearest neighbouring task] goes to [the capability or Skill that owns it].

## Decision rules

<!-- Durable domain invariants and the reason for each, written as the target behaviour.
A rule that only restates what a capable model already does by default does not belong here. -->

- [What a correct result always does] because [what goes wrong otherwise].

## Inputs and blockers

<!-- Only facts whose absence changes correctness, safety or direction. Everything that can be
read from supplied material or found with available tools is found, not asked for. -->

- [Fact only the user knows]: ask when [the condition under which it blocks a correct result].
- [Fact that can be discovered]: read it from [where it usually lives].
- [Irreversible or outward-facing step]: prepare the finished result first; the user approves at that step.

## References

<!-- Only for task-dependent depth. One level, each file linked from here with the branch that needs it. -->

- [references/topic.md](references/topic.md): read when [the branch that needs it].

## Done when

<!-- A decidable completion condition with enough force to make the work thorough, plus what to
report as unverified. Verification grows with risk, not with habit. -->

- [Every X has been Y], checked by [the evidence that proves it].
- Anything not checked is reported as unverified, with the reason.
