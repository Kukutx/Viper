# Full audit mode

Read when the user explicitly asked for a full audit, pen test or report artifact.
The evidence bar, severity scale, safety boundaries and finding contents in the
entrypoint apply unchanged; this file owns the phases, artifacts and run states.

## Phases

1. **Reconnaissance**: map the source, trust boundaries, local build paths and
   prior runs, and build a deterministic coverage ledger of surfaces x boundaries x
   attack classes. Read every prior run's ledger and findings first; a prior
   `confirmed` record carries over only when its source and conditions are
   unchanged and its evidence still meets the bar, and it still goes through fresh
   verification. A carried record is reported as carried, not as a new finding.
2. **Coverage-led hunting**: assign isolated hunters from the ledger, one per
   coverage unit, and collect structured candidate results. Re-plan coverage after
   every wave; a critic pass after each wave accepts discoveries and marks gaps
   `deferred`.
3. **Candidate validation**: consolidate duplicate candidates by fingerprint and
   give every candidate to a fresh verifier that did not hunt it.
4. **Structured output**: write the final `confirmed`, `needs_validation` and
   `rejected` records to `findings.json` and run the record checks below.
5. **Independent record verification**: fresh agents re-verify the final source
   claims; reconcile corrections or state changes into `findings.json`.
6. **Report**: derive the three report files (REPORT.md, FINDINGS-DETAIL.md and
   NEEDS-VALIDATION.md) from the final records only after phase 5, with no
   live-probe instructions.

When the host cannot run separate agents, run each role as a separate pass over
only the inputs that role would receive (a verifier sees the candidate and the
source, not the hunter's reasoning) and say in the report that roles were not
isolated.

## Profiles and budget

Profiles change breadth and redundancy, never the evidence bar:

- `quick`: one hunter wave, one critic pass, one verifier per candidate;
- `standard`: the phases as written;
- `deep`: units split per subsystem, critic waves until a pass adds nothing,
  separate candidate and record verifiers.

When the user sets a budget in agent invocations, reserve the reconnaissance
calls, the critic calls and at least one verifier call before assigning any
hunter; if the budget cannot fund that minimum, launch nothing and report the run
incomplete with its exact reason.

## Artifacts

All artifacts go in one output directory. Only the coordinating agent moves
material there from the sandbox scratch directory, and only the minimum non-secret
result, after checking path, file type, link count and size; symlinks, archives,
FIFOs, sockets, devices and oversized files are never promoted.

`coverage.json`: one entry per ledger unit with `unit_id`, `surface`, `boundary`,
`attack_class` and `status` (`covered`, `deferred` or `out_of_scope`, each with a
one-line reason). Tracked content the checkout lacks is `deferred`, one unit per
path.

`findings.json`: run metadata (`profile`, `scope`, `source_ref`, `run_status`
`complete` or `incomplete`, and `incomplete_reason` when incomplete) and a
`records` list. Every record has `id`, `fingerprint`, `state`, `title`,
`source_path` (file and line), `principal`, `input`, `control`, `boundary`,
`affected`, and `carried_from` when carried from a prior run. By state:

- `confirmed`: `severity`, `result`, `reproduction`, `invariant`, `fix`,
  `regression_test`;
- `needs_validation`: `hypothesis`, `missing_fact`, `validation_plan`, and no
  `severity`;
- `rejected`: `rejection_reason`.

## Record checks

Before the report, check mechanically (a short script is fine) that both files
parse as JSON; every record has the fields its state requires; no
`needs_validation` or `rejected` record has a severity; ids and fingerprints are
unique; every ledger unit has a status; and the counts by state and severity
that the report will quote equal the counts in the records.

## Terminal states

A run ends in one of two states: every phase 6 artifact written and the record
checks passing, or `run_status: "incomplete"` with its exact reason and the gap
disclosed in the report. A run that stops mid-phase records itself as
incomplete. The report opens with the profile, scope, source ref, coverage
statement (covered, out of scope, deferred) and the count of confirmed findings by
severity, and never implies that one run exhausts the target.
