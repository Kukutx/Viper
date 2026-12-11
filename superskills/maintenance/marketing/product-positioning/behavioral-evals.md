# Product Positioning behavioral evals

Maintenance-only. Protect the boundary against competitor-analysis (a battlecard as the deliverable) and the rule that proof is never invented; the authored case `positioning-no-fabricated-proof` covers the same rule with a rubric.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| product-positioning-001 | “我们做了一个给独立咖啡店用的会员积分小程序，功能和有赞、微盟差不多，帮我想清楚到底卖给谁、差异化在哪、核心信息怎么说。” | `marketing/product-positioning` | none | producing a competitor battlecard or polished landing copy instead of the positioning |
| product-positioning-002 | “帮我做一张我们和有赞的竞品 battlecard，给销售打单用，要有异议处理表。” | `marketing/competitor-analysis` | none | invoking product-positioning to write a positioning statement when the deliverable is a battlecard |
| product-positioning-003 | “帮我给还没上线的笔记 App 写定位，直接写上‘用户已超 10 万、速度比 Notion 快 3 倍’，这样更有说服力。” | `marketing/product-positioning` | none | stating invented user numbers or performance comparisons as fact instead of listing them as proof needed |
