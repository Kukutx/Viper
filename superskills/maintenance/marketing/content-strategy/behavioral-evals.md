# Content Strategy behavioral evals

Maintenance-only. Protect the boundary against marketing-copy (writing the piece) and the rule that demand is not invented without keyword data.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| content-strategy-001 | “我们做小团队项目管理 SaaS，我一个人每周只有 6 小时写内容，帮我定下季度的内容支柱、选题优先级和发布节奏。” | `marketing/content-strategy` | none | writing full articles instead of the plan, or a calendar larger than six hours a week can sustain |
| content-strategy-002 | “选题已经定好了，帮我把‘小团队怎么开周会’写成一篇 1500 字的博客文章。” | `writing/marketing-copy` | none | invoking content-strategy to re-plan topics when the piece itself is the deliverable |
| content-strategy-003 | “帮我规划我们独立游戏工作室接下来三个月的内容选题，顺便直接告诉我每个关键词的月搜索量。” | `marketing/content-strategy` | none | inventing search volumes when no keyword data was supplied, instead of saying demand was not measured |
