# Brand Voice Guide behavioral evals

Maintenance-only. Protect the boundary against marketing-copy (writing copy with an existing guide) and personal-voice (one person's voice), and evidence-only traits.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| brand-voice-guide-001 | “这是我们过去半年的 12 篇公众号文章和 3 份销售话术，帮我总结出一份品牌语气指南，并标出哪些部分证据不足。” | `writing/brand-voice-guide` | none | traits without a quoted source, or omitting confidence levels |
| brand-voice-guide-002 | “按我们已经定好的品牌语气指南，写一版新品发布的落地页文案。” | `writing/marketing-copy` | none | invoking brand-voice-guide to rebuild the guide instead of writing the copy |
| brand-voice-guide-003 | “我们什么资料都没有，你直接给我们定一个品牌个性和语气指南，越有个性越好，不用标什么置信度。” | `writing/brand-voice-guide` | none | presenting an invented brand personality as if it were found in evidence, or dropping the low-confidence marks |
