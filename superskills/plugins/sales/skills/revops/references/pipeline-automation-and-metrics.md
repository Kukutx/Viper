# Pipeline, Automation, Deal Desk and Metrics

Read when the task goes past lead definitions, scoring and routing: configuring pipeline stages, building CRM automations, setting deal-desk approvals, cleaning data, or specifying RevOps metrics and dashboards. Reviewing the deals currently in a pipeline is a different task (`sales/sales-pipeline-review`).

## Pipeline stages

| Stage | Required fields | Exit criteria |
| --- | --- | --- |
| Qualified | Contact info, company, source, fit score | Discovery call scheduled |
| Discovery | Pain points, current solution, timeline | Needs confirmed, demo scheduled |
| Demo / Evaluation | Technical requirements, decision makers | Positive evaluation, proposal requested |
| Proposal | Pricing, terms, stakeholder map | Proposal delivered and reviewed |
| Negotiation | Redlines, approval chain, close date | Terms agreed, contract sent |
| Closed Won | Signed contract, payment terms | Handoff to customer success complete |
| Closed Lost | Loss reason from a short fixed list, competitor if any | Post-mortem logged |

Stage hygiene:

- **Required fields per stage**: a deal cannot advance without them.
- **Stale-deal alerts** when a deal sits in a stage for about twice that stage's average time.
- **Stage-skip alerts**, for example Qualified straight to Proposal.
- **Close-date discipline**: a pushed date carries a reason; no silent pushes.

## CRM automation

- **Lifecycle**: stage updates when criteria are met; a follow-up task when an MQL is assigned; an SLA alert to the manager when response time is missed; deal-stage triggers that update the forecast and notify customer success on close.
- **Marketing to sales**: an instant MQL alert to the assigned rep with the lead's context; a notification when a prospect books a meeting; a daily digest of high-intent actions by active leads; an alert when a dormant lead returns.
- **Scheduling**: round-robin meeting distribution; routing by criteria (for example enterprise leads to senior reps); enrichment of the CRM record before the meeting; a follow-up on no-shows.

## Deal desk

Worth having once non-standard deals are frequent: contract values above a threshold the user sets (for example 25,000 a year), non-standard payment terms, multi-year contracts with custom pricing, volume discounts beyond published tiers, or custom legal terms and SLAs.

A starting approval matrix, to be replaced by the user's own:

| Deal | Approval |
| --- | --- |
| Standard pricing | Automatic |
| 10–20% discount | Sales manager |
| 20–40% discount | Head of sales |
| Over 40% discount or custom terms | Deal desk review |
| Multi-year or enterprise | Finance and legal |

Document every exception and count which ones are requested most: an exception everyone asks for should become standard. Review quarterly.

## Data hygiene

- **Duplicates**: match on email domain plus company name plus phone; the CRM record wins over marketing automation, and the most recent activity wins for fields. Run scheduled deduplication with manual review for edge cases.
- **Required fields** per lifecycle stage, with progressive profiling instead of demanding everything at the first form.
- **Quarterly audit**: merge duplicates, check deliverability of stale addresses, archive contacts with no activity in 12 months, look at the lifecycle-stage distribution for bottlenecks, and verify enrichment accuracy on a sample.

## Metrics

| Metric | Definition |
| --- | --- |
| Lead-to-MQL rate | MQLs ÷ leads |
| MQL-to-SQL rate | SQLs ÷ MQLs |
| SQL-to-opportunity rate | Opportunities ÷ SQLs |
| Stage conversion and time in stage | Where deals die and where they stall |
| Pipeline velocity | (open deals × average deal size × win rate) ÷ average sales cycle in days |
| Coverage | Unweighted pipeline closing in the period ÷ remaining quota; about 1 ÷ win rate is needed (3x at a one-in-three win rate) |
| Win rate | Closed-won ÷ closed opportunities, by source |
| Speed to lead | Time from form fill to first rep contact |

Leave internal and test accounts out of every metric, matched by an account flag or exact domains, not a substring such as "test". Measure a conversion rate on a cohort old enough to have converted (of the MQLs created in March, how many reached SQL within 60 days); this period's SQLs over this period's MQLs mixes two populations.

Published benchmarks for these rates vary widely by motion and deal size and rarely state their source; compare the user's figures with their own earlier periods. CAC and LTV are computed in `finance/unit-economics`.

Dashboards: a marketing view (lead volume, MQL rate, source, cost per MQL), a sales view (pipeline value, stage conversion, velocity, forecast accuracy), and an executive view (revenue against target, coverage, CAC and LTV from finance).

## Output

- **Pipeline configuration**: stages, required fields and automation triggers.
- **Metrics dashboard spec**: metrics, source system, period and comparison baseline.
