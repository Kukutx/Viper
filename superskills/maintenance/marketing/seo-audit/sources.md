# SEO Audit maintenance sources

Maintenance-only. Do not load for normal tasks.

## Policy

- Each row is an official page that was opened and read when the Skill was written or last reviewed. The Skill states only what the page said; anything the page did not confirm is written in the Skill as something to check.
- Laws, platform limits and thresholds change. On review, re-open each page, and change the Skill only where the page changed.

## Source register

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| web.dev, Web Vitals | https://web.dev/articles/vitals | Core Web Vitals thresholds and the 75th-percentile rule; INP replaced FID | 2026-10 |
| Google Search Central, documentation updates | https://developers.google.com/search/updates | How-to rich results removed in 2023; FAQ rich results no longer shown from 7 May 2026, documentation removed 15 June 2026; other retired types (2025–2026) | 2026-12 |
| Google Search Central, structured data search gallery | https://developers.google.com/search/docs/appearance/structured-data/search-gallery | which structured data types have a search feature | 2026-10 |
| Google Search Central, AI features and your website | https://developers.google.com/search/docs/appearance/ai-features | no special files or markup are required for AI features; the page must be indexed and snippet-eligible | 2026-10 |
| Google Search Central, title links | https://developers.google.com/search/docs/appearance/title-link | no length limit on the title element; truncation depends on the device | 2026-10 |
| Google Search Central, snippets | https://developers.google.com/search/docs/appearance/snippet | no length limit on the meta description; it is not always used | 2026-10 |
| Google Search Central, localized versions | https://developers.google.com/search/docs/specialty/international/localized-versions | hreflang rules: self-reference, reciprocity, codes, x-default | 2026-10 |
| Google Search Central, locale-adaptive pages | https://developers.google.com/search/docs/specialty/international/locale-adaptive-pages | why content must not be negotiated by IP or Accept-Language | 2026-10 |
| Google Search Central, common crawlers | https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers | Google-Extended controls model training and does not affect Search | 2026-10 |
| Google Search Central, spam policies | https://developers.google.com/search/docs/essentials/spam-policies | scaled content abuse, cloaking, hidden text, keyword stuffing, doorway pages, back button hijacking | 2026-12 |
| coreyhaines31/marketingskills programmatic-seo, link-building | https://github.com/coreyhaines31/marketingskills | references: programmatic SEO playbooks and quality checks, link-building tactics and paid-link compliance | 2026-12 |

## Adapted material

- [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills), MIT: the programmatic-SEO and link-building references adapt its skills; the paid-links rule is restated.

Upstream licenses: MIT. The full notices ship in the Skill's `LICENSE.txt`, which is the only copy.

Reviewed 2026-12 (marketingskills): taken, back button hijacking, checked on Google's spam policy page. Not taken: letting the user buy followed links with a site checklist (Google names paid followed links as link spam, and the current rule stays).
