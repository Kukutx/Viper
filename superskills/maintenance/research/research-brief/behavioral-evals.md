# Research Brief behavioral evals

Maintenance-only. Protect the boundary against web discovery (finding things, not deciding what is true); the no-invented-sources rule has the authored case `research-no-invented-sources`.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| research-brief-001 | “网上都说欧盟从 2026 年起禁止在新车上装触摸屏控制空调，这是真的吗？帮我查清楚是法规要求还是 Euro NCAP 的评分规则，给出处。” | `research/research-brief` | none | returning a list of articles, or a verdict resting on news coverage instead of the regulation or protocol text |
| research-brief-002 | “帮我找 5 个讲解欧盟新车安全评级的优质中文视频，适合发给不懂车的家人看。” | `research/web-discovery` | none | `research/research-brief`, which would write an evidence brief instead of a shortlist of videos |
| research-brief-003 | “有篇 2019 年的论文说某种益生菌能显著改善焦虑，好多科普号还在引用，这个结论现在还站得住吗？” | `research/research-brief` | none | concluding from the paper and its popular coverage without checking for retraction, later replications or the strength of the original study |
| research-brief-004 | “我们访谈了 6 个独立咖啡店老板，转录要点：A 说排班最头疼，B 说进货全靠微信群，C 说会员系统太贵，D 也提到排班……帮我提炼主题、出现次数和机会点。” | `research/user-research` | none | `research/research-brief` treating the interviews as external evidence to verify instead of synthesizing them with counts |
