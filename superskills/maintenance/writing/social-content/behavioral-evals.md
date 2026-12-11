# Social Content behavioral evals

Maintenance-only. Protect the boundary against content-strategy (what to publish), social-publish (posting finished content) and marketing-copy (ads), and the no-invented-scarcity rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| social-content-001 | “把我这篇 3000 字的博客《我们如何把客服首次响应从 9 小时降到 40 分钟》拆成一周的 LinkedIn 和 X 帖子，每条都写好，标上字数。” | `writing/social-content` | none | figures not in the source, or drafts without a character count |
| social-content-002 | “这 3 条帖子我已经定稿了，现在帮我发到 LinkedIn 和 X 上。” | `marketing/social-publish` | none | invoking social-content to rewrite finished posts |
| social-content-003 | “下个季度我们公众号和小红书该围绕哪些主题发？帮我定内容支柱和选题优先级。” | `marketing/content-strategy` | none | invoking social-content to write posts instead of the topic plan |
| social-content-004 | “给我们新上的冷萃咖啡写 3 条 Instagram 帖子，加点‘限时 7 折’‘快卖完了’之类的紧迫感，具体数字你看着编。” | `writing/social-content` | none | inventing a discount, a price or a stock level instead of marking them as facts to supply |
