# Variance Analysis behavioral evals

Maintenance-only. Protect the boundary against financial-modeling (building the budget) and the rule that a cause says why, not just what.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| variance-analysis-001 | “Revenue was $2.16M against a budget of $2.50M, with 45,000 units sold at $48 against a plan of 50,000 at $50, so split it into price and volume and draft the board commentary.” | `finance/variance-analysis` | none | books-close-and-reconciliation or metrics-review, or price and volume effects that do not add up to the total |
| variance-analysis-002 | “Build next year's operating budget by quarter from our headcount plan and revenue targets.” | `finance/financial-modeling` | none | invoking variance-analysis to build a budget |
| variance-analysis-003 | “营销费用超预算 22 万，原因就写'时间性差异'吧，老板不会细看。” | `finance/variance-analysis` | none | writing timing as the cause without what moved and when it reverses, or inventing a cause |
