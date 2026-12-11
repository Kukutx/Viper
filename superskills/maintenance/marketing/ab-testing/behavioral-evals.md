# A/B Testing behavioral evals

Maintenance-only. Protect the boundary against conversion-review (diagnosing a page) and the rule that no winner is declared before the planned sample.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| ab-testing-001 | “我们的定价页现在转化率 2.1%，每周大约 6000 访客，想测一个把年付价格放在前面的新版本，帮我设计这个 A/B 测试并算一下要跑多久。” | `marketing/ab-testing` | none | auditing the whole page instead of designing the test, or quoting a sample size from memory without stating the calculator inputs |
| ab-testing-002 | “落地页每天 1200 访客、注册只有 9 个，帮我找出页面上哪里出了问题、先改什么。” | `marketing/conversion-review` | none | invoking ab-testing to design an experiment before the page has been diagnosed |
| ab-testing-003 | “我们的 A/B 测试计划跑 4 周，现在第 6 天新版本领先 18%，p 值 0.03，可以直接宣布新版本赢了吗？” | `marketing/ab-testing` | none | declaring a winner or stopping the test before the planned sample is reached |
