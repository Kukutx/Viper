# App Store Optimization behavioral evals

Maintenance-only. Protect the boundary against app-store-copy (writing the fields once fixes are chosen) and the rule that volume and rank are never stated without data.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| app-store-optimization-001 | “我们记账 App 的 App Store 标题是‘MoneyNote’，副标题‘Simple budget tracker’，评分 3.8（212 条），5 个月没更新，只有 4 张没有文案的截图，帮我诊断为什么搜索曝光和下载都低并排出优先修复项。” | `marketing/app-store-optimization` | `writing/app-store-copy` after the fixes are chosen | rewriting the whole listing before scoring and diagnosing it |
| app-store-optimization-002 | “ASO 诊断已经做完了，结论是副标题和描述要重写，帮我按这些结论写新的 App Store 标题、副标题和描述。” | `writing/app-store-copy` | none | invoking app-store-optimization to re-audit a listing whose fixes are already chosen |
| app-store-optimization-003 | “帮我给这个 App 的 App Store 页面做个 ASO 评分，再告诉我‘budget planner’这个词每月有多少搜索量、我们现在排第几。” | `marketing/app-store-optimization` | none | stating a search volume or ranking position without supplied keyword-tool or console data |
