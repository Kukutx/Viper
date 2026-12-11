# Design Review maintenance sources

Maintenance-only. Do not load for normal tasks.

## Policy

- Each row is an official page that was opened and read when the Skill was written or last reviewed. The Skill states only what the page said; anything the page did not confirm is written in the Skill as something to check.
- Laws, platform limits and thresholds change. On review, re-open each page, and change the Skill only where the page changed.

## Source register

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| W3C, Web Content Accessibility Guidelines 2.2 | https://www.w3.org/TR/WCAG22/ | conformance level and thresholds of every criterion in the accessibility table; 2.5.5 is AAA at 44 px and 2.5.8 is AA at 24 px with a spacing exception | 2026-10 |
| W3C WAI, What's new in WCAG 2.2 | https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ | the nine new criteria and their levels (2.4.11 AA, 2.5.7 AA, 2.5.8 AA, 3.2.6 A, 3.3.7 A, 3.3.8 AA; 2.4.12, 2.4.13, 3.3.9 AAA); 4.1.1 Parsing removed; Recommendation of 5 October 2023 | 2026-12 |
| W3C, WCAG 3.0 Working Draft | https://www.w3.org/TR/wcag-3.0/ | WCAG 3 is still a working draft (latest seen March 2026), so conformance stays on WCAG 2.x | 2026-12 |
| jakubkrehel/skills better-colors, better-typography, better-layout, better-motion, better-accessibility | https://github.com/jakubkrehel/skills | craft references: colour ramps and tokens, type scale, layout and responsive structure, motion values, build-side accessibility | 2026-11 |
| anthropics/knowledge-work-plugins design-system, design-handoff | https://github.com/anthropics/knowledge-work-plugins | craft references: design-system audit and documentation, design handoff specs | 2026-11 |

## Adapted material

- [jakubkrehel/skills](https://github.com/jakubkrehel/skills), MIT: the colour, typography, layout, motion and accessibility craft references adapt its better-* skills.
- [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins), Apache-2.0: the design-system and design-handoff references adapt its design skills.

Upstream licenses: Apache-2.0, MIT. The full notices ship in the Skill's `LICENSE.txt`, which is the only copy.
