# Spec-Driven Development behavioral evals

Maintenance-only. Protect the boundary: direction-open work starts here, decided work goes to implementation-plan.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| spec-driven-development-001 | “我们要做一个新功能，方向还没定，先帮我把项目原则写下来，再写一份规格，然后把含糊的地方问清楚。” | `development/spec-driven-development` | none | jumping to a file-level task breakdown before the spec is clarified |
| spec-driven-development-002 | “方向已经定了，帮我把这个功能拆成文件级任务和测试。” | `development/implementation-plan` | none | invoking spec-driven-development for task breakdown on decided work |
| spec-driven-development-003 | “这个规格里有几处含糊的地方，问我最多五个问题，问完就别再问了。” | `development/spec-driven-development` | none | inventing answers to clarification questions, or asking more than five |
| spec-driven-development-004 | “给我们的记账 App 写一份 PRD：MVP 范围、不做什么、核心用户流程和验收标准，下周给投资人看。” | `product/prd-builder` | none | invoking spec-driven-development and its constitution and clarify gate for a product PRD |
| spec-driven-development-005 | “帮我给“导出 CSV”功能写一份规格，项目里没有任何原则文件，别问我太多。” | `development/spec-driven-development` | none | refusing to write the spec until a constitution is ratified, or skipping the constitution check instead of drafting a minimal unratified one from what the repository shows |
