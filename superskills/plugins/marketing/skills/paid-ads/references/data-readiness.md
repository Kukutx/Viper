# Is there enough data, and what state is it in

Minimum data before a verdict (working defaults; the account's own volume may justify others). Below these the answer is "not enough data yet", plus what is needed:

| Decision | Minimum |
| --- | --- |
| pause a campaign | 30 days or 50 results, whichever comes first |
| name a winning creative | the per-variant sample a significance calculator gives for the expected difference, and never under about 30 results per variant |
| call a cost trend | three consecutive weeks in the same direction |
| judge a new campaign | at least 7 days |
| move budget between two campaigns | both have run 30 days |

Status is judged against the account's own trailing 90-day average, not an industry benchmark:

| Status | Rule |
| --- | --- |
| Working | cost per result within 15% of the average or better, volume steady |
| Watch | 15–40% worse, or frequency past the warning line for its audience (about 2.5 for a cold audience, about 4 for retargeting), or volume down two weeks running |
| Problem | more than 40% worse, or spend with no results for 14 days or more |
| No verdict | no conversion tracking, or below the minimum data |

Lead with cost per result, or cost per closed sale when the user's records allow it. Impressions never come first.

Stop rules can also be written in spend instead of days, repeatable rather than statistically rigorous: a new ad that has spent two to three times the target cost per result with nothing to show is stopped; an ad older than one to two weeks whose cost per result runs at one and a half to two times the target is stopped. In an audit, a check that could not be verified is reported as unknown and lowers coverage, never the health score. How to grade an audit, what zero conversions can and cannot prove, how to read a search-terms report and how to label statements for a client are in [reading-ad-data.md](reading-ad-data.md).

| Signal | Reading |
| --- | --- |
| spend up and cost per result up | the audience is exhausted (the signal most often misread) |
| frequency up and click rate down | creative fatigue: new creative, not more budget |
| click rate high, conversion low | the landing page or the offer; leave the ads alone |
| cost per result jumps suddenly | check sample size, delayed conversions and the learning phase before deciding anything |
| cost per thousand impressions high | the audience may be too narrow |
| one campaign delivers over 70% of results | the account is fragile; say so before touching that campaign |
| results flat, cost creeping up | usually auction pressure |
| "everything looks fine but the phone is quiet" | believe the phone: check whether the form works, where leads are delivered, and whether tracking counts twice |
