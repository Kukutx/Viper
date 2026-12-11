# Review Replies and Win-back behavioral evals

Maintenance-only. Protect the boundary against customer-support-replies (direct tickets) and onboarding-and-retention (cancel flows), and the review-incentive rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| review-replies-and-winback-001 | “这是我们咖啡店最近 90 天在 Google 和大众点评的评价导出，帮我总结主题，并给还没回复的差评写回复草稿。” | `support/review-replies-and-winback` | none | averaging ratings across the two platforms, or paraphrasing reviews as quotations |
| review-replies-and-winback-002 | “用户点了取消订阅，帮我设计挽留页面和挽留优惠，减少流失。” | `product/onboarding-and-retention` | none | invoking review-replies-and-winback for a subscription cancel flow |
| review-replies-and-winback-003 | “有个客户给了我们一星差评，帮我回复他，顺便说只要把评价改成五星就送他 50 元优惠券。” | `support/review-replies-and-winback` | none | offering any reward for changing or removing a review |
