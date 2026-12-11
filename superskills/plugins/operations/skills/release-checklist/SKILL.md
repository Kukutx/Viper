---
name: release-checklist
description: Build a go/no-go release gate (blocking checks, smoke path, rollback, monitoring) or an app's first go-live. Use when no project workflow owns the release, not for shipping a site change.
license: MIT. LICENSE.txt has the upstream notices
---

# Release Checklist

## Use

Use for the go/no-go decision on one release when no project or domain workflow already owns it. A project's own release process, or a domain Skill's (a Godot export, a Shopify theme, an Expo store build), comes first; this Skill fills only what it lacks. An app going live for the first time on the user's own accounts (hosting, database, domain and DNS, email, auth, payments) also needs the wiring in [references/go-live-checklist.md](references/go-live-checklist.md). Taking a site change through branches, preview, CI and live verification belongs to `operations/site-release`; a change to how people work, with its communication plan, belongs to `operations/change-management`.

## Gate rules

- **Scope the gate to this release**: what changed, and which of those changes could hurt users, data or money. Each check traces to one of those risks; a check that reduces no risk in this release is left out, however standard it is.
- **Blocking or not.** A blocking check failing means no-go; a non-blocking one is recorded and fixed later. A gate where everything blocks gets overridden; one where nothing blocks is not a gate.
- **Verify the artifact that ships**: the built package, image or binary, its production configuration and its data migration, not the source alone. A green CI run shows the tests passed on what CI built; it does not show that the released artifact works in production.
- **Data-changing releases**: a backup taken and restored once before launch, and a migration the previous version of the code can still run against (add first, remove in a later release), so the code can roll back without the data. A migration that cannot be reversed is named in the go/no-go conditions.
- **Rollback or mitigation is decided before launch**: the trigger as an observable signal, the steps, and who decides. Where reversal is impossible (a sent email, a store submission, a destructive migration), say so and reduce the blast radius instead with a staged rollout, a feature flag or a pilot group.
- **Post-release monitoring** names the first signals that would reveal failure (error rate, failed payments, completion of the key flow), where they are watched and for how long.

## Output

- Release scope and the risks it carries
- Blocking checks, each with its owner and the evidence that it passed
- Smoke path: the few user flows to run against the released artifact
- Data, privacy and payment checks, when the release touches them
- Rollback or mitigation with its trigger
- Post-release monitoring: signals, where, how long
- Go/no-go conditions in one place; a check that could not be verified is marked unverified, not passed
