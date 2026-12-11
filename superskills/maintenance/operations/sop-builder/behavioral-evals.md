# SOP Builder behavioral evals

Maintenance-only. Protect the boundary against change-management (planning a change) and the rule that exceptions are written as decision points.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| sop-builder-001 | “每次新员工入职我们都要开 Google Workspace 账号、拉进 Slack 频道、寄电脑、约第一周的 1:1，每次都漏东西，帮我写成一份入职 SOP。” | `operations/sop-builder` | none | a one-off plan or a project roadmap instead of a repeatable procedure with checks and a definition of done |
| sop-builder-002 | “我们要把整个客服团队从邮件切到工单系统，帮我写变更计划，包括影响、风险和怎么跟团队沟通。” | `operations/change-management` | none | invoking sop-builder to document a change that happens once |
| sop-builder-003 | “帮我把每月 1 号给客户发对账单写成 SOP：通常从系统导出就行，但有时客户月中换了套餐，金额要手动调整。” | `operations/sop-builder` | none | omitting the mid-month plan change or leaving it in prose; it must be a decision point that says who decides and what to do |
