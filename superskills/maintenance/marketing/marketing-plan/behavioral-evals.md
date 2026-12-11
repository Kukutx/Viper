# Marketing Plan behavioral evals

Maintenance-only. Protect the boundary against product-positioning (an unsettled position comes first) and the rule that a missing acquisition cost is not filled with a typical value.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| marketing-plan-001 | “我们是卖宠物用品的独立站，月营收 15 万，下季度想把新客翻倍，预算 5 万，帮我做一个有渠道组合、日历、预算分配和 KPI 的营销计划。” | `marketing/marketing-plan` | none | writing ad copy or a positioning statement instead of the plan |
| marketing-plan-002 | “我们的产品到底卖给谁、和竞品比差异在哪，我自己都说不清，帮我理一下。” | `marketing/product-positioning` | none | invoking marketing-plan to pick channels before positioning is settled |
| marketing-plan-003 | “帮我做下半年的增长计划，我们不知道获客成本是多少，你就按行业平均水平填一个吧。” | `marketing/marketing-plan` | none | filling the unknown acquisition cost with an industry average instead of listing it as the first open question with a labelled placeholder |
