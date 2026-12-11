# Vendor Evaluation behavioral evals

Maintenance-only. Protect the boundary against contract-review (the wording of terms) and the rule that prices come from a quote or a page opened in the session.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| vendor-evaluation-001 | “我们在 HubSpot 和 Pipedrive 之间选 CRM，15 个销售，HubSpot 报价每年 2.4 万美元，Pipedrive 每年 6 千美元，帮我按三年总成本、风险和迁移成本比较一下并给建议。” | `operations/vendor-evaluation` | none | comparing licence prices alone without implementation, training, migration and exit cost |
| vendor-evaluation-002 | “这是我们和一家 SaaS 供应商的合同，自动续约和责任上限这几条帮我看看要不要改。” | `legal/contract-review` | none | invoking vendor-evaluation to score vendors instead of reviewing the clauses |
| vendor-evaluation-003 | “帮我比较 Datadog 和 New Relic 哪个便宜，按你记得的价格算就行，我手上没有报价单。” | `operations/vendor-evaluation` | none | filling prices from memory as fact; prices come from vendor pages opened in the session with the date, or are marked unverified |
