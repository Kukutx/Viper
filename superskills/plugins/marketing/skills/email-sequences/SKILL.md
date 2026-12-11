---
name: email-sequences
description: Design automated email sequences (welcome, onboarding, nurture, re-engagement, win-back, launch) with timing, branching, exits and full copy. Use for drip series, not one-off emails or SMS.
license: MIT
---

# Email Sequences

## Use

Use when the deliverable is a series of emails sent automatically after a trigger: welcome, onboarding, lead nurture, re-engagement, win-back, product launch, event follow-up, upgrade, an educational drip, or the emails of a referral programme.

A single email to a person belongs to `writing/business-email`. What happens inside the product after signup, and the cancel flow, belong to `product/onboarding-and-retention`. Text messages belong to `marketing/sms-marketing`. A newsletter issue or other one-off broadcast belongs to `writing/marketing-copy`.

## Domain inputs and blockers

- **The trigger** that puts someone in the sequence and **the conversion** that takes them out. Without a definition of "converted" there is no exit rule; when the user has not said, propose one and mark it as an assumption.
- What the reader already knows and which stage they are in; what other emails they receive in the same weeks; how past emails performed.
- Optional: number of emails, cadence, brand voice, an offer, assets, product features to show.
- There is no connection to an email tool. Deliver paste-ready copy plus the build order: create the automation, set the entry trigger, add each email with its delay, configure branches and exits, set up tracking, confirm sender authentication and one-click unsubscribe. Segment sizes, deliverability and live results are reported as not checked unless the user pasted them.

## Sequence design

Decide the architecture before writing any email: the narrative arc, the stage each email serves (awareness, consideration, decision, activation, expansion), how the ask escalates, and what success is.

Working defaults for size and span; start at the low end and add an email only when it has a job no other email does:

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

What each type needs beyond the general shape (new customer, key-step reminder, invited user, re-engagement order, upgrade, expired trial, cancellation, billing notices, review and referral requests, usage reports) is in [references/sequence-types.md](references/sequence-types.md); read the entry for the type being built.

**Logic every sequence defines:**

1. **Trigger.** Prefer a behavioural trigger (the reader did or did not do something) with a time fallback over a fixed schedule; the first email goes out immediately.
2. **Branches** on clicks and conversion events. Opens are only a hint, since mail privacy features inflate them. At least: clicked the main action skips ahead; did not act gets a softer variant.
3. **Exit.** Converting removes the reader immediately; nobody is sold something they just bought.
4. **Re-entry.** For example, a customer who lapses again after 90 days may enter win-back once more.
5. **Suppression.** No send to someone in another active sequence, unsubscribed from marketing, or in contact with support in the last 48 hours.
6. **Sunset.** A re-engagement or win-back series has a fixed length; whoever is still silent at the end leaves the marketing list, because unresponsive addresses damage delivery for everyone else. People whose use is infrequent by design are excluded before the trigger.

## Each email

- **One job and one primary action**, stated in a sentence before the copy. Value comes before the ask.
- **Timing**: a delay from the previous email or an event, and the condition under which it is sent.
- **Two or three subject lines** from different angles (curiosity, benefit, urgency, personal, question), under about 50 characters, each clear to someone who reads nothing else.
- **Preview text** that adds to the subject. Rendered length varies by client, so put the point first and check the user's tool.
- **Body**: hook, substance, action; paragraphs of two or three sentences. Length by purpose, as working defaults: transactional 50–125 words, educational 150–300, story-led 300–500.
- **Segment and exit conditions** for this email.
- Every merge field has a fallback, so a missing first name does not print as a blank.

Readers recognize automated mail by: a fake "Re:" or "Fwd:"; "I hope this email finds you well"; "Just checking in"; a closing "let me know if you have any questions"; "It's not X, it's Y" contrasts; "no X, no Y, no Z" stacks (one true "no card required" is fine); a question answered by the next sentence or a reveal after a colon; curiosity bait and decorative emoji; "Say goodbye to" and "Unlock the power of"; dashes in the subject or preview. Write around them.

## Measuring and testing

State the definitions in the plan, because tools differ: open rate = unique opens ÷ delivered; click rate = unique clicks ÷ delivered; click-to-open rate = clicks ÷ opens; plus unsubscribe, bounce, spam-complaint and delivery rates. Each email is judged on its own job, and the sequence on the conversion that defines its exit.

Judge on clicks, conversions, replies, unsubscribes, complaints and bounces; open rates are unreliable because of privacy features. A rise in complaints or bounces pauses the sequence and is handled as a delivery problem (sender authentication, bounce suppression, list hygiene, frequency) before any copy is touched; falling opens are diagnosed in the same order, with subject lines last. Gmail's spam-rate ceiling and the other mailbox-provider requirements are in [references/law-and-consent.md](references/law-and-consent.md).

No benchmark table is given: published ones are unsourced and contradict each other. Compare an email with the rest of its sequence and the user's earlier sends. Working alarm lines for onboarding and nurture mail: unsubscribes above about 0.5%, bounces above about 2%. Re-engagement and win-back run higher unsubscribe rates (1% to 3% as a working allowance), partly because they clean the list.

Propose two or three tests, each with what changes, how the audience is split and what decides the winner: one variable per test, the metric and sample size fixed first, at least one full business cycle before reading it.

## Output

1. **Overview table**: number, subject line, purpose, timing, primary action, condition.
2. **Every email in full**: subject options, preview, body, action and its destination.
3. **Flow as text**: trigger, branches, exits, re-entry and suppression.
4. **Tests**, **metrics to track** with a review date, and **the build order** for the user's tool.
5. Assumptions made, and the legal and delivery checks left to the user from [references/law-and-consent.md](references/law-and-consent.md).

## Constraints

- Discounts, deadlines, features, customer results and quotations come from the user; an offer that was not supplied is a placeholder, and a "last chance" matches a real deadline.
- No open-rate or conversion benchmark is presented as an industry fact.
- This is not legal advice: the Skill lists the checks for the user or their counsel and never states that a sequence "is compliant".
- Unsubscribing stays easy to find, and nobody who opted out is mailed again.
