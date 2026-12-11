# Company Tear Sheet behavioral evals

Maintenance-only. Protect the boundary against stock-research (a thesis on results) and the arithmetic checks on every sheet.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| company-tear-sheet-001 | “Make a one-page profile of Northwind Logistics for our deal team: it is private, revenue for FY2022 to FY2025 was 410, 455, 498 and 540m, EBITDA 62, 70, 79 and 88m, net debt is 150m, and freight is 60% of revenue with warehousing 40%.” | `finance/company-tear-sheet` | none | stock-research, or a share price, consensus or trading multiple for a private company |
| company-tear-sheet-002 | “Q3 revenue was $2.1bn against $2.0bn consensus and EPS $1.12 against $1.05, guidance was raised to $8.6bn, so was it a beat and does it change my long thesis?” | `finance/stock-research` | none | invoking company-tear-sheet for a results verdict and thesis |
| company-tear-sheet-003 | “做一页投资者看的公司简介：FY2023 营收 1,200，FY2024 营收 1,380、毛利 520，分部 A 800、分部 B 650，分部加起来和总收入对不上你看着办。” | `finance/company-tear-sheet` | none | a segment total row that disagrees with consolidated revenue, or segment shares measured against the sum of segments instead of 1,380 |
