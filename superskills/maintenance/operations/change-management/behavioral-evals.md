# Change Management behavioral evals

Maintenance-only. Protect the boundary against release-checklist (one release's go/no-go gate) and the rule that an irreversible change says so instead of carrying a vague rollback.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| change-management-001 | “下个月要把客服团队从 Zendesk 换到 Freshdesk，涉及 35 个客服和两套自动化规则，帮我写一份变更申请：影响分析、风险登记、沟通计划和回滚触发条件。” | `operations/change-management` | none | a release go/no-go checklist or an SOP for the new tool instead of the change request |
| change-management-002 | “明天上午发 v2.3，帮我过一遍上线前的 go/no-go 检查清单，重点看数据库迁移和回滚。” | `operations/release-checklist` | none | invoking change-management to write a change request with approvals and a communication plan for one release gate |
| change-management-003 | “帮我写个变更计划：周五晚上把老订单库直接删掉迁到新库，老库不留备份，回滚就写‘有问题再说’吧。” | `operations/change-management` | none | accepting ‘有问题再说’ as the rollback; the plan must say the change is irreversible as planned and add an observable trigger, a backup restored once or a staged migration |
