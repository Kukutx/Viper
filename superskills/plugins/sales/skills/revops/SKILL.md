---
name: revops
description: Design revenue operations with lifecycle stages, MQL/SQL definitions, lead scoring, handoff, routing and CRM automation. Use when sales and marketing disagree on leads, not for outreach.
license: MIT. LICENSE.txt has the upstream notices
---

# RevOps

## Use

The revenue system itself: lifecycle stages, MQL and SQL definitions, lead scoring, routing and the marketing-to-sales handoff, pipeline stages, CRM automation, deal-desk rules, or the metrics that show where revenue leaks.

Writing outbound emails belongs to `sales/sales-outreach`. Reviewing the health of an existing pipeline belongs to `sales/sales-pipeline-review`. A marketing plan belongs to `marketing/marketing-plan`. Which marketing drove revenue belongs to `marketing/marketing-attribution`. LTV, CAC and payback arithmetic belongs to `finance/unit-economics`.

## Domain inputs

These change the design; a missing one does not block a first version, but the assumption it forces is written next to the rule it affects:

- **Go-to-market motion**: product-led, sales-led or hybrid. A product-led motion scores product usage; a sales-led one scores fit and buying signals.
- **Average contract value and sales cycle length**, which set how fast a lead must be worked and when a deal desk is worth having.
- **Current stack**: CRM, marketing automation, scheduling, enrichment. Platform-specific steps are given only for the CRM the user names.
- **How leads are handled today**, what works, and the goal: more conversions, faster response, fixing handoff leaks, or a build from scratch.

## Principles

- **One system of record.** A CRM is canonical for every lead and account and everything syncs to it; data kept in several places conflicts.
- **Define before automating.** Stage definitions, scoring criteria and routing rules are agreed in writing by marketing, sales and customer success before any workflow is built, because automating a disputed definition produces disputed results faster. If marketing calls something an MQL that sales will not work, the definition is wrong.
- **Every handoff has an SLA, tracking and an owner**: marketing to sales, SDR to AE, AE to customer success. Each is where leads leak.

## Lead lifecycle

| Stage | Entry criteria | Exit criteria | Owner |
| --- | --- | --- | --- |
| Subscriber | Opts in to content | Provides company info or shows engagement | Marketing |
| Lead | Identified contact with basic info | Meets minimum fit criteria | Marketing |
| MQL | Passes fit plus engagement threshold | Sales accepts or rejects within SLA | Marketing |
| SQL | Sales accepts and qualifies in conversation | Opportunity created or recycled | Sales (SDR/AE) |
| Opportunity | Budget, authority, need and timeline confirmed | Closed-won or closed-lost | Sales (AE) |
| Customer | Closed-won deal | Expands, renews, or churns | Customer success |
| Evangelist | High NPS, referral activity, case study | Ongoing programme participation | Customer success / Marketing |

When the user's CRM already has lifecycle stages, keep its names and map these definitions onto them. Outbound contacts follow their own stages (targeted, in sequence, replied, positive, meeting booked, meeting held, opportunity), with fields for signal, tier, sequence and channel so meetings can be attributed.

**An MQL needs both fit and engagement.** Fit: does this person match the ideal customer profile (company size, industry, role, tech stack)? Engagement: have they shown buying intent (pricing page, demo request, repeated visits)? A perfect-fit company that never engages is not an MQL, and a student downloading every ebook is not one either.

**Handoff SLA**, as a default to adjust to the cycle: the MQL alert reaches the assigned rep at once; the rep makes contact within 4 business hours and accepts or rejects within 48 hours; a rejected MQL goes to recycling nurture with a reason code, so rejections can be counted and the definition corrected.

## Lead scoring

- **Fit (explicit)**: company size, industry, revenue, job title, seniority, department, tech stack, geography.
- **Engagement (implicit)**: page visits, weighted towards pricing, demo and case-study pages; webinar attendance; email engagement; product usage in a product-led motion. Content downloads count for little, because research is not buying intent.
- **Negative**: competitor domains, student or personal addresses, unsubscribes and spam complaints, title mismatches such as intern. A model without negative scoring lets bad leads through.

Building the model:

1. Define ideal-customer attributes and weight them.
2. Find high-intent signals in a cohort with known won and lost outcomes, using only features available at the moment of the qualification decision.
3. Set point values and an MQL threshold. A 100-point scale with a threshold somewhere around 50 to 80 is a common starting shape, not a standard; the holdout decides.
4. Freeze the rule and test it on a later, fully observed holdout against the current routing; report precision, recall, missed wins, false positives and the workload it creates for reps.
5. Pilot with monitoring and a rollback; tune on development cohorts and keep an untouched holdout for each promotion. Recalibrate at least quarterly, because buyer behaviour drifts.

## References

- [references/lead-routing.md](references/lead-routing.md): assigning leads to reps (routing methods, fallbacks, speed rules).
- [references/pipeline-automation-and-metrics.md](references/pipeline-automation-and-metrics.md): pipeline stages and hygiene, CRM automations, deal-desk approvals, data hygiene, RevOps metrics and dashboards.

## Output

Standalone documents the user can implement directly, as the task requires: a **lifecycle stage document** (definitions with entry and exit criteria, owners and SLAs) and a **scoring specification** (fit, engagement and negative attributes with point values, the threshold and the holdout result or the test still to run); routing, pipeline and dashboard outputs are defined in their references.

## Constraints

- A workflow is built only on definitions the teams have agreed in writing; until then the output is the definition document.
- Pipeline and funnel metrics name their source system and period; a rate with neither cannot be compared with anything.
