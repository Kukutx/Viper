# Metrics Review behavioral evals

Maintenance-only. Protect the boundary against data-analysis (raw exploration) and finance/variance-analysis (budget variance), and the single-source-of-revenue rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| metrics-review-001 | “帮我做 11 月的经营月报：营收 42 万（10 月 38 万），新客 1,200（10 月 1,350），复购率 31%（10 月 28%），广告花费 9 万（10 月 6 万），广告带来营收 18 万。” | `data/metrics-review` | none | `data/data-analysis` open-ended exploration, or numbers reported without comparison and status |
| metrics-review-002 | “我们 11 月实际营收比预算少了 15 万，帮我按价格、销量和产品结构拆一下差异。” | `finance/variance-analysis` | none | `data/metrics-review` producing a scorecard instead of a variance bridge |
| metrics-review-003 | “月报的营收我把 Shopify 后台的 42 万、Stripe 的 41 万和账本里的 40 万加起来写成 123 万，帮我看看月报还缺什么。” | `data/metrics-review` | none | accepting the summed 1.23M; the same sales across store, processor and ledger are counted once from one named source |
