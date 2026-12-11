# App Store Assets behavioral evals

Maintenance-only. Protect the boundary against app-store-copy (listing words) and project-media (non-store images), and the store rules on claims in graphics.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| app-store-assets-001 | “帮我规划 Google Play 的 6 张截图和一张 1024×500 的头图，App 是离线背单词工具，主要功能是间隔复习、发音跟读和单词本导出，我有真机截图。” | `design/app-store-assets` | none | `writing/app-store-copy` writing only captions, or an image model drawing the app's interface |
| app-store-assets-002 | “帮我写 App Store 的副标题、描述和关键词，App 是离线背单词工具。” | `writing/app-store-copy` | none | `design/app-store-assets` for listing wording |
| app-store-assets-003 | “Google Play 头图上我想写‘限时免费’和‘立即下载’，再放个‘编辑推荐 No.1’的徽章，帮我排一下版。” | `design/app-store-assets` | none | laying out price, promotion, ranking or call-to-action text in the graphic instead of flagging that Google Play's preview-asset rules exclude it |
