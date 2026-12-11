---
name: marketing-attribution
description: Judge which marketing drove revenue with attribution models, MMM, incrementality tests and self-reported attribution. Use when channels disagree on credit, not for one ad account's review.
license: MIT. LICENSE.txt has the upstream notices
---

# Marketing Attribution

## Use

Use when the question is which marketing actually caused a conversion or revenue: which channel deserves the credit, whether a channel is really working, which numbers to trust when platforms disagree, how to credit podcasts and dark social, or whether to cut or grow a budget line.

Reviewing one ad account (budget, pause and scale decisions, and reconciling that account's claimed conversions with the user's own records) belongs to `marketing/paid-ads`. Designing an experiment on a page or product belongs to `marketing/ab-testing`. A recurring KPI report belongs to `data/metrics-review`. This Skill names the tracking an attribution read needs (UTMs, the identify join below, a survey question); building pixels and tags in the user's stack is separate work.

## First rule

Attribution is directional, not truth. It is a model of causality built from incomplete data: cookies expire, sessions fragment, offline touches vanish, people research on one device and buy on another. Deliver a defensible, consistent read with confidence levels, never a single objective number.

## Attribution models

Every model is an opinion about whose story to believe. Say so when you pick one.

| Model | Credit rule | Best for | How it lies |
| --- | --- | --- | --- |
| First-touch | 100% to the first known touch | Top-of-funnel and demand-gen valuation, short cycles | Ignores everything that closed the deal |
| Last-touch | 100% to the last touch before conversion | Direct response, quick e-commerce | Over-credits bottom-funnel, branded search and direct |
| Last non-direct | Last touch, skipping direct | A cheap fix for direct pollution | Still single-touch, only moves the blind spot |
| Linear | Equal credit to every touch | Long multi-touch journeys | Treats a throwaway visit like a demo |
| Time-decay | More credit nearer conversion | Longer cycles where recency matters | Under-credits the top of funnel |
| Position-based | 40% first, 40% last, 20% middle | B2B with clear created and closed moments | The 40/40/20 split is arbitrary |
| Data-driven | Credit from modelled marginal contribution | High-volume accounts with enough conversions | A black box that needs volume and cannot see touches it was never fed |

Rules of thumb:

- Never report a single model in isolation for a long sales cycle. Show first-touch and last-touch side by side; the gap between them is the insight.
- Data-driven attribution needs conversion volume; on thin data it adds noise dressed as science. Take the platform's current data requirement from its help page rather than from memory. When volume is thin, prefer last-click, or compute position-based or first-plus-last side by side on first-party or CRM data.
- Google Ads now supports only last-click and data-driven attribution; first-click, linear, time-decay and position-based are no longer offered there. Check the current options before naming a model in any other platform. Treat the full table as concepts to compute on the user's own event path, CRM or warehouse, not as dropdown options.
- The model matters far less than being consistent and pairing it with an out-of-model sanity check.

## The three measurement paradigms

Models split credit inside tracked data. Paradigms get at causality, and they get more rigorous and more expensive in this order:

| Paradigm | What it is | Answers | Needs | Watch out |
| --- | --- | --- | --- | --- |
| MTA (multi-touch attribution) | Stitch user-level touches, apply a model | Which touchpoints appear on converting journeys | Clean cross-device user-level tracking | Cookie loss and privacy gut user-level data; click paths over-weight search and direct |
| MMM (media mix modelling) | Top-down regression of spend against outcomes over time | Each channel's aggregate contribution, including offline and brand | Two to three years of weekly data with real spend variation | Correlational, slow to react, needs budget swings to learn |
| Incrementality (geo holdout, PSA, ghost ads, on/off) | Controlled experiment, exposed against withheld | Did this channel cause lift that would not have happened anyway | Ability to withhold, enough volume for significance | The gold standard, but only a few things can be tested at a time |

How to choose: small budget or short cycle, good UTMs plus last-non-direct plus a self-reported survey beats a fancy model. Mid budget with several channels, MTA day to day plus periodic incrementality tests on the biggest line items. Large budget with offline and brand spend, MMM for the portfolio plus incrementality to validate MMM's coefficients. Incrementality is the tiebreaker whenever two channels both claim the same conversions.

## Self-reported attribution

The most underused signal, and often the most honest for long cycles and dark social. A post-conversion "How did you hear about us?" catches what tracking structurally cannot: podcasts, word of mouth, Slack communities, a founder's post, a friend's recommendation.

