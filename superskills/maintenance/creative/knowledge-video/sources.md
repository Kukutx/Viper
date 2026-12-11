# Knowledge Video sources

Maintenance-only.

## Source register

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| andyhuo520/vibe-knowledge | https://github.com/andyhuo520/vibe-knowledge | script templates, duration tiers, fact-list format and source tiers, sync rules, style catalog, publish pack, render-stage rules | 2026-10 |
| CAC, 《人工智能生成合成内容标识办法》 and Q&A | https://www.cac.gov.cn/2025-03/14/c_1743654685896173.htm | effective 2025-09-01; Article 10 requires users publishing AI-generated content to declare it and add explicit labels, and bars removing labels | 2026-12 |

Not verified on a primary source: the loudness target in `references/rendering.md` (about −14.5 LUFS, true peak ≤ −1 dBTP) and the narration rate of 5.5–6 characters per second; both come from the upstream and are kept as its working values.

## Upstream inspiration

- [andyhuo520/vibe-knowledge](https://github.com/andyhuo520/vibe-knowledge) (Berryxia), snapshot received 2026-10-30, MIT.
  - Adapted and condensed: the six script templates, duration tiers and complexity scoring, fact-list format and source tiers, narration/visual sync rules, premium checklist, style catalog (one-line descriptions), publish pack, render-stage rules.
  - Changed for this repo: the three confirmation gates became "pick the recommended default and say which", except paid generation and voice consent; the forced default BGM rule, machine-specific paths and campaign-specific publish rules were dropped; a script-package level was added for hosts without the render pipeline.
  - Not included: the render engine, tools, fonts, icon sets, default BGM, default voice, style stills and sample media. Reasons: about 92 MB, unusable on claude.ai web, and the upstream NOTICE.md restricts redistribution of the BGM and demo media separately from the MIT code.

Upstream license: MIT. The full notices ship in the Skill's `LICENSE.txt`, which is the only copy.
