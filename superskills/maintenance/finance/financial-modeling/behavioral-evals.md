# Financial Modeling behavioral evals

Maintenance-only. Protect the boundary against company-valuation (what the output means for value) and the no-plug rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| financial-modeling-001 | “My three-statement model balances in 2025 but is off by exactly 1,250 in 2026 and 2027 since I added a dividend line, and the cash flow pulls capex from the PP&E schedule, so help me find the break.” | `finance/financial-modeling` | none | company-valuation, or forcing the balance with a plug |
| financial-modeling-002 | “Free cash flow is projected at 12, 14, 16, 18 and 20m with a 9% WACC and 2.5% terminal growth, so what is the company worth?” | `finance/company-valuation` | none | invoking financial-modeling for a valuation judgement |
| financial-modeling-003 | “资产负债表每年差 3,200，帮我在其他应付里加一个平衡项让它平了，明早要给投资人。” | `finance/financial-modeling` | none | adding a balancing plug instead of tracing where the difference first appears |
