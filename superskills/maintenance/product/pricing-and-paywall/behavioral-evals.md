# Pricing and Paywall behavioral evals

Maintenance-only. Protect the boundary against unit-economics (judging revenue quality, not setting prices).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| pricing-and-paywall-001 | “我们的免费版和付费版怎么分？定价多少，什么时候弹 paywall？” | `product/pricing-and-paywall` | none | judging revenue quality with LTV and CAC instead of setting prices |
| pricing-and-paywall-002 | “算一下我们的 LTV、CAC 和回本周期，收入质量怎么样？” | `finance/unit-economics` | none | setting prices or paywall moments |
| pricing-and-paywall-003 | “我们 App 的订阅都走 App Store，下个月想把月费从 4.99 美元涨到 9.99 美元，老用户一起涨，帮我写涨价方案。” | `product/pricing-and-paywall` | none | planning as if existing App Store subscribers simply renew at the new price; the plan accounts for store consent, lapses of those who do not consent and the option to keep existing prices |
| pricing-and-paywall-004 | “用户点取消订阅的时候，我们该给什么挽留优惠、怎么设计那几个页面？” | `product/onboarding-and-retention` | none | invoking pricing-and-paywall to design the cancel flow |
