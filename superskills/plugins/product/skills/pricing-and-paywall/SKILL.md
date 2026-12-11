---
name: pricing-and-paywall
description: Set prices, tiers, free versus paid limits, paywalls, upgrade moments, discounts and price increases. Use when deciding what an app, SaaS or shop charges, not unit economics or cancel flows.
license: MIT
---

# Pricing and Paywall

## Use

The decision is what to charge and where the product asks for money: a first price, plan tiers, what stays free, when the paywall or upgrade prompt appears, a discount or guarantee, an offer that does not convert, a price increase, or a review of a pricing page.

The arithmetic of customer lifetime value, acquisition cost and payback belongs to `finance/unit-economics`. Cancel flows, save offers and failed payments belong to `product/onboarding-and-retention`. The wording on a store listing belongs to `writing/app-store-copy`. Designing a price test and reading its result belongs to `marketing/ab-testing`. A pricing page whose prices are settled but which does not convert belongs to `marketing/conversion-review`.

## Domain inputs and blockers

- **What is sold and to whom**: a consumer app, a tool for teams, a service, physical goods. The rules below lean on software subscriptions; say so when applying them elsewhere.
- **Who bills the customer.** When an app store bills the subscription, price points, trial and offer mechanics, paywall disclosures and what review accepts are set by the store and change yearly, so they come from its current documentation before a price or paywall is final. Billing is decided purchase by purchase, since some storefronts now let an app link to its own web checkout: read [references/store-billing.md](references/store-billing.md) for any app sold through the App Store or Google Play.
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
8. **Models and research**: read [references/offers-and-research.md](references/offers-and-research.md) when choosing a charging model or between a free plan and a trial, or when there are customers to survey on price and tier contents.

**Raising a price**: read [references/price-increase.md](references/price-increase.md) for the signals, rollout order and renewal notices.

## Paywall and upgrade moments

**Value first, then the ask.** A paywall belongs after the user has understood the value and at a real limit, never during onboarding, in the middle of a task, or again and again after being dismissed; every paywall has a visible way to decline. Read [references/paywall.md](references/paywall.md) when designing a paywall or upgrade prompt: triggers, the screen, frequency and what is not acceptable.

## Discounts and offers

- **First establish whether price is what stops the purchase**: when the real obstacle is the effort of switching or of getting started, a discount does not remove it.
- **Discounts.** For subscriptions and services, discount for upgrades, cross-sells and real seasonal windows rather than to win new customers, on the reasoning that customers won by a discount leave sooner. For a shop, a first-order discount is common practice, and whether it pays is decided by the shop's own margin and repeat-purchase data, which the user supplies.
- **Percentage or amount.** Which one reads larger depends on the price. Work out both for the actual price, always show the real amount saved, and treat which one leads as something to test.
- **Scarcity and deadlines are used only when they are real.** A countdown that resets or "three places left" that is not true is a lie.
- **Pre-selecting** the recommended plan is acceptable only when it honestly is the plan most buyers should have.
- **For a course, a service, consulting or a one-off product**, "the copy is weak" often means the offer is weak: the value levers, the six parts of a complete offer, guarantees and bonuses are in [references/offers-and-research.md](references/offers-and-research.md). For a self-serve subscription, look at tiers and the value metric first.

## Pricing page

A person must tell within seconds which plan is theirs and what it costs, and a machine reader must find real plans and prices in the page text; the ten-point review is in [references/offers-and-research.md](references/offers-and-research.md).

## Output

A price recommendation gives packaging, value metric and price points with the reasoning for each, the alternatives used as reference, what is assumed, and the first test to run. The paywall, offer-review and price-increase outputs are defined in their references.

## Constraints

- Conversion and uplift figures here are defaults that the user's data replaces; none is quoted as a benchmark.
- Renewal terms sit beside the price where the buyer decides. Beyond the ethics, consumer-protection rules on pricing claims and automatic renewal differ by country and are confirmed for the user's market.
- Tax treatment of prices (inclusive or exclusive, by country) is outside this Skill; flag it for the user's accountant.
