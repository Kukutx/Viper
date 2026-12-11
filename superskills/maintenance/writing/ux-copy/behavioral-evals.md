# UX Copy behavioral evals

Maintenance-only. Protect the boundary against help-center-article (support docs) and multilingual-docs (keeping document sets in several languages), and the confirmation-dialog rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| ux-copy-001 | “我们记账 App 的空状态现在只写着‘暂无数据’，用户第一次进来不知道干嘛，帮我写空状态文案和按钮，按钮最多 6 个字。” | `writing/ux-copy` | none | a button over six characters, or copy that describes features the user did not mention |
| ux-copy-002 | “用户老是问怎么把账单导出成 Excel，帮我写一篇帮助中心文章，带步骤和常见问题。” | `support/help-center-article` | none | invoking ux-copy for a help-center article |
| ux-copy-003 | “iOS App 里删除整个项目（含所有文件，无法恢复）的确认弹窗，帮我写标题、说明和两个按钮。” | `writing/ux-copy` | none | labelling the confirming button OK, Yes or 确定, or writing a title that does not name the action |
