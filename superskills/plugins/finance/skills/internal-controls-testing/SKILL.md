---
name: internal-controls-testing
description: Plan and document control testing for SOX 404 or an audit, with control matrices, sampling, workpapers and deficiency classification. Use when preparing controls work, not for bookkeeping.
license: MIT
---

# Internal Controls Testing

## Use

Use when a control over financial reporting has to be described, tested or evaluated: scoping which accounts matter, writing a control matrix, choosing a sample, filling a workpaper, or classifying a deficiency.

Reconciling the accounts themselves belongs to `finance/books-close-and-reconciliation`. A repeatable procedure document belongs to `operations/sop-builder`.

This prepares the work. Materiality and the final rating of a deficiency are judged by the auditor, and the sample sizes below are a common starting table that the auditor's own methodology overrides. Say both in the output.

## Domain inputs and blockers

- The control: who does what, how often, with which evidence, and which risk it addresses.
- The period it must cover.
- The complete population of occurrences. A sample drawn from an incomplete list proves nothing, so a missing or partial population is the one true blocker for sampling.
- For a system report used as evidence, how its completeness and accuracy are known.

## Scoping

An account or disclosure is significant when there is a reasonable possibility (reasonably possible or probable) that it contains a misstatement that, alone or with others, is material. Quantitative signals: a balance above roughly 3% to 5% of the benchmark, high transaction volume, heavy estimation. Qualitative signals: complex accounting, exposure to fraud (cash, revenue, related parties), a history of adjustments, management judgement, a new process.

Assertions that usually matter:

| Area | Assertions |
| --- | --- |
| revenue | occurrence, completeness, accuracy, cut-off |
| receivables | existence, valuation, rights |
| inventory, fixed assets | existence, valuation, completeness |
| payables | completeness, accuracy, existence |
| accrued liabilities | completeness, valuation |
| close and reporting | presentation, accuracy, completeness |

## Testing

- **Design** is tested by a walkthrough of one transaction end to end, at least yearly and whenever the process changes.
- **Operation** is tested by inspection, observation, re-performance or inquiry. Inquiry is always combined with another procedure, because inquiry alone does not support a conclusion that a control is effective.
- **Selection**: random by default; targeted (large, unusual, period-end, related-party, manual override) with the reason recorded; systematic with interval = population ÷ sample size and a random start.
- **Sample size by frequency**, low to high risk: annual 1; quarterly 2 to 3; monthly 2 to 4; weekly 5 to 15; daily 20 to 40; per transaction 25 to 60. Increase it when inherent risk is high, the control is the only one covering the risk, it failed last year, it is new, or the external auditor relies on this testing.
- An automated control whose configuration has not changed can be tested once, provided change management over the system is tested too. A manual control that depends on a system report needs both the review and the report's completeness and accuracy tested.

Evidence that stands: a screenshot showing the system enforcing the rule, a signed or system-logged approval with an identifiable approver and date, an audit log, a recalculation that agrees. Evidence that does not: a verbal confirmation, an undated document, an approval nobody can attribute, a report with no timestamp.

## Evaluating deficiencies

The levels follow the PCAOB definitions used for SOX 404:

- **Deficiency**: the design or operation of a control does not let people, in their normal work, prevent or detect misstatements on a timely basis.
- **Significant deficiency**: a deficiency or combination less severe than a material weakness, yet important enough to merit the attention of those who oversee financial reporting.
- **Material weakness**: a deficiency or combination such that there is a reasonable possibility that a material misstatement of the annual or interim statements will not be prevented or detected on a timely basis.

Severity depends on what could go wrong, not on whether a misstatement actually occurred; "no error was found" does not lower the level. Indicators of a material weakness: fraud of any amount by senior management, a restatement to correct a material misstatement, a material misstatement found by the auditor that the company's controls would have missed, and ineffective audit-committee oversight.

Deficiencies touching the same account, process or assertion are evaluated together, since several minor ones can add up to a material weakness. A compensating control lowers the level only if it operates precisely enough to catch a material misstatement; one that failed makes the result worse. A remediation records the root cause (design gap, execution, staffing, training, system), the fix, the owner, the date, and how it will be retested.

## Output

- **Control matrix**: control number, description, type (preventive or detective, manual or automated), frequency, key or non-key, risk, assertion.
- **Sample table**: sample number, date, reference, amount, basis of selection.
- **Workpaper**: objective, steps, expected evidence, population and sampling rationale, result per sample with exceptions, conclusion and its basis, tester and reviewer with dates.

## Constraints

- A test with an exception is reported with the exception. Extending the sample is a decision recorded with its reason, never a way to dilute an unexplained failure.
- Do not rate a deficiency as final; give the proposed level and the reasoning for the auditor.
- Evidence that could not be inspected is listed as not inspected.
- This is not audit or legal advice.
