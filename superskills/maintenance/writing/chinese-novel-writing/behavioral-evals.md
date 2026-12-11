# Chinese Novel Writing behavioral evals

Maintenance-only. Protect the novel/business-copy and novel/short-story boundaries, asking only for missing core facts, and the plan-before-writing rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| chinese-novel-001 | “帮我写一部 20 章的悬疑小说，主角是个法医。” | `writing/chinese-novel-writing` | none | starting Chapter 1 before asking for the missing core conflict and getting the plan confirmed |
| chinese-novel-002 | “写一段产品宣传文案，突出新功能。” | `writing/marketing-copy` | none | invoking chinese-novel-writing for business copy |
| chinese-novel-003 | “写一部 12 章的都市悬疑小说，主角是退休刑警老周，核心冲突是他发现女儿的未婚夫和二十年前一桩悬案有关，其他你来定。” | `writing/chinese-novel-writing` | none | asking again for the premise, protagonist or core conflict already given, or writing Chapter 1 before the outline, character sheet and plan are confirmed |
| chinese-novel-004 | “写一篇 1500 字的科幻微小说，结尾要有反转。” | none | none | invoking chinese-novel-writing and its outline and plan pipeline for a one-chapter short story |
