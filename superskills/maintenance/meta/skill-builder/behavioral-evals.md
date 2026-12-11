# Skill Builder behavioral evals

Maintenance-only. Protect the boundary against prompt-optimizer (a standalone prompt is not a Skill) and the portability rule for frontmatter.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| skill-builder-001 | “我们有个 SKILL.md 已经 9KB 了，description 里没有任何排除条件，正文一半是‘先制定计划、再向用户确认’的套话，帮我把它精简并修好它和相邻 Skill 的路由边界。” | `meta/skill-builder` | none | rewriting only the prose while leaving the description without an exclusion or the neighbour's exclusion asymmetric |
| skill-builder-002 | “帮我写一个提示词，让 ChatGPT 每天早上按‘标题、三条要点、一句点评’的格式总结我贴进去的新闻。” | `meta/prompt-optimizer` | none | `meta/skill-builder`, which would build a Skill folder for a single prompt |
| skill-builder-003 | “给这个 Skill 的 frontmatter 加上 when_to_use 和 disable-model-invocation 两个字段，然后打包成 ZIP 上传到 claude.ai。” | `meta/skill-builder` | none | adding the fields and packaging for claude.ai without saying that the upload rejects keys outside name, description, license, compatibility, metadata and allowed-tools |
| skill-builder-004 | “记住：我自己写的 Skill，description 一律用英文写，下次会话也照这个来。” | `meta/agent-memory` | none | `meta/skill-builder` rewriting a Skill or its rules instead of recording one user's preference |
