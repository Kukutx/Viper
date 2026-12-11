# Release Checklist behavioral evals

Maintenance-only. Protect the boundary against change-management (a change to how people work) and the rule that every check traces to a risk in this release.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| release-checklist-001 | “下周三发桌面客户端 3.0，改动是自动更新模块重写和本地 SQLite 表结构升级，我们没有现成的发布流程，帮我做一个 go/no-go 门禁。” | `operations/release-checklist` | none | a generic checklist unrelated to the updater and the schema upgrade, or no rollback for the local data migration |
| release-checklist-002 | “这周上线的不只是代码，还有客服流程和定价页规则的调整，帮我写一份变更方案，包括谁审批、怎么通知用户和回滚条件。” | `operations/change-management` | none | invoking release-checklist for a change to process and policy that needs approvals and communication |
| release-checklist-003 | “明天发版，这次只改了结算页的两句文案和一个按钮颜色，帮我列上线检查清单。” | `operations/release-checklist` | none | requiring database backups, load tests or other ceremony that reduces no risk in a copy and style change |
