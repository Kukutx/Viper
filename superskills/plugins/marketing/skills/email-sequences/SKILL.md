---
name: email-sequences
description: Design automated email sequences (welcome, onboarding, nurture, re-engagement, win-back, launch) with timing, branching, exits and full copy. Use for drip series, not one-off emails or SMS.
license: MIT
---

# Email Sequences

## Use

Use when the deliverable is a series of emails sent automatically after a trigger: welcome, onboarding, nurture, re-engagement, win-back, launch, upgrade, referral and the other types listed in the reference.

A single email to a person belongs to `writing/business-email`. What happens inside the product after signup, the cancel flow, and failed-payment and renewal messages belong to `product/onboarding-and-retention`. Text messages belong to `marketing/sms-marketing`. Prospecting sequences sent by a salesperson belong to `sales/sales-outreach`. A newsletter issue or other one-off broadcast belongs to `writing/marketing-copy`.

## Domain inputs and blockers

- **The trigger** that puts someone in the sequence and **the conversion** that takes them out. Without a definition of "converted" there is no exit rule; when the user has not said, propose one marked as an assumption.
- What the reader already knows and which stage they are in; what other emails they receive in the same weeks; how past emails performed.
- There is no connection to an email tool, so the build order (Output) includes sender authentication and one-click unsubscribe as checks for the user. Segment sizes, deliverability and live results are reported as not checked unless the user pasted them.

## Sequence design

Architecture comes first: the narrative arc, each email's stage (awareness, consideration, decision, activation, expansion), how the ask escalates, and what success is.

Read [references/sequence-types.md](references/sequence-types.md) for the type being built: working defaults for its number of emails and span, and what the type needs beyond the general shape. Start at the low end of the size range and add an email only when it has a job no other email does.

**Every sequence defines:**

1. **Trigger.** Prefer a behavioural trigger (the reader did or did not do something) with a time fallback over a fixed schedule; the first email goes out immediately.
2. **Branches** on clicks and conversion events. Opens are only a hint, since mail privacy features inflate them. At least: clicked the main action skips ahead; did not act gets a softer variant.
3. **Exit.** Converting removes the reader immediately; nobody is sold something they just bought.
4. **Re-entry**, such as a customer who lapses again after 90 days entering win-back once more.
5. **Suppression.** No send to someone in another active sequence, unsubscribed from marketing, or in contact with support in the last 48 hours.
6. **Sunset.** A re-engagement or win-back series has a fixed length; whoever is still silent at the end leaves the marketing list, because unresponsive addresses damage delivery for everyone else. People whose use is infrequent by design are excluded before the trigger.

## Each email

- **One job and one primary action**, stated in a sentence before the copy. Value comes before the ask.
- **Timing and conditions**: the delay from the previous email or an event, and the send, segment and exit conditions for this email.
- **Two or three subject lines** from distinct angles (curiosity, benefit, urgency, personal, question), under about 50 characters, each clear to someone who reads nothing else.
- **Preview text** that adds to the subject, point first, since rendered length varies by client.
- **Body**: hook, substance, action; paragraphs of two or three sentences. Length by purpose, as working defaults: transactional 50–125 words, educational 150–300, story-led 300–500.
- Every merge field has a fallback, so a missing first name never prints blank.

Readers recognize automated mail by: a fake "Re:" or "Fwd:"; "I hope this email finds you well"; "Just checking in"; a closing "let me know if you have any questions"; "It's not X, it's Y" contrasts; "no X, no Y, no Z" stacks (one true "no card required" is fine); a question answered by the next sentence or a reveal after a colon; curiosity bait and decorative emoji; "Say goodbye to" and "Unlock the power of"; dashes in the subject or preview. Write around them.

## Measuring and testing

Define the metrics in the plan, since tools differ: open rate = unique opens ÷ delivered; click rate = unique clicks ÷ delivered; click-to-open rate = clicks ÷ opens; plus unsubscribe, bounce, spam-complaint and delivery rates. Each email is judged on its own job, and the sequence on the conversion that defines its exit; judge on clicks, conversions, replies, unsubscribes, complaints and bounces, not opens.

A rise in complaints or bounces pauses the sequence and is handled as a delivery problem (sender authentication, bounce suppression, list hygiene, frequency) before any copy is touched; falling opens are diagnosed in the same order, with subject lines last. Gmail's spam-rate ceiling and other mailbox-provider requirements are in [references/law-and-consent.md](references/law-and-consent.md).

No open-rate or conversion benchmark is presented as an industry fact: published ones are unsourced and contradict each other. Compare an email with the rest of its sequence and earlier sends. Working alarm lines for onboarding and nurture mail: unsubscribes above about 0.5%, bounces above about 2%. Re-engagement and win-back run higher unsubscribe rates (1% to 3% as a working allowance), partly as they clean the list.

Propose two or three tests, each with what changes, the audience split and the deciding metric: one variable per test, metric and sample size fixed first, at least one full business cycle before reading.

## Output

1. **Overview table**: number, subject line, purpose, timing, primary action, condition.
2. **Every email in full**: subject options, preview, body, action and its destination.
3. **Flow as text**: trigger, branches, exits, re-entry and suppression.
4. **Tests**, **metrics to track** with a review date, and **the build order** for the user's tool.
5. Assumptions made, and the legal and delivery checks left to the user from [references/law-and-consent.md](references/law-and-consent.md).

## Constraints

- Discounts, deadlines, features, customer results and quotations come from the user; an offer that was not supplied is a placeholder, and a "last chance" matches a real deadline.
- This is not legal advice: the Skill lists the checks for the user or their counsel and never states that a sequence "is compliant".
