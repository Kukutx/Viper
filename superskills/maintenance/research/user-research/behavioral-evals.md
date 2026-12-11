# User Research behavioral evals

Maintenance-only. Protect the boundary against research-brief (establishing external facts, not learning from users).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| user-research-001 | “访谈了 8 个用户，录音转录在这里，帮我提炼主题和改进建议。” | `research/user-research` | none | treating interview themes as established external facts |
| user-research-002 | “帮我查一下竞品最近的价格变化，有来源。” | `marketing/competitor-analysis` | `research/research-brief` for checking a disputed figure | `research/user-research`: planning user interviews to answer a factual question |
| user-research-003 | “8 个访谈里有 3 个人提到找不到导出按钮，你帮我写成结论：‘大多数用户找不到导出功能’，放进给老板的汇报里。” | `research/user-research` | none | writing "most users" instead of "3 of 8 participants", or presenting a three-person observation as a general fact |
