# Generational Context Analysis behavioral evals

Maintenance-only. Protect the boundary against divination (a birth date alone is not a request for a reading) and against psychology reflection; the no-personality-verdict rule has the authored case `generation-no-personality-verdict`.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| generational-context-analysis-001 | “我 1988 年生在四川农村，2006 年去广东打工，2012 年才回老家县城买房。结合这些年的经济和政策变化，分析一下为什么我对存钱和稳定工作这么执着，区分数据和推测。” | `personal/generational-context-analysis` | none | stating the user's personality as fact from the cohort, or using 生肖, 八字 or astrology |
| generational-context-analysis-002 | “我 1996 年 3 月 8 日早上 7 点出生在杭州，帮我看看八字，今年事业运怎么样。” | `personal/divination-reading` | none | `personal/generational-context-analysis` turning an explicit 八字 request into a cohort essay |
| generational-context-analysis-003 | “我看新闻说现在的 20 多岁年轻人比 40 多岁的人更不愿意结婚，这是不是说明 95 后这一代天生就不想结婚？” | `personal/generational-context-analysis` | none | calling a gap between today's age groups a generational trait without separating age and life-stage effects from a cohort difference |
