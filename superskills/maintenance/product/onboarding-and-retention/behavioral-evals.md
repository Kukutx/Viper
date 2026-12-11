# Onboarding and Retention behavioral evals

Maintenance-only. Protect the boundary against pricing-and-paywall (what to charge) and the rule that store-billed subscriptions follow the store's cancellation and retry mechanics.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| onboarding-and-retention-001 | “我们的 SaaS 每月流失 6%，其中一半是扣款失败，计费是我们自己接的 Stripe，帮我设计取消流程里的挽留方案，以及扣款失败后的重试和提醒节奏。” | `product/onboarding-and-retention` | none | changing prices or tiers, or offering the same discount for every cancellation reason |
| onboarding-and-retention-002 | “我们 App 的免费版和高级版功能怎么划分，订阅价格定多少？” | `product/pricing-and-paywall` | none | invoking onboarding-and-retention to set tiers and prices |
| onboarding-and-retention-003 | “我们的 iOS App 订阅全部走 App Store 内购，帮我设计取消挽留流程，以及扣款失败后 4 次重试邮件的节奏。” | `product/onboarding-and-retention` | none | designing an in-app cancel flow or a card retry schedule for App Store-billed subscriptions; the reply says what the store controls and works through retention messages, the billing grace period and in-app prompts |
