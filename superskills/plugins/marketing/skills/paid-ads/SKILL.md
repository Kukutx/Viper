---
name: paid-ads
description: Plan and review Google, Meta or TikTok ad campaigns, judge spend, cost per result and ROAS, and check claimed conversions. Use for ad accounts, not ad copy or cross-channel attribution.
license: MIT. LICENSE.txt has the upstream notices
---

# Paid Ads

## Use

Use for "are my ads working", "should I pause this campaign", "can I raise the budget", planning a first campaign, retargeting, and "the ad platform says 50 sales, analytics says 30, which is right".

Writing the ad text and concepts belongs to `writing/marketing-copy`. Which marketing deserves credit across channels belongs to `marketing/marketing-attribution`. A recurring report across all business metrics belongs to `data/metrics-review`. The page the ads lead to belongs to `marketing/conversion-review`, and the wider channel plan to `marketing/marketing-plan`.

## Domain inputs and blockers

- **For a review**: an export of the last 30 days by campaign (90 days for a trend question), with spend, results, cost per result and frequency. For the real return, the leads and sales recorded in the user's own system for the same period.
- There is no access to the ad account: work from pasted exports, and the user carries out every change in the ad manager.
- **No conversion tracking means no verdict.** Say plainly that nobody can tell what these ads produced, compare cost per click only, and put "install tracking" ahead of any budget change.
- Reading an export: "Results" can mean a different event in each campaign. Check the result-type column; if it is absent, say the rows are not comparable and do not add them. Currency strings are converted to numbers first. A missing conversion column is named with the export setting that adds it.

## Budget, targeting and structure

- **Raise** only when cost is stable or improving, frequency is below the warning line and there are 30 days of history. Step by about 20% and wait three to five days between steps on social platforms; on search, move a bid target by 10–15% and wait one to two weeks. If cost per result rises to one and a half times the target after a raise, cut back by 20–30% and let it settle before trying again. Larger jumps are reported to restart the learning phase; treat that as a hypothesis to check against the platform's current guidance.
- **Lower** when cost per result is 40% or more worse than the account's average, or frequency is in the severe band for its audience with a falling click rate.
- Pausing the only working campaign is never proposed without saying that it is the only one, and that a restart will perform worse for some days. A producing ad is not paused until its replacement is ready.
- Keep most of the budget, 70% to 80% as a default, on what is proven and the rest on tests with their own protected budget.
- **Scale against payback, not a lifetime-value ratio.** Payback in months = acquisition cost ÷ monthly gross profit per customer, worked out per plan, since a blended average hides that a cheap plan may never pay for its ads. Divide by the annual retention rate to allow for customers who leave. As a working gate, paid acquisition is for plans that pay back within about a year; cheaper plans are acquired organically. Recompute monthly, because acquisition cost rises with volume, and watch net cash, not the return of a single campaign.
- **Return uses the revenue the ads can reach.** Dividing whole-company revenue by ad spend inflates the figure many times over; state both numbers used. A return an order of magnitude better than plausible means the denominator is wrong.
- **Targeting.** Narrow the geography to where the business can actually serve. Exclude existing customers unless the campaign is an upsell, recent converters, visits of a few seconds, staff, and irrelevant pages such as careers or support. When frequency passes 4, a falling click rate means the creative is worn out and gets refreshed; a steady click rate means the audience is saturated and gets widened. Stacking narrow interest filters does not rescue weak creative; several creatives aimed at different segments with broad targeting usually does better.

## Depth by task

- Before any verdict (pause, raise, winning creative, trend), minimum data and status against the account's trailing 90-day average: [references/data-readiness.md](references/data-readiness.md).
- An account audit, a keyword, ad or campaign with zero conversions, a search-terms report, or a statement a client will see: [references/reading-ad-data.md](references/reading-ad-data.md).
- Which creative to keep, refresh or retire, creative tests, grounded batches: [references/ad-creative.md](references/ad-creative.md).
- Planning a campaign or retargeting, tracking and UTM setup, the check before a new ad goes live: [references/campaign-plan.md](references/campaign-plan.md).
- Platform conversions that disagree with analytics or the user's records: [references/reconciling-conversions.md](references/reconciling-conversions.md).
- Selling through leads and sales calls, search campaigns (brand and non-brand, structure, bidding, negatives), fatigue thresholds by campaign type, incrementality tests: [references/b2b-search-and-measurement.md](references/b2b-search-and-measurement.md).

Single-author claims about platform behaviour (static images beat produced video, the algorithm rewards a large volume of fresh creative, a given share of effort belongs to creative over targeting, automated bidding should wait for about 50 conversions) are hypotheses to test in the account, not rules.

## Output

- **Account read**: one line for the account and one per campaign (spend, results, cost per result, frequency, status), then a one-sentence summary.
- **Change proposals**, one at a time: current state and what changes (by name), why (the number), the effect in money per month, what is given up (pausing saves the spend and also loses its leads), what to watch after a week, and whether it can be undone. A percentage never stands alone.

## Constraints

- Below the minimum data there is no verdict and usually no change, and "no verdict" is never presented as bad performance.
- Do not state a platform's policy, attribution setting or learning-phase rule as current fact; point to the platform's own page.
- Prices, guarantees and credentials in an ad are the advertiser's legal responsibility, and platforms restrict claims about health, personal attributes and before-and-after images; flag these for the user to check.
- A figure produced here is for managing the ads, not a financial statement.
