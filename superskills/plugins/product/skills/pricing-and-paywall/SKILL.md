---
name: pricing-and-paywall
description: Set prices, tiers, free versus paid limits, paywalls, upgrade moments, discounts and price increases. Use when deciding what an app, SaaS or shop charges, not unit economics or cancel flows.
license: MIT
---

# Pricing and Paywall

## Use

Use when the decision is what to charge and where the product asks for money: a first price, plan tiers, what stays free, when the paywall or upgrade prompt appears, a discount or guarantee, an offer that does not convert, a price increase, or a review of a pricing page.

The arithmetic of customer lifetime value, acquisition cost and payback belongs to `finance/unit-economics`. Cancel flows, save offers and failed payments belong to `product/onboarding-and-retention`. The wording on a store listing belongs to `writing/app-store-copy`. Designing a price test and reading its result belongs to `marketing/ab-testing`.

## Domain inputs and blockers

- **What is sold and to whom**: a consumer app, a tool for teams, a service, physical goods. The rules below lean on software subscriptions; say so when applying them elsewhere.
- **Who bills the customer.** When an app store bills the subscription, price points, trial and offer mechanics, what a paywall must disclose and what review accepts are set by the store; take them from the store's current documentation before finalising a price or a paywall. Billing is decided purchase by purchase, since some storefronts now let an app link to the user's own web checkout; where to check that, and how stores handle price increases, is in [references/store-billing.md](references/store-billing.md).
- **The alternatives a buyer would use instead** and what they cost, including doing nothing.
- **Current numbers, if any**: price, conversion from free to paid, revenue per user, churn. Without them the output is a first price to learn from and the test that would improve it, labelled as such.
- **For a paywall**: the action after which users understand the product's value, and the points where they hit a real limit.

## Setting the price

1. **Three separate decisions**: packaging (what each plan contains), the value metric (what the customer is charged by) and the price point. A problem in one is not fixed by moving another.
2. **The price sits between the next-best alternative and the value the buyer perceives.** Cost is only the floor; a competitor's price is one data point, not the target.
3. **A first price is a price to learn from.** With no data, start from an order of magnitude and adjust quickly. As starting magnitudes per month for software: around 10 for an individual, around 100 for a small team, around 1,000 for something a mid-sized business depends on.
4. **The very low price is a trap.** It produces traction that is not real, the cheapest customers churn and complain the most, and raising a price several-fold later is very hard.
5. **Test of a value metric**: does the customer get more value as they use more of it? A good metric is also easy to understand, grows with the customer and is hard to game.
6. **Good, better, best.** The middle plan is the one to recommend and the anchor; the top plan at roughly two to three times the middle is a working default. The annual discount is set from the user's own cash needs and renewal data; published ranges differ widely and none is a rule.
7. **Price framing**: an ending in .99 signals value, a round number signals quality; a price restated per day makes a monthly figure smaller. Use each only where the signal is the one wanted.
8. **Research**, when there are customers to ask: the four price-sensitivity questions and how to read their curves, and how to find which features belong in which tier, are in [references/offers-and-research.md](references/offers-and-research.md), together with the charging models and when a free plan or a trial fits.

**Raising a price.** Signals that the price is too low, as working signals and not thresholds: competitors raised theirs, prospects accept without hesitation, an unusually high share of trials convert (above roughly 40%, as a rough mark), churn is very low (under 3% a month), customers say it is cheap. Order: test the new price on new customers first; move existing customers in batches of 5 to 10%; announce months ahead and give existing customers a concession. For automatic renewals a formal notice may also be due in a fixed window (California, for example, requires it 7 to 30 days before a fee change takes effect), so an early announcement does not replace it. Store-billed subscribers move on the store's terms, and some are cancelled if they do not consent ([references/store-billing.md](references/store-billing.md)). Whether long-standing customers keep the old price for good or for a set period is the user's choice, made from their costs and contracts and then kept.

## Paywall and upgrade moments

**Value first, then the ask.** A paywall belongs after the user has understood the value and at a real limit. It does not appear during onboarding, in the middle of a task, or again and again after being dismissed.

| Trigger | What it must contain |
| --- | --- |
| Locked feature | Why it is paid, a preview of it, and a way to carry on free |
| Usage limit | A warning before the limit; never a sudden block |
| Trial ending | Reminders at 7, 3 and 1 days, a summary of the value already received, and what happens at expiry |
| Time-based prompt | A light reminder that is easy to close |

A paywall screen has: a headline about what the user gains, the value shown, a plan comparison with the current plan marked, clear monthly and annual prices, proof from real users, a specific call to action and a visible "not now".

Frequency: a cap per session, and a cool-off after a dismissal; start with days rather than hours and treat the length as something to test. Watch for signs of annoyance alongside the conversion figures: how often it is shown, clicks to upgrade, completed purchases, revenue per user, and churn after upgrading.

Not acceptable: a hidden close button, a confusing plan choice, wording that shames the user for declining, asking before any value was delivered, blocking a critical flow.

## Discounts and offers

- **Before touching the price, establish whether price is what stops the purchase**: when the real obstacle is the effort of switching or of getting started, a discount does not remove it.
- **Discounts.** For subscriptions and services, discount for upgrades, cross-sells and real seasonal windows rather than to win new customers, on the reasoning that customers won by a discount leave sooner. For a shop, a first-order discount is common practice, and whether it pays is decided by the shop's own margin and repeat-purchase data, which the user supplies.
- **Percentage or amount.** Which one reads larger depends on the price. Work out both for the actual price, always show the real amount saved, and treat which one leads as something to test.
- **Scarcity and deadlines are used only when they are real.** A countdown that resets or "three places left" that is not true is a lie.
- **Pre-selecting** the recommended plan is acceptable only when it honestly is the plan most buyers should have.
- **For a course, a service, consulting or a one-off product**, "the copy is weak" often means the offer is weak. The value levers, the six parts of a complete offer, guarantees and bonuses are in [references/offers-and-research.md](references/offers-and-research.md). For a self-serve subscription, look at tiers and the value metric first.

## Pricing page

A person must be able to tell within seconds which plan is theirs and what it costs, and a machine reader must find real plans and prices in the page text. The ten-point review is in [references/offers-and-research.md](references/offers-and-research.md).

## Output

- **Price recommendation**: packaging, value metric and price points with the reasoning for each, the alternatives used as reference, what is assumed, and the first test to run.
- **Paywall design**: for each trigger, when it fires, the screen's components with draft text, frequency and cool-off, and what to measure.
- **Offer review**: the six parts as they stand, the four lever scores, the one change to make first and how to tell whether it worked.
- **Price increase plan**: the signals found, the new price, the rollout order with dates, and the notice to existing customers.

## Constraints

- Store price points, trial mechanics and paywall disclosure rules come from the store's current documentation, and the store rules named here are confirmed there before use, because they change every year.
- Conversion and uplift figures here are defaults that the user's data replaces; none is quoted as a benchmark.
- Renewal terms sit beside the price where the buyer decides, and every paywall has a visible way to decline. Beyond the ethics, consumer-protection rules on pricing claims and automatic renewal differ by country and are confirmed for the user's market.
- Tax treatment of prices (inclusive or exclusive, by country) is outside this Skill; flag it for the user's accountant.
