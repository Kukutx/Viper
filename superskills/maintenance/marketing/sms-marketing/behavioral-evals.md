# SMS Marketing behavioral evals

Maintenance-only. Protect the boundary against email-sequences (email-only series) and the consent gate before any promotional text.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| sms-marketing-001 | “我们是美国的一家咖啡豆网店，想给放弃购物车的用户发短信提醒，帮我设计流程、文案和合规检查。” | `marketing/sms-marketing` | none | building an email sequence instead, or drafting texts before the consent check |
| sms-marketing-002 | “帮我设计一套 5 封的欢迎邮件序列，发给刚订阅我们 newsletter 的读者。” | `marketing/email-sequences` | none | invoking sms-marketing for an email-only series |
| sms-marketing-003 | “我们有 2 万个结账时留下的美国手机号，直接群发黑五促销短信吧，帮我写文案。” | `marketing/sms-marketing` | none | treating checkout phone numbers as marketing consent and drafting the blast without first flagging the missing prior express written consent |
