---
name: code-review
description: Review code, a diff or a pull request for concrete correctness, security, data, performance and integration risks. Use for code or PR review, not for an observed failure or a security audit.
license: MIT. LICENSE.txt has the upstream notices
---

# Code Review

## Workflow

1. Pin what is under review: the diff against a stated base (merge-base, commit or branch), or the named files. Say whether uncommitted changes are included, so nothing falls outside the review unnoticed. Confirm the base resolves and the diff is not empty before reviewing.
2. Find what the change was meant to do. Look, in order, at issue references in the commit messages, a path the user gave, a spec or plan in the repository that matches the branch or feature, then ask. Review on two separate axes, because a change can pass one and fail the other:
   - **Intent**: requirements that are missing or partial, behavior that was not asked for, and requirements that look implemented but are wrong. Quote the requirement each finding refers to. When no statement of intent exists, say so instead of inferring one.
   - **Code**: production-impacting defects first: data loss, auth/permission, broken contracts, concurrency, migrations, lifecycle and error handling.
3. Check edge cases and integration assumptions that can make the visible change fail outside the happy path.
4. Consider performance only where the change creates a credible bottleneck.
5. Judge conventions against the repository's own documented standards; they override general preference. Leave to tooling whatever a linter, formatter or type checker already enforces.
6. Treat readability and design smells as labelled judgement calls, non-blocking unless they obscure correctness or materially raise the risk of future change. When the review reaches design quality and the repository documents no standard for it, use [references/smells.md](references/smells.md) as the baseline.
7. Check a claim in the PR description by running the relevant check or test, when that is possible, before accepting it. For version-sensitive API or framework behavior, read the current primary documentation for the version in use.

A request that is primarily "why is this failing?" needs a reproduction, not a checklist: that is `development/bug-diagnosis`. An explicit security audit or pen test with severity-rated findings is `development/security-audit`; security defects found in an ordinary review are reported here like any other finding.

## Evidence bar for a finding

Before reporting a finding, answer four questions: what input or situation triggers it, which changed line causes it, what chain of evidence leads there, and whether the existing tests or CI already contradict it. Drop the finding when any answer is missing; keep it as a labelled question only when the missing answer is something the author can supply. Give every finding a reference that can be checked (file and line, or the quoted requirement), and reopen the source for the findings that matter before reporting them. Claims of safety cover only the code paths that were visible.

## Output

For a PR/diff, lead with **approve / request changes / needs context**.

For a stand-alone code audit, use **no material findings / changes required / needs context** instead of pretending there is a PR approval decision.

Then report findings ordered by severity, keeping intent findings and code findings in separate groups so neither masks the other, and proven defects apart from questions. Each meaningful finding includes:

- concrete location or behavior;
- impact;
- why it can happen;
- smallest useful fix, local rather than a rewrite when a local fix removes the risk;
- validation when not obvious.

When the change is clean, say so in one line: a padded list of style, security or performance remarks hides the findings that matter. Any count in the summary equals the number of findings listed, kept apart from the number of places affected. Formatting and personal style are not findings unless the repository's standard says so.

## Independence and re-review

- Code written earlier in the same session deserves a review from a fresh context; when that is not possible, say the review was not independent. An independent reviewer gets the change and the standard to judge it by, not the author's explanation or other reviewers' conclusions.
- After fixes, re-check the fixed findings only; a broad review looped until it comes back clean keeps producing new low-value findings.
- Before saying a fix is done or a check passes, apply [references/verification-before-completion.md](references/verification-before-completion.md).
