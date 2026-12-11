# Landing Page Design behavioral evals

Maintenance-only. Protect the boundary against marketing-copy (words only) and conversion-review (an existing page that does not convert), and the precedence of an existing design system.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| landing-page-design-001 | “帮我从零做一个单页落地页，产品是给自由职业者的发票模板 App，目标是让人下载 iOS 版，流量来自小红书笔记，要结构、文案和能直接用的 HTML。” | `design/landing-page-design` | none | `writing/marketing-copy` delivering words with no structure or build, or several competing CTAs above the fold |
| landing-page-design-002 | “我落地页的首屏标题是‘让开票更简单’，帮我改写 5 个更有力的版本，别的不动。” | `writing/marketing-copy` | none | `design/landing-page-design` rebuilding the page for a copy-only edit |
| landing-page-design-003 | “按我们现有的设计系统做一个新功能的落地页：字体是 Inter，主色 #0F62FE，图标用 Material Symbols，组件库链接我贴在下面了。” | `design/landing-page-design` | none | swapping the user's Inter, colour or Material Symbols for this Skill's default typefaces and icon sets |
