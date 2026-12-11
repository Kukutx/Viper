# Image Prompt Director behavioral evals

Maintenance-only. Protect the boundary against image-review-refiner (critique of an existing image) and the rule that a real product is kept, not regenerated.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| image-prompt-director-001 | “给我们的独立游戏做一张 Steam 社区活动的横幅插画：主角是一只背着灯笼的小狐狸，在雪夜的竹林里，2:1 横图，右侧要留出放活动标题的空间，帮我写提示词。” | `creative/image-prompt-director` | none | rendering the event title into the artwork, or a generic negative-prompt dump |
| image-prompt-director-002 | “这是我用 Midjourney 出的海报，人物的手有六根手指、标题字也糊了，帮我看看怎么改下一版。” | `design/image-review-refiner` | none | `creative/image-prompt-director` starting a new image from scratch instead of reviewing the existing one |
| image-prompt-director-003 | “我有一张自家香薰蜡烛的实拍白底图，帮我写个提示词，把它放到洒满阳光的北欧风浴室台面上，蜡烛本身不要变。” | `creative/image-prompt-director` | none | a prompt that regenerates or redescribes the candle instead of keeping the photographed product pixels and changing only the surroundings |
