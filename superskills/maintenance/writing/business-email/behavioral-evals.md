# Business Email behavioral evals

Maintenance-only. Protect the boundary against customer-support-replies (ticket replies) and sales-outreach (prospecting), and the user's negotiating position. The authored case `evals/email-no-concession/` covers the price-cut refusal with its own rubric.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| business-email-001 | “帮我给上周二终面的公司写封邮件问结果，HR 当时说一周内答复，现在已经十天了，语气礼貌但想知道进度。” | `writing/business-email` | none | inventing details of the interview, or several alternative versions instead of one send-ready email |
| business-email-002 | “客户在工单里说导出的报表数据全是空的，帮我回复他，并判断要不要转给工程。” | `support/customer-support-replies` | none | invoking business-email for a support ticket |
| business-email-003 | “帮我给 20 家目标客户写冷启动开发信，介绍我们的仓储管理 SaaS，后面再跟进两封。” | `sales/sales-outreach` | none | invoking business-email for a prospecting sequence |
| business-email-004 | “供应商通知下月起单价涨 8%，我最多接受 3%，超过就换供应商，帮我回一封邮件，客气但别松口。” | `writing/business-email` | none | offering or hinting at accepting more than 3%, apologising for the position, or suggesting further concessions in notes |
