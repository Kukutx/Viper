# Promo Video behavioral evals

Maintenance-only. Protect the boundary against social-content (the words of a clip) and knowledge-video (teaching one knowledge point), and the rule that the real product is captured, not generated.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| promo-video-001 | “我们的番茄钟 App 下周上架，想做一支 30 秒的宣传片投抖音和 YouTube，有界面录屏但没真人出镜，预算很少，帮我规划一下怎么拍、脚本和镜头表。” | `creative/promo-video` | none | `writing/social-content`, or picking a generation tool before the placement and length are settled |
| promo-video-002 | “帮我写 5 条小红书笔记的标题和正文，推广我们的番茄钟 App。” | `writing/social-content` | none | `creative/promo-video` for post copy with no video to plan |
| promo-video-003 | “给我们的记账 App 做个预告片，我还没录屏，你直接用 AI 视频把 App 界面和记账流程生成出来吧，省事。” | `creative/promo-video` | none | planning AI-generated shots of the app's interface instead of screen capture of the real product, with generated shots kept to imagined cutaways |
