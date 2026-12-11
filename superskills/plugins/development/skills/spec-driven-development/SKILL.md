---
name: spec-driven-development
description: Write a project constitution and a clarified feature spec in the Spec Kit style, with a specify then clarify gate. Use when direction is open, not for task breakdown or a PRD with MVP scope.
license: MIT. LICENSE.txt has the upstream notices
---

# Spec-Driven Development

This Skill owns the constitution principles and the specify-then-clarify gate only. Planning, task decomposition and implementation have other owners.

## Use

Use when a feature or application is still direction-open and the direction should be written down before anything is planned: the project's constitution, a specification from a feature idea, and the clarify gate that removes ambiguity before planning starts.

Neighbours: task breakdown of a set direction is `development/implementation-plan`; open architecture questions are `development/technical-design`; a product PRD with MVP scope, user flows and launch acceptance is `product/prd-builder`; an observed failure is `development/bug-diagnosis`.

## The chain

```
constitution -> specify -> clarify -> (implementation-plan, then build)
```

Each step's output is the next step's input. A spec written without a constitution has nothing to be checked against, and a plan written from an unclarified spec bakes the ambiguity into tasks.

## Constitution

A constitution is a short, ratified file of project-level principles that every later step is checked against. It lives in the project, not in a chat transcript, so every step can re-read it and amendments are deliberate.

- Three to seven core principles, each a named rule with a one-paragraph description, taken from the project's real constraints (existing AGENTS.md or CONTRIBUTING rules, CI gates, compliance, team practice). Typical subjects are test-first, explicit interfaces, simplicity and security requirements; use them only when they are true for this project.
- Extra sections only for constraints that bind later decisions: security, performance standards, development workflow. A principle that no step ever checks is decoration; delete it.
- Governance: the constitution supersedes other practices; an amendment records its approval, rationale and the migration of affected work. Version the file (semantic version, ratified date, last amended date).

When the user asks only for a spec and the project has no constitution, draft a minimal one from what the repository and request reveal, mark it unratified, and check the spec against it.

## Specify

Turn a feature idea into a written specification before any plan exists. The spec answers, in order:

1. **What and why.** A short name (two to four words), the problem it solves, and the outcome that proves it worked.
2. **Who and what for.** The users, their goal, and what is explicitly out of scope.
3. **Requirements.** Functional requirements as testable statements, each with a success criterion that can be checked without the author's help.
4. **Constraints.** What the constitution imposes, plus technical, data and interface constraints that bind the design.
5. **Open questions.** Anything unknown, listed explicitly rather than silently assumed.

The spec leaves this step when every requirement has a checkable success criterion (rewrite or drop the rest), scope is explicit on both sides, every fact that exists only in someone's head is in Open questions, and any conflict with the constitution is resolved here rather than deferred to implementation.

## Clarify gate

Clarify runs after specify and before any planning, including when the spec "looks clear". It is a gate, not a discussion: the spec does not advance until the gate passes or its unresolved items are deferred with a rationale.

1. **Scan for ambiguity and coverage** across functional scope, data, interfaces, edge cases, non-functional requirements and success criteria. Mark each category Clear, Partial or Missing.
2. **Ask at most five questions**, one at a time, highest-impact first. A question earns its place only if the answer would change the spec; a technology choice is asked about only when its absence blocks functional clarity.
3. **Integrate each accepted answer into the spec immediately**, updating the affected requirements and the coverage map.
4. **Stop** when no meaningful ambiguity remains (say so), when the user says stop, done or proceed, or when the five questions are used. High-impact items still open are listed as Deferred with the reason, and the plan carries them as risks.
5. **Re-validate** the specify exit conditions above.

An unanswered high-impact question stays a deferred risk; the agent does not answer it on the user's behalf, because an invented answer looks exactly like a decided one in the spec.

## Constitution conflicts

When a later step conflicts with the constitution, the constitution wins and the step is reworked, or the constitution is amended on the record. Silent drift is the failure mode this chain exists to prevent. The constitution stays with the project and is re-checked at review time.

## Output

1. **Constitution**: principles, governance, version and dates (or the existing one, with any amendment).
2. **Specification**: short name, problem and outcome, users, requirements with success criteria, constraints, open questions.
3. **Clarify record**: questions asked with answers integrated, items deferred with rationale, coverage summary.
4. **Handoff note**: what goes to `development/implementation-plan`, and any open architecture question for `development/technical-design`. No tasks or implementation steps; those start from this handoff.
