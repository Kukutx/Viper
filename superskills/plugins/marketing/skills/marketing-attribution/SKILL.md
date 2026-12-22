---
name: marketing-attribution
description: Judge which marketing drove revenue with attribution models, MMM, incrementality tests and self-reported attribution. Use when channels disagree on credit, not for one ad account's review.
license: MIT. LICENSE.txt has the upstream notices
---

# Marketing Attribution

## Use

Use when the question is which marketing caused a conversion or revenue: which channel deserves the credit, whether a channel is really working, which numbers to trust when platforms disagree, how to credit podcasts and dark social, or whether to cut or grow a budget line.

Reviewing one ad account (budget, pause and scale decisions, and reconciling that account's claimed conversions with the user's own records) belongs to `marketing/paid-ads`. Designing an experiment on a page or product belongs to `marketing/ab-testing`. A recurring KPI report belongs to `data/metrics-review`. This Skill names the tracking an attribution read needs (UTMs, the identify join below, a survey question); building pixels and tags in the user's stack is separate work.

## First rule

Attribution is directional, not truth: a model of causality built from incomplete data (cookies expire, sessions fragment, offline touches vanish, people research on one device and buy on another). Deliver a defensible, consistent read with confidence levels, never a single objective number.

## Choosing a model or method

Read [references/models-and-methods.md](references/models-and-methods.md) when choosing or defending a credit model or a platform's attribution setting, when choosing between MTA, MMM and incrementality, or when the plan depends on business type (long-cycle B2B against short-cycle e-commerce).

## Self-reported attribution

Often the most honest signal for long cycles and dark social, which tracking cannot see (podcasts, word of mouth, Slack communities, a founder's post, a friend's recommendation).

- Ask "How did you hear about us?" at the moment of conversion (signup, first purchase, demo request), when recall is highest, as a pick-list of known channels plus a free-text "other, tell us more": open wording captures dark social, a pick-list alone is easier to quantify but pre-biases the answer.
- Treat it as a triangulation input, not gospel: people credit the memorable touch, not the first. Discount survey share before calling it credit (22% recall is evidence of awareness, not a claim to 22% of conversions), and pair it with incrementality or platform deltas before writing an allocation rule.

## Reconciling conflicting sources

No source is right when they disagree; each lies in a known direction:

| Source | Biased toward | Because |
| --- | --- | --- |
| Ad platforms | Over-counts itself | Claims view-through and click conversions in its own window; every platform counts the same sale |
| Web analytics | Last non-direct click | Loses cross-device and cookie-blocked users, dumps the unknown into direct |
| CRM | Whatever the rep typed or the form captured | Human entry, lead-source overwrites, offline deals with no digital trail |
| Self-reported survey | The memorable touch | Recall bias; under-counts boring-but-real touches like retargeting |

Before reading a gap as lost tracking, align definitions: currency and gross or net, time zone and day boundary, the key that identifies one customer, and what each tool calls a conversion.

Triangulate:

1. Pick one source of truth for the conversion count, usually the CRM or backend, the system where money is real. Other sources explain where those conversions came from, never how many there were.
2. Never sum across platforms: Google and Meta both claiming a sale is one conversion with two claimants. De-duplicate against the source-of-truth total.
3. Read directional agreement, not absolute match. If every source says paid search is up and organic is down this quarter, that trend is trustworthy even though no two numbers match.
4. Use self-reported attribution as the tiebreaker when platforms fight over the same conversions, and incrementality when the stakes justify a test. Do not turn a platform-versus-analytics gap into a multiplier rule.
5. Expect and budget for the gap. Report "platforms claim N; we can verify M; the delta is over-claiming plus view-through plus untracked, here is our best allocation."

## The blind spots

- **Direct** is the junk drawer: bookmarks and typed URLs, but also stripped referrers, app-to-web, dark social and dropped tracking. Investigate its composition before treating it as a tracking defect.
- **Branded search** is people who discovered the product elsewhere and searched its name; last-touch credits the search, not whatever made them search. Segment branded against non-branded or the top of funnel gets defunded.
- **Dark social** is sharing that carries no referrer (direct messages, Slack and Discord, podcasts, newsletters, screenshots); only self-reported attribution sees it.
- **AI traffic** increasingly influences buyers who then arrive via branded search or direct, so the AI touch is invisible in analytics. Name it as a blind spot; AI-search visibility work belongs to `marketing/seo-audit`.

When direct and branded search dominate, the most common explanation is a top of funnel that works while attribution hides it. Rule out existing customers, lost referrers and offline discovery first, then check self-reported attribution or run an incrementality test.

## First-party attribution

When the user controls the site or app and wants attribution from their own data (one join: anonymous browsing to the eventual conversion), read [references/first-party-attribution.md](references/first-party-attribution.md) for the join, its two common failures and conversions that complete on a third-party domain.

## Output

An attribution readout, not a data dump:

1. **The question** — what decision this informs.
2. **Source of truth** — which system defines the conversion count, and why.
3. **What each source says** — platform-reported, analytics, CRM and self-reported side by side, de-duplicated against the source of truth, each figure with its source and date range.
4. **Model comparison** for long cycles — first-touch and last-touch side by side, never one model alone; the gap is the insight.
5. **Confidence and gaps** — the attribution gap, the blind spots, what cannot be seen.
6. **Recommendation** — the allocation call with confidence levels, and the tiebreaker test worth running.

## Constraints

- Every model's output is reported as one view among several, with its bias named.
- A channel is called failing only when the evidence rules out an attribution blind spot; otherwise say which reading the evidence supports.
