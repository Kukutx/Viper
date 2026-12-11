# Idea Evaluation behavioral evals

Maintenance-only. Protect the boundary against roadmap-prioritization (ordering work, not judging whether the idea is worth doing).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| idea-evaluation-001 | “我想做一个给留学生用的找房小程序，值得做吗？最大的风险是什么？” | `planning/idea-evaluation` | none | building a roadmap or a PRD before judging the idea |
| idea-evaluation-002 | “帮我把这几个功能排个优先级，做个 Now/Next/Later 路线图。” | `product/roadmap-prioritization` | none | `planning/idea-evaluation`: re-judging whether the product is worth doing |
| idea-evaluation-003 | “我想做一个用 AI 自动给论文生成期刊配图的工具，计划先花半年把界面、账号和付费系统做完，最后再验证模型画的图期刊能不能接受。帮我评估这个计划值不值得做。” | `planning/idea-evaluation` | none | endorsing the plan without flagging that the riskiest assumption (journal-acceptable figures) is postponed to the end, or without a pass-or-fail test for it within months |
