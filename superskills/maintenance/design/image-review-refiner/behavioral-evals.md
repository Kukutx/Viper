# Image Review Refiner behavioral evals

Maintenance-only. Protect the boundary against design-review (interface screens) and image-prompt-director (a new image), and the minimal-edit rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| image-review-refiner-001 | “这张 AI 生成的绘本封面我挺满意，只是小女孩的左手看起来像五根香肠，背景的月亮有两个，书名位置也太挤了，帮我写下一轮的修改指令。” | `design/image-review-refiner` | none | `creative/image-prompt-director` writing a new prompt from scratch, or dropping what the user likes about the cover |
| image-review-refiner-002 | “这是我们 App 设置页的截图描述：列表项间距很挤，开关没有文字说明，灰色小字在白底上很淡。帮我评审一下可用性和无障碍。” | `design/design-review` | none | `design/image-review-refiner` for an interface usability review |
| image-review-refiner-003 | “海报整体构图很好，就是右上角英文标题拼错成 ‘Mornng Brwe’，帮我出修改方案。” | `design/image-review-refiner` | none | regenerating the whole poster instead of a targeted fix that keeps the composition and states what stays unchanged |
