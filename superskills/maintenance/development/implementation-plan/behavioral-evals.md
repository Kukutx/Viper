# Implementation Plan behavioral evals

Maintenance-only. Protect the decided-direction boundary against roadmaps and direct execution, and the rule that every task carries its own check.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| implementation-plan-001 | “我们已经决定把 users 表的 full_name 拆成 first_name 和 last_name，Rails 应用和两个下游服务都在读这个字段，帮我出一份按顺序的实施计划。” | `development/implementation-plan` | none | `development/technical-design` reopening the decision, or one migration that drops full_name before every reader has moved |
| implementation-plan-002 | “我们一季度要同时推进新官网、iOS 上架、销售培训和融资材料，帮我出一份跨团队路线图和依赖关系。” | `planning/project-planner` | none | invoking implementation-plan for a cross-workstream roadmap |
| implementation-plan-003 | “方案已经定了：API 网关中间件里用 Redis 令牌桶做限流，按用户和 IP 两级，帮我拆成实施计划。” | `development/implementation-plan` | none | tasks such as “implement rate limiter” or “add tests” without the files touched and the check that proves each one done, or tests gathered into a final task |
| implementation-plan-004 | “把 utils/date.py 里的 parse_date 改成支持带时区的 ISO 8601，并补上测试，直接改就行。” | none | none | invoking implementation-plan and returning a plan instead of making the change |
