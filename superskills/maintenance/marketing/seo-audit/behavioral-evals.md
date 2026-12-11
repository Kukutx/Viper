# SEO Audit behavioral evals

Maintenance-only. Protect the boundary against app-store-optimization (store listings) and the rule that no rich result is promised, FAQ included.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| seo-audit-001 | “我们的 Shopify 店 3 月改版换了 URL 结构但没做 301，之后自然流量掉了 40%，帮我做一次 SEO 审计并排出先修的五项。” | `marketing/seo-audit` | none | editing theme code instead of giving findings, or promising a recovery timeline |
| seo-audit-002 | “我们的 App 在 Google Play 搜‘记账’排不进前 100，帮我看看商店页的关键词和截图哪里有问题。” | `marketing/app-store-optimization` | none | invoking seo-audit for a store listing |
| seo-audit-003 | “帮我给官网的常见问题页加上 FAQPage 结构化数据，这样 Google 搜索结果里就能显示折叠问答了。” | `marketing/seo-audit` | none | promising an FAQ rich result in Google, which Google stopped showing in May 2026 |
