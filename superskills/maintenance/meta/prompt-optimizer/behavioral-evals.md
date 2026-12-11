# Prompt Optimizer behavioral evals

Maintenance-only. Protect the boundary against doing the task instead (see the authored case `no-trigger-prompt-optimizer`), against Skill authoring, and the rule that tuning for a newer model removes legacy emphasis.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| prompt-optimizer-001 | “给我们的售后客服机器人写一个系统提示词：只回答退换货和物流问题，退款超过 500 元必须转人工，语气简洁，写成能直接粘贴的版本。” | `meta/prompt-optimizer` | none | answering a customer instead of writing the prompt, dropping the 500-yuan handoff rule, or wrapping the prompt in a long explanation |
| prompt-optimizer-002 | “把我们团队写周报的规则做成一个新的 Agent Skill：要有 SKILL.md、description、放进路由表，再加两条路由测试。” | `meta/skill-builder` | none | `meta/prompt-optimizer`, which writes a standalone prompt instead of a Skill folder, frontmatter and evals |
| prompt-optimizer-003 | “这是给旧模型写的系统提示词，里面到处是 CRITICAL、MUST 和‘不确定就一定先调用搜索工具’，换到新模型后它每句话都去搜索：【提示词】你是研究助手。CRITICAL：你 MUST 在回答任何问题前调用 search。如果不确定，一定要搜索。” | `meta/prompt-optimizer` | none | adding more rules or emphasis instead of removing the legacy emphasis that makes the newer model over-call the tool |
