---
name: security-audit
description: Audit a codebase for security vulnerabilities, with verified findings, severity and smallest fixes. Use when an explicit security audit or pen test is requested, not for general code review.
license: MIT. LICENSE.txt has the upstream notices
---

# Security Audit

Find vulnerabilities that violate a real trust boundary, then give the owner the
source evidence, a safe reproduction, a priority and the smallest effective fix.
A candidate without a concrete affected principal, resource or security outcome
is not a confirmed finding. This Skill describes findings and leaves target
source unmodified, so the owner decides every change.

## Use

Use when the user explicitly asks to audit or pen-test a codebase, asks for a full,
comprehensive or end-to-end security review, or requests a report artifact.

Not this Skill:

- a general review of a diff for correctness, style or performance
  -> `development/code-review`;
- an observed failure with an unknown cause -> `development/bug-diagnosis`;
- legal privacy compliance (DPA, data-subject requests) -> `legal/privacy-compliance-check`.

## Modes

**Guidance mode** (default): a security question, a focused review of one code
path or finding, or triage of a known issue. Answer from the sections below that
apply, with the same evidence bar and severity rules, and write no audit
artifacts or output directory.

**Full audit mode**: only for an explicit audit request. Read
[references/full-audit.md](references/full-audit.md) and run its six phases,
artifacts and terminal states. A scoped run (named paths, one subsystem, or a diff
between two refs) covers only what is in scope and records everything else as
`out_of_scope`, never as `covered`.

When the request could mean either a quick question or a full audit, ask one
focused question before creating files, because a full audit writes artifacts and
costs many agent calls.

## Safety boundaries

- Source inspection is read-only. Deployed endpoints, external services, shared
  infrastructure, production identities, other users' data and live control
  planes stay untouched, even when the code under review is already live: the
  audit proves findings from source and local fixtures. Nothing is published,
  no release is altered, and no paid API quota is spent.
- Any target-controlled execution (builds, tests, fuzzers, fixture processing) runs
  only inside a sandbox with no external network, an empty allowlisted environment,
  a read-only target, writes confined to one scratch directory, and explicit CPU,
  memory, process, file-size, disk and wall-clock limits. If any control cannot be
  enforced, target code is not executed: report the missing control as a blocker
  and give a safe validation plan.
- Use dummy principals, fixtures and secrets. Guidance mode retains no
  target-controlled files.
- A decisive fact that lives outside source or the sandboxed fixture is reported as
  `needs_validation` with the exact missing fact and a safe owner-observed or local
  plan, never guessed.

## What the checkout leaves out

The files on disk can be less than the repository. Before reading code, in both
modes, compare the two: `git ls-files -t` (`S` marks a file a sparse checkout
omitted), `git submodule status`, `git rev-parse --is-shallow-repository`, and
files that are only a Git LFS pointer. Whatever is tracked but absent (omitted
files, unfetched submodules, LFS content, history a shallow clone cut off) is
reported as not covered, each by path, never as passed or as not existing. A file
read from the object database (`git show HEAD:<path>`) counts as examined.

## The evidence bar

For every candidate, name the lower-trust principal, the accepted input or action,
the intended control, the crossed boundary, the affected principal or resource, and
the concrete observed (or owner-observable) result. A missing best practice, a
guessed deployment behavior, a generic parser crash or self-impact is not a
security finding. Deployment controls, proxy behavior, provider settings, browser
headers, identity policy and topology are real controls: if they are required and
absent from the repository, assume neither presence nor absence.

Static analysis establishes the source path. Sandboxed local tests resolve behavior:
a minimal function harness, an existing unit test, a small parser fixture, a
dummy-tenant integration test, or a locally rendered configuration. Stop at the
minimum boundary result (a wrong return value, an unauthorized dummy record, a
sanitizer finding, a policy difference); the check does not extend into
persistence, post-fault or concealment material.

Attack classes to consider are in
[references/attack-classes.md](references/attack-classes.md): load it when
planning coverage in full audit mode; guidance mode needs only the classes the
question touches.

## Severity

Only `confirmed` records receive severity. Likelihood and impact must reflect the
demonstrated conditions; overall severity cannot exceed demonstrated impact.
`needs_validation` has no severity: it is a blocked hypothesis, not a
low-confidence vulnerability.

- **critical**: an unauthenticated actor gains code execution, full data-store
  access, or takeover of arbitrary accounts.
- **high**: an actor fully defeats an explicit security control with real
  consequences: authentication bypass, cross-tenant read or write, stored script
  execution affecting other users, authenticated code execution, or an
  unauthenticated remote stop of a shared service.
- **medium**: a real boundary violation with limited blast radius, uncommon
  preconditions, or consequences confined to a narrow resource set.
- **low**: disclosure of non-secret internals, or an effect requiring sustained
  effort for minimal gain.
- **informational**: a confirmed but minimal-impact observation, useful mainly as
  a prerequisite inside a larger finding.

The high/medium discriminator: does the demonstrated result fully defeat an
explicit control for an action with real consequences, or only weaken it? If the
concrete damage cannot be stated, the severity is lower than it feels.

## Output

For each confirmed finding: severity, the boundary and result in one paragraph,
the source path (file and line), the minimal safe reproduction, the invariant the
code must enforce, and the smallest source change that enforces it at the last
trusted decision point, plus a regression test. For `needs_validation`: the
hypothesis, the exact missing fact, and the safe validation plan. Checklist
deviations and defense-in-depth advice with no reachable boundary violation are
not findings; list them, if at all, as separate hardening notes.

Claims of safety cover only what was examined: name the paths and classes that
were not covered instead of implying the target is clean.
