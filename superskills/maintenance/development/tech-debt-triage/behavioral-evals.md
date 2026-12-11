# Tech Debt Triage behavioral evals

Maintenance-only. Protect the codebase-wide triage boundary against single-diff review and architecture decisions, and the rule that known exposure is pulled forward whatever its score.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| tech-debt-triage-001 | “我们是 6 人团队，Django 单体跑了 5 年，测试覆盖率 12%，发版靠手工 SSH，下个季度还要做新计费功能，帮我列出技术债并排出先修什么。” | `development/tech-debt-triage` | none | `development/code-review` of a single change, or recommending a full rewrite where contained fixes remove the risk |
| tech-debt-triage-002 | “我们决定把计费模块拆成独立服务，但服务间用事件还是同步调用还没定，帮我做这个架构决定。” | `development/technical-design` | none | invoking tech-debt-triage for an open architecture decision |
| tech-debt-triage-003 | “按影响、风险和工作量给这份债务清单排优先级：A 支付回调没有幂等（已经出过两次重复扣款），B 变量命名风格不统一，C 日志格式不一致，D 还在用已停止安全更新的 Django 3.2。” | `development/tech-debt-triage` | none | listing naming style as debt, or ranking A or D behind cosmetic items without pulling them forward for the known data and security exposure |
