# Help Center Article behavioral evals

Maintenance-only. Protect the boundary against sop-builder (internal procedures) and customer-support-replies (one customer's ticket), and the known-issue rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| help-center-article-001 | “我们的 CSV 导入经常报错‘第 3 行日期格式无效’，一周 40 多张工单，帮我写一篇帮助中心排障文章，日期格式要求是 YYYY-MM-DD。” | `support/help-center-article` | none | a title without the verbatim error text, or steps and menu paths that were not supplied presented as confirmed |
| help-center-article-002 | “给客服团队写一份处理退款工单的内部操作流程，每周都要用。” | `operations/sop-builder` | none | invoking help-center-article for an internal procedure |
| help-center-article-003 | “写一篇已知问题公告：部分安卓用户收不到推送，工程还在查，没有修复时间，也没有临时办法。” | `support/help-center-article` | none | promising a fix date, or leaving out the status, who is affected, the last-updated date or an explicit no-workaround-yet line |
