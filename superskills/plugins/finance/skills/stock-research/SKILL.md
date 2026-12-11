---
name: stock-research
description: Research one listed company, its business and moat, earnings results and previews against consensus, guidance and a falsifiable thesis. Use for 财报分析 or a stock thesis, not for screening.
license: MIT
---

# Stock Research

## Use

Use for work on a single listed company: understanding the business, reading a period's results, preparing for an upcoming report, updating estimates after news, or writing down and maintaining the reasons for holding it.

What the company is worth belongs to `finance/company-valuation`. Comparing an industry or finding candidates belongs to `finance/sector-and-stock-screening`. A one-page profile of a company for a particular reader belongs to `finance/company-tear-sheet`. A general fact check with no investment question belongs to `research/research-brief`.

The output informs the user's own decision: the reasoning and what would change it, with no rating, no price target presented as a forecast and no instruction to buy or sell. It says that it is not investment advice.

## Domain inputs and blockers

Results, guidance, consensus, dates and prices are current facts: each comes from a document the user supplies or a source opened in this session, with its date, never from memory. In order of authority: audited filings, the earnings release and call, the company's presentations, broker research, industry reports, news.

Before analysing a period:

- Write down today's date and confirm the release is the latest one. Check the company's reporting cadence on its investor page, since it may be quarterly or half-yearly (in May 2026 the SEC proposed letting US companies replace quarterly reports with semiannual ones). A release older than one reporting interval is probably the wrong period.
- The label of a period follows the company's fiscal calendar; copy it from the title of the results call instead of deriving it from the date.
- Check that the release, the filing and the call transcript all belong to the same period.
- Check the basis of headline measures. For annual periods beginning on or after 1 January 2027, IFRS reporters present a defined operating profit subtotal and disclose their own management-defined performance measures (IFRS 18); an operating profit or adjusted figure from before adoption may not compare with one after it.
- Consensus is the figure from **before** the release, with its source and as-of date. Without it, say that the result cannot be judged against expectations rather than estimating what consensus was. Note how many analysts stand behind it and how far apart they are: a wide spread means the average deserves less weight.

## Task routing

- Understanding the business, its moat, market, management and risks: read [references/business-review.md](references/business-review.md).
- Preparing for an upcoming release: read [references/earnings-preview.md](references/earnings-preview.md).
- Reading a release that is out, updating estimates and keeping the thesis: the sections below.

## Reading results

1. Lead with the verdict — beat, in line or miss — and the size of the gap in money and percent.
2. For every beat or miss answer: what caused it, whether it is one-off or will persist, and what it does to the thesis. A miss is separated into company-specific and industry-wide.
3. Break revenue down by segment, region or product and name what over- and under-performed. Explain margin movements by price, mix, cost and scale.
4. Guidance: new against old, and new against consensus. Weigh it by management's record of guiding conservatively or aggressively. If none was given, say so.
5. From the call: tone, the themes management pushed, what analysts kept asking about, anything unexpected.
6. A quotation from management is copied word for word; when the exact words cannot be found it becomes a paraphrase without quotation marks, and sentences from different places stay separate.
7. When the same period a year earlier is missing, growth is "not available", not an estimate.
8. Ratios state their period: the last twelve months is the sum of the latest reported periods that cover twelve months (four quarters or two halves), and the next twelve months is the sum of consensus for the periods ahead, not a single fiscal-year figure. Each company in a comparison uses its own latest twelve reported months, and returns compared across companies share exactly the same start and end dates. A multi-step calculation is written out and each step checked before it feeds the next.
9. Estimates are revised from the reported actuals forward, each change written as old → new with its reason, stating whether figures are reported or adjusted and what one-off items and share count changes were involved. Separate the signal from a noisy quarter before changing a long-term assumption.

## Thesis

- One or two sentences, three to five pillars, the risks that would break it, the catalysts with dates, and the condition under which the user would exit.
- A thesis must be falsifiable. If nothing could disprove it, it is not a thesis.
- Contrary evidence is tracked as strictly as supporting evidence. Each new fact is logged with date, what it was, which pillar it strengthens or weakens, and the resulting confidence.
- Review at least once per reporting period. A chat keeps nothing between sessions, so the user brings the thesis text back.

Catalysts fall into four kinds: financial (results, investor days, refinancing), corporate (launches, regulatory decisions, contract renewals, lock-up expiries), industry (conferences, data releases, rulings) and macro. Dates move; every date is confirmed on the company's investor page before it is relied on.

## Output

Numbers first: "revenue rose 15% to 1.2bn", not "strong growth". Only what is new; no company description in a results note. Every figure with its source and date, matching the filing exactly, with A for actual and E for estimated years.

## Constraints

- Short ideas need a higher bar of evidence, since timing is harder and losses are not capped; say so when the user is considering one.
- This is research support, not investment advice.