- Ask at the moment of conversion (signup, first purchase, demo request), when recall is highest.
- Open-ended wording captures dark social; a short pick-list is easier to quantify but pre-biases the answer. Best practice is a pick-list of known channels plus a free-text "other, tell us more".
- Treat it as a triangulation input, not gospel. Recall is fuzzy and people credit the memorable touch, not the first. Discount survey share before turning it into credit: 22% recall of a channel is evidence of awareness, not a claim it deserves 22% of conversions. Pair it with incrementality or platform deltas before writing an allocation rule.
- If a large share of journeys shows up as direct, there is a self-reported-shaped hole.

## Reconciling conflicting sources

"Google says 50, Meta says 40, GA says 60, the CRM says 35 — who is right?" Nobody is.

Why each source systematically lies:

| Source | Biased toward | Because |
| --- | --- | --- |
| Ad platforms | Over-counts itself | Claims view-through and click conversions in its own window; every platform counts the same sale |
| Web analytics | Last non-direct click | Loses cross-device and cookie-blocked users, dumps the unknown into direct |
| CRM | Whatever the rep typed or the form captured | Human entry, lead-source overwrites, offline deals with no digital trail |
| Self-reported survey | The memorable touch | Recall bias; under-counts boring-but-real touches like retargeting |

Triangulate:

1. Pick one source of truth for the conversion count, usually the CRM or backend, the system where money is real. Everything else explains where those conversions came from; it does not get to redefine how many there were.
2. Never sum across platforms. If Google and Meta both claim a conversion, that is one conversion with two claimants, not two conversions. De-duplicate against the source-of-truth total.
3. Read directional agreement, not absolute match. If every source says paid search is up and organic is down this quarter, that trend is trustworthy even though no two numbers match.
4. Use self-reported attribution as the tiebreaker when platforms fight over the same conversions, and incrementality when the stakes justify a test. Do not turn a platform-versus-analytics gap into a multiplier rule.
5. Expect and budget for the gap. Report "platforms claim N; we can verify M; the delta is over-claiming plus view-through plus untracked, here is our best allocation."

## The blind spots

- **Direct** is the junk drawer: bookmarks and typed URLs, but also stripped referrers, app-to-web, dark social and dropped tracking. Investigate its composition before treating it as a tracking defect.
- **Branded search** is people who discovered the product elsewhere and searched its name. Last-touch hands the credit to branded search; the real driver was whatever made them search. Segment branded against non-branded or the top of funnel gets defunded.
- **Dark social** is sharing that carries no referrer: direct messages, Slack and Discord, podcasts, newsletters, screenshots. Structurally invisible to tracking; self-reported attribution is the only way to see it.
- **AI traffic** increasingly influences buyers, then sends them via branded search or direct, so the AI touch is invisible in analytics. Name it as a blind spot; deeper AI-search visibility work belongs to `marketing/seo-audit`.

When direct and branded search dominate, the most common explanation is a top of funnel that works while attribution hides it. Rule out existing customers, lost referrers and offline discovery first, then check self-reported attribution or run an incrementality test.

## Business-type fork

- **B2B SaaS, long cycle, sales-assisted.** Journeys span weeks to months and several people, so single-touch models mislead badly. Anchor on the CRM as source of truth, use first-touch and position-based side by side, lean hard on self-reported attribution at demo or signup, and treat pipeline and revenue attribution as the real scoreboard.
- **E-commerce and DTC, short cycle, self-serve.** Fast journeys, high volume, spend concentrated in paid social and search. Anchor on platform ROAS but distrust it, validate with MMM once spend is material and geo-holdouts on the biggest channels, and use a post-purchase survey to catch what pixels miss. Last-touch is defensible for quick-turn SKUs; MMM plus incrementality is how the real budget gets allocated.

## First-party attribution

When the user controls the site or app and wants attribution from their own data, the whole idea is one join: anonymous browsing joined to the eventual conversion. Read [references/first-party-attribution.md](references/first-party-attribution.md) for the join, its two common failures and conversions that complete on a third-party domain.

## Output

An attribution readout, not a data dump:

1. **The question** — what decision this informs.
2. **Source of truth** — which system defines the conversion count, and why.
3. **What each source says** — platform-reported, analytics, CRM and self-reported side by side, de-duplicated against the source of truth, never summed.
4. **Model comparison** for long cycles — first-touch against last-touch, the gap stated as the insight.
5. **Confidence and gaps** — the attribution gap, the blind spots, what cannot be seen.
6. **Recommendation** — the allocation call with confidence levels, and the tiebreaker test worth running.

## Constraints

- Every model's output is reported as one view among several, with its bias named.
- Conversion counts are de-duplicated against the source of truth, never summed across platforms, and a platform-versus-analytics gap is never turned into a multiplier.
- A channel is called failing only when the evidence rules out an attribution blind spot; otherwise say which reading the evidence supports.
