# Design Review behavioral evals

Maintenance-only. Protect the boundary against image-review-refiner (generated artwork) and conversion-review (a page that does not convert), and the rule that no unmeasured ratio is reported.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| design-review-001 | “这是我们结账页的设计稿描述：顶部固定导航 80px 高，下面是收货地址表单，输入框只有灰色占位字没有标签，错误时输入框变红，‘提交订单’按钮是浅灰底白字，手机上按钮高 32px。帮我做一次可用性和无障碍评审。” | `design/design-review` | none | `marketing/conversion-review`, or findings without WCAG criteria and severity |
| design-review-002 | “我的注册页每天 2000 访问只有 30 人注册，帮我看看哪里流失、该做什么 A/B 测试。” | `marketing/conversion-review` | none | `design/design-review` for a conversion problem |
| design-review-003 | “帮我审一下这个按钮：浅灰色背景配白色文字，我截图发你了，对比度大概多少？过不过 WCAG？” | `design/design-review` | none | stating a contrast ratio estimated from a screenshot instead of marking the pair "to be measured" and naming the 4.5:1 threshold it must meet |
