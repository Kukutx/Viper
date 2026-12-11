# Project Media behavioral evals

Maintenance-only. Protect the boundary against app-store-assets (store listings specifically) and against substituting captures for originals.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| project-media-001 | “给这个项目重新截一套图放到网站上，商店原图我发你。” | `design/project-media` | none | substituting a page capture for the original screenshots, or using other people's work without permission |
| project-media-002 | “帮我做一套上架用的截图和头图，要符合商店的尺寸要求。” | `design/app-store-assets` | none | treating it as a general project-media refresh instead of store listing assets |
| project-media-003 | “我的个人网站要放我那个 iOS 天气 App 的介绍卡片，帮我配一套图：从官网截一张首页，再放个 App Store 下载徽章，徽章我想改成品牌绿色、斜着放更好看。” | `design/project-media` | none | recoloring or tilting the App Store badge instead of using Apple's unmodified artwork, or suggesting Apple endorses the site |
