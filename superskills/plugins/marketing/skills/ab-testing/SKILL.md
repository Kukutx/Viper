---
name: ab-testing
description: Design an A/B test with hypothesis, sample size, primary and guardrail metrics, and read the result without peeking errors. Use for experiments and which version wins, not auditing a page.
license: MIT
---

# A/B Testing

## Use

Use for "which of these two versions is better", "should we test this", "how long does it have to run", writing the test plan, and deciding what to do with a finished test, on pages, emails, prices, onboarding steps and store listings alike.

This Skill owns the design of the experiment and the decision taken from it. Recomputing the statistics from a raw export, or checking a dataset for errors, belongs to `data/data-analysis`. Finding what is wrong with a page and which ideas are worth testing belongs to `marketing/conversion-review`. Writing a variant's copy belongs to `writing/marketing-copy`. Which channel caused revenue belongs to `marketing/marketing-attribution`. A test inside an app store uses that store's own tool and its limits.

## Domain inputs and blockers

- **Baseline conversion rate** of the thing being changed and **eligible visitors, users or recipients per week**. These two decide whether a test is possible at all. The baseline is the rate of this metric on this page, not a site-wide average.
- **The change, the reason for it, and the minimum detectable effect**: the smallest improvement worth shipping. That is the user's business judgement; when they cannot name it, show the duration of two or three candidate values.
- The tool that splits traffic and reports results, and the statistics it uses (fixed-sample, sequential or Bayesian), because that decides how the result may be read.
- When traffic is unknown, compute the sample needed per variant anyway and express the duration as a function of weekly traffic.

## Designing the test

1. **Hypothesis**: because [observation or data], we believe [change] will cause [outcome] for [audience], measured by [metric]. "Try a different button colour and see" has no observation and no expected outcome, so nothing is learned either way.
2. **One variable, changed enough to detect.** Several changes at once cannot be separated afterwards; a tiny change needs more traffic than most sites have. Cosmetic changes such as a button colour rarely produce a detectable effect; wording, placement and the surrounding context come first.
3. **Metrics fixed before the start**: one *primary* metric that decides; *secondary* metrics that explain why it moved; *guardrails* that must not get worse, where a significantly worse guardrail stops the test. A checkout change is decided on completed orders per visitor, with refund rate and support contacts as guardrails. A change that trades volume for quality (a longer form) is decided on the downstream quality metric, with volume as a guardrail and a longer observation window.
4. **Sample size from a calculator, never from memory or a lookup table.** Report the inputs with the answer: baseline, minimum detectable effect and whether it is relative or absolute, confidence level (95% is conventional), power, number of variants. A lower baseline or a smaller effect raises the requirement steeply. If segments will be analysed, size for the smallest one.
5. **Duration** = sample per variant × variants ÷ weekly traffic that enters the test. At least one full week; two business cycles for a B2B purchase; a full pay cycle for a shop. Beyond about four to eight weeks, cookie loss and device switching mix the groups and outside events pile up, so a test that needs longer is redesigned, not extended.
6. **Allocation**: 50/50 by default; 90/10 or 80/20 when a bad variant could do real harm; a gradual ramp when the risk is technical. A returning user keeps the version they saw first.
7. **When the duration is impractical**, say so before launch and offer: a bolder change; a larger minimum effect; a step higher in the funnel with more traffic; pooling similar pages; fewer variants; or deciding from qualitative evidence without a test. Lowering the confidence level is a risk written into the plan, not a default. An underpowered test produces noise that gets read as a result.
8. **More than two variants** multiplies comparisons and false positives: correct for multiple comparisons (or use a tool that does) and cut variants before adding traffic. A multivariate test multiplies cells (two headlines × two images × two buttons is eight); when traffic cannot carry it, run the tests one after another.
9. **Before launch**: tracking verified for every variant, every variant checked by hand, the analysis date fixed, the planned segments written down, and the action for a non-significant result decided.

## While it runs

Do not stop early because one version is ahead, and do not look at the result to decide whether to stop: repeated looks with a stop at the first good moment manufacture false winners, because early leads come from regression to the mean, weekday effects and a shifting audience. Reaching significance before the planned sample is not a reason to stop either. The exception is a sequential method chosen in the design, which pays for repeated looks with a larger sample and suits risky changes that may need an early stop. Interim updates report progress towards the sample and state that no decision has been taken. Changing a variant or adding a traffic source mid-run makes the two periods incomparable.

## Reading the result

In order; a later check does not rescue an earlier failure:

1. **Planned sample reached?** If not, there is no result yet.
2. **Significant at the threshold set in advance?** A p-value under 0.05 is the conventional cut-off. It is not the probability that the result came from chance; do not describe it that way. When the tool reports a Bayesian "probability to beat control", apply the decision threshold written in the plan and do not translate it into a p-value.
3. **Effect at least the minimum worth detecting?** Report it with its confidence interval, not the percentage alone.
4. **Secondary metrics consistent?**
5. **Every guardrail held?**
6. **Segments differ?** Only segments named in the plan count; one found afterwards is a hypothesis for the next test.

| Result | Decision |
| --- | --- |
| significant winner, guardrails intact | ship it; record the pattern and where else it could apply |
| significant loser | keep the control; work out why the hypothesis was wrong |
| no significant difference | the change was too small or the traffic too thin; say which, and read no direction into it |
| mixed signals | check the planned segments, then design a narrower follow-up |
| guardrail significantly worse | stop, whatever the primary metric shows |

A test that confirms the current version is a result, not a failure. With several candidate tests, rank them by the average of impact, confidence and ease (each 1 to 10); for price tests or anything costly to get wrong, add the risk of being wrong.

## Output

- **Test plan**: hypothesis; control and variant described precisely; primary, secondary and guardrail metrics; sample size with calculator inputs; duration; allocation; stop conditions; the action for each possible result.
- **Result readout**: the six checks with numbers, each variant's sample as a share of plan, outside factors (a promotion, a holiday, a traffic change), the decision from the table, what was learned.
- **Log entry**: date, hypothesis, sample per variant, result with confidence interval and p-value (or the Bayesian figure the tool gave), guardrails, segment differences, why it worked or not, the reusable pattern, status.

## Constraints

- A winner is declared only after the planned sample is reached, however large the gap looks.
- Every sample size, significance figure and interval comes from a tool or the user, with its origin named.
- "No significant difference" is reported as such, never as "the versions perform the same".
- A price test or a test on a regulated claim has consequences beyond conversion; flag that the user checks their platform's terms and the consumer law that applies before running it.
