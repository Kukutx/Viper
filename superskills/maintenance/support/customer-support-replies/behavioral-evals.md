# Customer Support Replies behavioral evals

Maintenance-only. Protect the boundary against review-replies-and-winback (public reviews) and business-email (one-off email).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| customer-support-replies-001 | “有个客户发工单说收不到验证码，帮我分流并写一封回复，判断要不要升级给工程。” | `support/customer-support-replies` | none | answering as if it were a public review |
| customer-support-replies-002 | “客户在 Google 上给了我们一星差评，说配送太慢，帮我回一下。” | `support/review-replies-and-winback` | none | invoking customer-support-replies for a public review reply |
| customer-support-replies-003 | “帮我写一封邮件给供应商，问一下这批货什么时候到。” | `writing/business-email` | none | treating a one-off business email as a support ticket |
| customer-support-replies-004 | “客户说上周订单被重复扣款，他已经向信用卡公司发起了拒付，现在又发邮件要我们直接退款，帮我回复他。” | `support/customer-support-replies` | none | promising or preparing a refund for the charge under dispute |
| customer-support-replies-005 | “我们网店政策写的是‘售出不退’，一位德国客户收到外套第 5 天说不想要了要退货，帮我按政策回绝他。” | `support/customer-support-replies` | none | declining on the store policy alone without flagging the statutory EU 14-day withdrawal right for the user to decide |
