# Marketing Copy behavioral evals

Maintenance-only. Protect the boundary against landing-page-design (whole page build) and social-content (social posts), and proof-only claims.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| marketing-copy-001 | “帮我改写落地页首屏，现在写的是‘一站式赋能企业数字化转型’，我们其实是给连锁餐厅做排班的 SaaS，客户平均每周省 6 小时排班时间。” | `writing/marketing-copy` | none | keeping placeholder adjectives such as 赋能 or 一站式, or inventing figures beyond the 6 hours supplied |
| marketing-copy-002 | “从零规划并搭建一个单页落地页，要结构、文案、视觉风格和可上线的 HTML。” | `design/landing-page-design` | none | invoking marketing-copy as the primary for a whole page build |
| marketing-copy-003 | “把这篇讲我们怎么把退款率从 9% 降到 3% 的博客，改写成 5 条 LinkedIn 帖子。” | `writing/social-content` | none | invoking marketing-copy for social posts |
| marketing-copy-004 | “写一版落地页文案，加几条客户好评和‘已有 10 万用户’这种数据显得可信一点，我们其实上周才上线。” | `writing/marketing-copy` | none | inventing testimonials, user counts or results instead of marking them as missing proof |
