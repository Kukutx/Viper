# Sequence Types

Read when building a sequence: the size and span defaults for every type, then what some types need beyond the general shape in the entrypoint.

## Size and span

Working defaults:

| Sequence | Emails | Span |
| --- | --- | --- |
| Welcome | 3–7 | first email immediately, then 1–2 days apart |
| Onboarding | 5–7 | about 14 days |
| New paying customer | 3–5 | 14 days |
| Lead nurture | 4–8 | about 3 weeks |
| Re-engagement | 3–4 | 10–14 days, triggered after 30–60 days of inactivity |
| Expired trial | 3–4 | 30 days after expiry |
| Cancelled customer | 2–3 | around days 30, 60 and 90 |
| Product launch | 4–6 | 2–3 weeks |
| Event follow-up | 3–4 | 7–10 days |
| Upgrade | 3–5 | 2–3 weeks |
| Educational drip | 5–8 | 4–6 weeks |

## What each type needs

- **New paying customer** is a different series from new user: it reinforces the decision and drives adoption (thanks and next step, setup checklist, a tip on a paid feature, a customer story, a check-in) and no longer sells.
- **Onboarding** emails support the in-product onboarding and do not repeat it: the email sends the reader back to the step they have not finished.
- **Key-step reminder**: fires when a setup step is still open after a set time. It names what was started, why the step matters, links straight to it and offers help.
- **Invited user**: written for the person invited, not the inviter; names the inviter, says what they are joining and has one accept button.
- **Re-engagement** runs in this order: a check-in, a reminder of the value, an offer, and a last email that asks the reader to stay or unsubscribe.
- **Upgrade**: triggered by time left in a trial, by reaching a limit or trying a higher-tier feature, or by heavy use of the free plan. Acknowledge the growth and put value next to cost.
- **Expired trial** is tiered by how much the trial was used: heavy users get the obstacle removed, light users a fresh start with more guidance, non-users a question about what happened.
- **Cancelled customer**: no guilt and no begging; what is new, what was fixed about their stated reason, then one return offer.
- **Billing notices**: a renewal reminder about 30 days ahead stating date, amount and any change; a price increase announced early with the reason and the options, and its formal notice sent inside any legal window (California: 7 to 30 days before the change). Failed-payment recovery assumes an accident, has one action, and stops the moment payment succeeds. Notice periods required by law or by the user's own terms override these defaults.
- **Review or referral request**: after a good support interaction, a measurable result or a renewal, never after a billing problem or a bug. A review request goes to every customer in the group whatever their satisfaction score, because asking only happy customers breaks review-platform rules; a low score also gets a personal reply. A review request does not ask for a positive review or tie a reward to the rating.
- **Usage reports and milestones** rest on the reader's real activity. An empty report is worse than none.

## Referral emails

- Ask at a moment of proven value: after the first success with the product, a milestone, a good support experience, a renewal or upgrade.
- Pay the reward when the referred person reaches their own first success or milestone, not at signup, and verify and cap rewards so the programme does not pay for fake accounts.
- A two-sided reward (both people get something) is the starting hypothesis; whether to state the reward as an amount or a percentage is something to test.
- A working shape is an announcement followed by reminders around days 7, 30 and 60.
