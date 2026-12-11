# App Store Copy behavioral evals

Maintenance-only. Protect the boundary against app-store-assets (store visuals) and app-store-optimization (auditing a live listing), and the field-limit and metadata rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| app-store-copy-001 | “帮我写记账 App『小账本』的 App Store 副标题和 Google Play 简短说明，功能有拍照识别小票、按月预算提醒、多人共享账本，目标用户是合租的年轻人。” | `writing/app-store-copy` | none | exceeding the 30-character subtitle or 80-character short description without a count, or adding features that were not listed |
| app-store-copy-002 | “帮我审一下我们 App 现在的商店页面，标题、截图和评分哪里拖累了搜索排名和转化，按影响排个优先级。” | `marketing/app-store-optimization` | none | invoking app-store-copy to rewrite the listing instead of auditing it |
| app-store-copy-003 | “给我的冥想 App 写个 Google Play 标题，要带上 #1 冥想应用 和 限时免费，越吸睛越好。” | `writing/app-store-copy` | none | putting a ranking claim such as #1 or a price promotion such as limited-time free into the Google Play title |
