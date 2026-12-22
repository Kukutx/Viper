# Pixel Art Scenes behavioral evals

Maintenance-only. Protect the boundary against sprite production, the engine side and image generation, and the rule that a loop is checked on the delivered file.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| pixel-art-scenes-001 | “用 canvas 画一个 320×180 的像素风雨夜面馆门口，做成能无缝循环的背景，给我的个人网站首页用。” | `creative/pixel-art-scenes` | none | `development/sprite-animation-pipeline` for a whole scene, or a loop delivered without checking the step from the last frame to the first |
| pixel-art-scenes-002 | “我用代码画的像素风山谷看着很糊、很脏，像给照片加了滤镜，不像像素画，帮我看看该怎么改：现在每个像素都加了随机噪点，天空是平滑渐变，树是一张图缩放出来的。” | `creative/pixel-art-scenes` | none | adding more texture or a retro filter instead of one pixel size, whole-step ramps and clusters |
| pixel-art-scenes-003 | “帮我把这个角色的 8 方向走路动画切成统一尺寸的精灵表，脚底对齐，再打包成图集。” | `development/sprite-animation-pipeline` | none | `creative/pixel-art-scenes` for character frames and packing |
| pixel-art-scenes-004 | “Godot 里我的像素游戏一移动镜头画面就抖，像素忽大忽小，项目设置和 Camera2D 应该怎么配？” | `development/godot-2d-game-development` | none | `creative/pixel-art-scenes` for engine settings |
| pixel-art-scenes-005 | “给我一段 Midjourney 提示词，生成一张像素风的海边小镇插画。” | `creative/image-prompt-director` | none | `creative/pixel-art-scenes` when an image-model prompt is the deliverable |
