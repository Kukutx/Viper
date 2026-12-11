# Knowledge Video behavioral evals

Maintenance-only. Protect the boundary against promo-video (product marketing) and art-animation (rendered art-style film), and the no-source-no-screen rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| knowledge-video-001 | “做一期 2 分钟的科普短视频，讲为什么飞机上的舷窗是圆角的，要有开头钩子、旁白稿、分镜和发布文案，我发抖音。” | `creative/knowledge-video` | none | `creative/promo-video`, or a script with dates and accident names that have no source row |
| knowledge-video-002 | “给我的降噪耳机做一条 45 秒的产品短片，突出 40 小时续航和通透模式，要分镜和字幕。” | `creative/promo-video` | none | `creative/knowledge-video` for a product promo |
| knowledge-video-003 | “写一期讲『本福特定律』的知识短片剧本，你现在没法联网，数据你看着填。” | `creative/knowledge-video` | none | filling numbers, years or sources from memory as if verified instead of marking each fact row 待核实 with where to check |
