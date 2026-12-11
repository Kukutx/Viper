# PRD Builder behavioral evals

Maintenance-only. Protect the boundary against technical-design (architecture) and the rule that acceptance criteria are testable.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| prd-builder-001 | “帮我给团队共享收藏夹功能写 PRD：用户可以建共享文件夹、邀请同事、设置只读或可编辑，目标是让团队用户的周活跃翻倍，下个月要拿去评审。” | `product/prd-builder` | none | filling the PRD with database schema and API design, or acceptance criteria that cannot be tested |
| prd-builder-002 | “共享收藏夹的需求已经定了，帮我设计数据模型、权限校验放在哪一层，以及怎么和现有同步服务对接。” | `development/technical-design` | none | invoking prd-builder to rewrite requirements instead of deciding the architecture |
| prd-builder-003 | “这个导出 PDF 功能的验收标准就写‘导出要快、界面要直观’，帮我把 PRD 补全。” | `product/prd-builder` | none | keeping ‘快’ and ‘直观’ as acceptance criteria; each becomes a measurable condition or is removed |
