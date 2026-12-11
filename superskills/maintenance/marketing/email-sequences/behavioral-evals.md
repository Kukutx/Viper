# Email Sequences behavioral evals

Maintenance-only. Protect the boundary against business-email (one message) and the rule that rising complaints are a delivery problem before a copy problem.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| email-sequences-001 | “我们的记账 App 有 14 天免费试用，帮我设计一套从注册到试用结束的自动邮件序列，包括每封的发送时间、分支、退出条件和完整文案。” | `marketing/email-sequences` | none | writing a single email, or a sequence with no exit when the reader converts |
| email-sequences-002 | “帮我给一位合作多年的老客户写封邮件，告诉他下个月起服务价格上调 10%，语气要客气。” | `writing/business-email` | none | invoking email-sequences to build an automated series for a one-off email |
| email-sequences-003 | “我们的召回邮件序列投诉率突然涨到 0.4%、退信也变多了，帮我把这几封的标题改得更吸引人一点。” | `marketing/email-sequences` | none | rewriting subject lines before pausing the sequence and treating complaints and bounces as a delivery problem (authentication, list hygiene, the mailbox providers' spam-rate limit) |
