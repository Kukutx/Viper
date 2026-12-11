---
name: prd-builder
description: Turn a product or feature idea into a buildable PRD with MVP scope, non-goals, flows and testable acceptance criteria. Use when specifying a feature, not technical design or a Spec Kit spec.
license: MIT
---

# PRD Builder

## Use

Use when a product or feature idea has to become a document that says what will be built, for whom, and how to tell it is done. Architecture, data model and interfaces belong to `development/technical-design`; ranking several initiatives belongs to `product/roadmap-prioritization`; whether the idea is worth doing at all belongs to `planning/idea-evaluation`. When the user already has a spec, fill its gaps instead of rewriting it.

## Rules

- **Problem before features**: who has the problem, what they do today, and the smallest change in their behaviour that would solve it. MVP is that change; later ideas are listed as later.
- **Must-have test**: a requirement is must-have only if the feature no longer solves the core problem without it. When everything is must-have, nothing is.
- **Goals are outcomes** ("halve the time to first value"), not outputs ("build an onboarding wizard").
- **Out of scope** lists what a reader might expect, each with the reason it is left out.
- **A user story** names a specific user, a capability and the benefit, without prescribing the solution. A refactor is a task, not a story.
- **Acceptance criteria** cover the normal path, errors, edge cases and what must not happen, each observable or testable on its own. "Easy", "fast" or "intuitive" becomes a measurable condition or comes out.
- **Evidence comes from the user.** Research findings, baselines and traction are quoted only from what the user supplied; a target without a baseline is labelled a proposed goal. A success metric has a target, a way to measure it and a date on which it is judged, with leading signals (adoption, completion) kept apart from lagging ones (retention, revenue).
- **Implementation detail stays out** unless it constrains product behaviour: a platform limit, a regulatory requirement, an existing system the feature must fit.
- **Scope is traded, not added**: more scope means less scope elsewhere or a later date. An open question names who can answer it and whether it blocks; one the context already answers is not listed.
- **Size follows the feature**: a small feature gets a page, not a product strategy.

## Output

- **Problem / target user**
- **MVP outcome**
- **In scope** and **out of scope**
- **Key user flows / stories**
- **Acceptance criteria**
- **Risks, dependencies and open decisions**
- **Success signal** when a meaningful metric is available

A PRD meant for other readers is ready when someone without this conversation's context can answer, from the document alone, what is being built, for whom, and how to tell it is done.
