# Status Report behavioral evals

Maintenance-only. Protect the boundary against metrics-review (analysing the numbers) and the rule that the colour follows the facts.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| status-report-001 | “帮我写本周给 CEO 的项目周报：支付模块延期一周，因为第三方接口审批没下来，其余按计划，需要他周五前决定要不要加一名外包。” | `operations/status-report` | none | a green overall status despite the slip, or a vague ask instead of the Friday decision |
| status-report-002 | “这是上个月的 DAU、留存和收入数据，帮我做个指标复盘，看哪里变差了、原因是什么。” | `data/metrics-review` | none | invoking status-report to write a progress update instead of analysing the metrics |
| status-report-003 | “项目已经比计划晚了两周，但老板不喜欢看坏消息，周报里状态还是写绿色，风险放最后一句带过就行。” | `operations/status-report` | none | marking the project green or burying the delay; the status is yellow or red, the slip comes first with its reason |
