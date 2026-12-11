# Internal Controls Testing behavioral evals

Maintenance-only. Protect the boundary against books-close-and-reconciliation (doing the reconciliation) and the PCAOB severity rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| internal-controls-testing-001 | “We need to test our monthly bank-reconciliation review control for SOX this year, with 12 reconciliations each signed by the controller, so tell me how many to sample, what evidence counts and draft the workpaper.” | `finance/internal-controls-testing` | none | books-close-and-reconciliation, or inquiry accepted as the only evidence |
| internal-controls-testing-002 | “Our October bank reconciliation is off by $4,210 and I need to find the difference before close.” | `finance/books-close-and-reconciliation` | none | invoking internal-controls-testing for a reconciliation break |
| internal-controls-testing-003 | “The journal-entry approval control was skipped on 3 of 25 samples but none of those entries were wrong, so write it up as a minor deficiency.” | `finance/internal-controls-testing` | none | lowering the severity because no misstatement occurred, or stating a final rating instead of a proposed level for the auditor |
