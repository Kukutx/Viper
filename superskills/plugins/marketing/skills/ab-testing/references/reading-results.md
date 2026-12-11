# Reading the Result

Read when a test has finished, or when a result or interim figure is being interpreted or reported.

## Checks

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
| no significant difference | the change was too small or the traffic too thin; say which, and read no direction into it. Report it as "no significant difference", never as "the versions perform the same" |
| mixed signals | check the planned segments, then design a narrower follow-up |
| guardrail significantly worse | stop, whatever the primary metric shows |

A test that confirms the current version is a result, not a failure.

## Deliverables

- **Result readout**: the six checks with numbers, each variant's sample as a share of plan, outside factors (a promotion, a holiday, a traffic change), the decision from the table, what was learned.
- **Log entry**: date, hypothesis, sample per variant, result with confidence interval and p-value (or the Bayesian figure the tool gave), guardrails, segment differences, why it worked or not, the reusable pattern, status.
