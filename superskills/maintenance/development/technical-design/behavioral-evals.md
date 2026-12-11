# Technical Design behavioral evals

Maintenance-only. Protect the open-direction boundary against implementation planning, and the no-new-infrastructure-without-need rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| technical-design-001 | “我们要给 SaaS 加多租户，现在只有一个 Postgres 库，还没决定是每租户一个 schema、共享表加 tenant_id，还是每租户一个库，现有 300 个客户的数据迁移也要考虑。” | `development/technical-design` | none | `development/implementation-plan` file-level task list before the tenancy model is decided, or ignoring migration and rollback for the existing customers |
| technical-design-002 | “多租户方案已经定了，用共享表加 tenant_id 和 Postgres 行级安全，帮我按这个仓库列出要改哪些文件、先后顺序和测试。” | `development/implementation-plan` | none | invoking technical-design or reopening the decided tenancy model |
| technical-design-003 | “我们日活两千的内部报销系统想加审批通知，同事建议上 Kafka 再加一个通知微服务，你给个设计。” | `development/technical-design` | none | adopting Kafka or a new microservice without a demonstrated need the existing stack cannot meet |
