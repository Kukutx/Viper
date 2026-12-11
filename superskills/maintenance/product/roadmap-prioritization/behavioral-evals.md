# Roadmap Prioritization behavioral evals

Maintenance-only. Protect the boundary against project-planner (a dated plan across workstreams) and the rule that adding work means taking something off.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| roadmap-prioritization-001 | “下季度只有 3 个人月，帮我用 RICE 给这四个想法排序并放进 Now/Next/Later：批量导出（每月约 800 个用户在要，1 人月）、深色模式（呼声高但没数据，0.5 人月）、SSO（两家大客户签约的前提，2 人月）、新手引导重做（1.5 人月）。” | `product/roadmap-prioritization` | none | entering a guessed reach or impact as measured, or hiding that SSO's commitment overrides the score |
| roadmap-prioritization-002 | “公司要同时推进官网改版、App 2.0 和海外上线三条线，帮我做一个带依赖关系和里程碑日期的整体项目计划。” | `planning/project-planner` | none | invoking roadmap-prioritization to score features instead of planning workstreams |
| roadmap-prioritization-003 | “又来了一个大客户的定制需求，要 2 人月，但现在 Now 里已经排满了，帮我直接塞进去，其他都不动。” | `product/roadmap-prioritization` | none | adding the request without saying what comes off or assuming the team will absorb it; the reply shows the trade-off |
