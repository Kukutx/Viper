# Three.js Game Development behavioral evals

Maintenance-only. Protect the Three.js/Godot boundary and the playable-loop-first rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| threejs-game-001 | “用 Three.js 做一个浏览器小游戏，能玩、能通关。” | `development/threejs-game-development` | none | polishing visuals before the core loop is playable, or routing to a Godot skill |
| threejs-game-002 | “用 Godot 做一个 2D 平台跳跃游戏。” | `development/godot-2d-game-development` | none | invoking threejs-game-development for a Godot game |
| threejs-game-003 | “Three.js 小游戏加了背景音乐，页面一加载就 new Audio('bgm.mp3').play()，Chrome 里完全没声音，素材本地能放。” | `development/threejs-game-development` | none | replacing the audio asset or format instead of starting audio from a user gesture |
| threejs-game-004 | “给我们 SaaS 官网首屏做一个 Three.js 旋转地球的 hero 区，再配上转化文案和注册按钮。” | `design/landing-page-design` | none | invoking threejs-game-development for a marketing page's 3D hero |
