---
description: pixel-art-scenes closes a simulation's loop without colour blending and checks the seam on the delivered GIF
runs: 2
max_turns: 6
allowed_tools: [Skill]
---

我有个像素风的小场景，几个小人在沙地上扔球，是用物理模拟一步步算出来的，不是固定动画。现在录成 4 秒的 GIF（8 fps，32 帧，256 色）放在 README 里，每次播完跳回开头时小人和球会瞬移，很难看。模拟没法改成周期函数。怎么让它循环起来不跳？我打算最后几帧和开头几帧做个透明度渐变，行不行？给我具体做法，还有怎么确认真的改好了。
