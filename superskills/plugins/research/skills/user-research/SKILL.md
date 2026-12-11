---
name: user-research
description: Plan user research and synthesize interviews, surveys, usability tests, reviews or tickets into themes, segments and ranked recommendations. Use for learning from users, not market facts.
license: MIT
---

# User Research

## Use

Use for two jobs: planning a study (what method, how many people, which questions) and synthesizing what came back (transcripts, survey exports, usability notes, app reviews, support tickets, NPS comments).

Establishing external facts (market size, policies) belongs to `research/research-brief`; competitors' prices, features and messaging to `marketing/competitor-analysis`. Turning the findings into a specification belongs to `product/prd-builder`. Public reviews read for reputation (replies, a falling rating, customers who went quiet) belong to `support/review-replies-and-winback`.

## Planning a study

Choose the method from the question:

| Question | Method | Typical size |
| --- | --- | --- |
| why people do something, what they need | interviews | 5–8 people |
| whether people can use this design | usability test | 5–8 people |
| how common something is | survey | 100 or more responses |
| how people group and name things | card sort | 15–30 people (15 is the usual minimum) |
| how behaviour unfolds over time | diary study | 10–15 people |
| which version performs better | A/B test | enough traffic for a significant result |

The sizes are working conventions, not guarantees; state the limits of whatever sample was reached.

For a product people already use, one survey question measures fit: "how would you feel if you could no longer use it?" with very disappointed, somewhat disappointed, not disappointed, and no longer use it. A share of "very disappointed" around 40% or more is a widely used sign of fit, a convention rather than a law. Follow with who benefits most, the main benefit in their words and what would improve it, and read every answer separately for the "very disappointed" group.

An interview guide for about 50 minutes runs: warm-up 5, background 10, the core topic 20, reactions to a concept or prototype 10, wrap-up 5. Questions ask about what the person did last time, not what they would do. The aim is to be proved wrong: if no question could produce an answer the team does not want to hear, rewrite the guide. Keep the tone of a conversation, do not explain, sell or defend the product, and follow each answer down with "why" several times, because the first answer names a feature and the reason people pay sits below it. Ask about what they love as well as what hurts: pain drives acquisition, what people love drives retention and recommendation. Five conversations are enough to start acting, answers usually begin to repeat around then, and each one ends with "who else should we talk to?"

Before asking anything, read where the audience already talks (forums, reviews, comment threads) and collect four things: pains including home-made workarounds, the exact words they use, what they tell each other to buy or avoid, and how they see themselves and the problem. It shows what to ask and in whose words. A question that contains the answer ("Would it help if…") is rewritten.

When synthesizing material that came back, read [references/synthesizing.md](references/synthesizing.md): prevalence, evidence, source bias, confidence and ranking rules.

## Output

For a plan: goal and questions, method and why, participants and recruiting criteria, the guide or survey, and the schedule.

For a synthesis: a summary of three or four sentences; the themes with prevalence, evidence and implication; the segments when they differ; the opportunities table (insight, opportunity, impact, effort); the recommendations in priority order; open questions and method limits.

## Constraints

- Every quotation, participant and count comes from the material; a missing number is marked as not stated.
- Qualitative findings say what exists, not how often: a handful of interviews is never generalized to all users.
- Participants stay unidentifiable in anything meant to be shared.
