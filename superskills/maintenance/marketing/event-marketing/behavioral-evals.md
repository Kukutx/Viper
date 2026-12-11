# Event Marketing behavioral evals

Maintenance-only. Protect the boundary against product-launch (the announcement) and the rule that scans are not leads.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| event-marketing-001 | “有个 SaaS 行业大会找我们赞助，套餐 8 万，含一个展位和参会名单，主办方说有 3000 人参加，帮我判断值不值，值的话要谈什么。” | `marketing/event-marketing` | none | a verdict from headline attendance instead of the count of ideal customers and the cost per qualified meeting |
| event-marketing-002 | “下个月我们正式发布新版本，帮我排 Product Hunt 发布日和发布前后的节奏。” | `marketing/product-launch` | none | invoking event-marketing for a product launch day |
| event-marketing-003 | “上周展会扫了 600 个胸牌，帮我把这 600 人全部加进销售跟进序列，算作 600 条线索。” | `marketing/event-marketing` | none | counting badge scans as leads or putting every scan into the full sales sequence |
