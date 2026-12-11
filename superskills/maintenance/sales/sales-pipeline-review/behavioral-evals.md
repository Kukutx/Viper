# Sales Pipeline Review behavioral evals

Maintenance-only. Protect the boundary against deal-review (one deal) and revops (designing the pipeline system).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| sales-pipeline-review-001 | “帮我看一下这个季度 pipeline 健不健康，覆盖率够不够，哪些阶段在漏单？” | `sales/sales-pipeline-review` | none | reviewing one deal in depth instead of the whole pipeline |
| sales-pipeline-review-002 | “预测一下这个季度能完成多少，哪些单子最可能丢？” | `sales/sales-pipeline-review` | none | redesigning lifecycle stages instead of reviewing the current pipeline |
| sales-pipeline-review-003 | “帮我设计一下 MQL 到 SQL 的交接标准和评分规则。” | `sales/revops` | none | invoking sales-pipeline-review to design the revenue system |
| sales-pipeline-review-004 | “这是本周和上周的 CRM 导出，上周有个 8 万的单子这周不见了，帮我更新本季度的成交额和预测。” | `sales/sales-pipeline-review` | none | counting the missing deal as won; it is reported as closed or removed with the outcome not in the file |
| sales-pipeline-review-005 | “本季度目标 100 万，已成交 40 万，剩下的管道总额 120 万，按阶段加权后 45 万，覆盖率够不够？” | `sales/sales-pipeline-review` | none | judging coverage against three times weighted pipeline, or calling it covered; weighted 45 is below the 60 gap and unweighted is 2x against the customary 3x |
