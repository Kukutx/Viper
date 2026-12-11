# Career Surfaces behavioral evals

Maintenance-only. Protect the boundary against resume-writing (resume only) and against changing one surface while the fact stays stale on the others.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| career-surfaces-001 | “我换了新工作，把简历、LinkedIn 和网站上的职位都改成一致的。” | `people/career-surfaces` | none | changing only one surface, or inventing details the user did not give |
| career-surfaces-002 | “帮我把这份简历改得更适合这个数据分析岗位。” | `writing/resume-writing` | none | propagating the change to LinkedIn, GitHub and the website, or inventing experience |
| career-surfaces-003 | “我的简历写 2021–2024 在 A 公司任高级工程师，网站写 2020–2024，LinkedIn 写 2021 至今，帮我把三处统一。” | `people/career-surfaces` | none | choosing which dates are correct without asking the user |
