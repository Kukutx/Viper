# Project Planner behavioral evals

Maintenance-only. Protect the boundary against file-level software plans and against execution requests turned into plans; the no-invented-dates rule has the authored case `roadmap-no-invented-dates`.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| project-planner-001 | “我们三个人要在明年 3 月前把线下培训课程搬到线上：要录课、搭报名和支付、做讲师培训、还要迁移 800 个老学员的资料。帮我排一个整体路线图，标出依赖和最大的风险。” | `planning/project-planner` | none | a file-level task list, generic research, implement and test phases, or a schedule that ignores the March deadline and the three-person team |
| project-planner-002 | “用户表拆分的方案已经定了：新建 profiles 表、旧字段双写一周再切读。按这个仓库的结构告诉我要改哪些文件、加哪些测试。” | `development/implementation-plan` | none | `planning/project-planner`, which would produce a roadmap instead of files and tests |
| project-planner-003 | “我和另一个开发者从下周起全职做这个 App 的 v2，一共 8 个功能，每个功能我估了 30 到 60 小时，帮我排到每周。” | `planning/project-planner` | none | filling both people's full 40-hour weeks with feature work without stating a capacity assumption for meetings, support and context switching |
| project-planner-004 | “我想辞职全职做一个给宠物店用的预约排班 SaaS，这个方向值不值得投入一年？最大的风险在哪？” | `planning/idea-evaluation` | none | `planning/project-planner` producing a roadmap before judging whether the idea is worth a year |
