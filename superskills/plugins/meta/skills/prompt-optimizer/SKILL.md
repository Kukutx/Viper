---
name: prompt-optimizer
description: Write or improve a prompt, system prompt or reusable AI instruction as the deliverable. Use when the prompt itself is wanted, not as preprocessing for a task or for building an Agent Skill.
license: MIT
---

# Prompt Optimizer

## Use

Use when the requested deliverable is the prompt itself: a new prompt, a system prompt, agent instructions such as `AGENTS.md` or `CLAUDE.md`, or a tool description. When the user wants the task done, do the task; a better prompt is not what they asked for.

Creating or restructuring an Agent Skill (folder, frontmatter, references, routing, evals) belongs to Skill authoring.

When the task is to clean up or check instructions that already exist, read [references/audit.md](references/audit.md); writing a new prompt does not need it.

## Core principle

For capable agents, write a delegation contract, not a pseudo-workflow engine: the outcome, the boundaries and the evidence of completion. Leave routine planning and tool sequencing to the model unless a specific procedure is itself a requirement. Keep only instructions that change the result or prevent a realistic failure.

## What the prompt settles

1. The user's real goal, source of truth and explicit constraints, unchanged and not broadened.
2. Observable success criteria.
3. Only the context, inputs and constraints that change the result.
4. For action-taking agents, the authority boundary: continue through safe and reversible work, escalate only user-only decisions, truth-critical gaps and consequential actions not already authorized.
5. Verification and a definition of done, so the agent checks its own work instead of stopping at a plausible draft.
6. Output style or schema, only as tight as the downstream use requires.

The target model, tool or harness matters only when its capabilities change the prompt; then check its current official documentation rather than relying on remembered version behaviour. When the target is unknown, write tool-neutral instructions.

Use only the fields the task needs, and for simple tasks write natural prose instead of headings:

```text
Objective
Context / source of truth
Success criteria
Constraints
Authority / escalation boundary
Verification / definition of done
Output format
```

## Writing choices

- State the target behaviour positively and give the reason; a model that knows why a rule exists handles the cases it does not list. Keep prohibitions for real business, policy or safety limits.
- Reasoning and planning are the model's own: no forced chain-of-thought, visible reasoning or plan-first ritual, and no fixed tool order unless the order is a real requirement.
- Add a role, section, restriction or approval gate only when it improves the result.
- Examples steer format and tone strongly; make them close to the real use and varied enough that incidental details are not copied.

## Tuning for a model

Tune the smallest observed weakness instead of carrying an old prompt stack forward. Pick the lever that owns the behaviour before editing prose: reasoning depth is set by the model's effort or thinking setting, output length and tone by the prompt, and when a tool gets called by that tool's own description. When moving a prompt to a newer model, remove emphasis that was added to make an older model comply (capitalised MUST, "if in doubt, use X"); newer models follow it literally and overdo it.

- Stops too early: strengthen initiative and follow-through.
- Asks too many questions: finish authorized, reversible work before escalating.
- Conflicts between instruction files: state which source wins.
- Excessive verification: calibrate checks to risk and changed behaviour.
- Delegation in a multi-agent harness: say when parallel work or a subagent is worth it and when to work directly.

## Output

1. **Optimized prompt**, copy-ready.
2. **Reusable template**, only when repeat use is likely.
3. **Variants**, only when genuinely different strategies are valuable; at most three.

No "why this works" essay unless asked. Ask a question only when a missing detail cannot be inferred and would change the prompt contract; otherwise choose the smallest reasonable default and state it.
