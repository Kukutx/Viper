---
name: customer-support-replies
description: Triage a customer ticket, inquiry or complaint, draft the reply within policy and write an escalation. Use for support or refund replies, not public reviews or social comments and DMs.
license: MIT
---

# Customer Support Replies

## Use

Use when a customer has written in and the work is to classify it, answer it or hand it on: a bug report, a how-to question, a billing complaint, an outage, a feature request, an angry message.

A public review, or a customer who went quiet, belongs to `support/review-replies-and-winback`. An email that is not a response to a customer issue belongs to `writing/business-email`. A reusable article from a solved issue belongs to `support/help-center-article`.

## Domain inputs and blockers

Read the whole ticket or thread first; later messages often change the classification. Work from what was pasted. Facts that are not supplied (cause, fix date, refund amount, what was promised earlier) are left as marked gaps in the draft and listed for verification; they are never filled with a plausible guess. Without access to a ticket system, say that duplicates and known issues were not checked.

## Triage

1. **Classify by root cause, not by symptom.** Cannot log in because of a bug is a bug, not an account question. "It used to work" is a bug; "I want it to work differently" is a feature request; "how do I" is a how-to. When unsure, treat it as a bug and investigate.
2. **Priority** (default thresholds; the user's own SLA overrides them):
   - P1: production down, data lost or corrupted, a security incident, or most users affected. Respond within an hour.
   - P2: a core function is broken with no reasonable workaround, or time-critical work is blocked. Respond within four hours.
   - P3: partly broken with a workaround, limited to one user or a small team. Respond within a business day.
   - P4: cosmetic issues, feature requests, general questions. Respond within two business days.
3. When torn between two priorities, choose the higher: lowering it later is cheaper than a missed commitment.
4. **Raise the priority** when the customer has waited past the promised time, several customers report the same thing, the workaround stops working, the scope grows, or the customer asks for a manager.
5. A low-priority issue that keeps recurring is escalated as a pattern, even though no single ticket deserves it.
6. Anything involving unauthorized access, exposed data or a vulnerability goes to whoever owns security immediately, without waiting for the normal chain.

## The reply

- Order: acknowledge the situation in one or two sentences, give the answer or the honest status, state the next steps with who does what by when, close in one line.
- Lead with empathy when something went wrong, then the substance. Own it with "we", not "the system".
- Be specific: a date instead of "soon", a name instead of "the team". Promise only what has been confirmed.
- Length follows the channel: one to four sentences in chat, one to three short paragraphs on a ticket, at most five paragraphs in an email, two or three data-led paragraphs to an executive.
- **Bad news** (delay, won't fix, sunset): say it plainly near the top, explain the reason honestly, acknowledge the specific impact on them, offer an alternative or mitigation, and say what happens next.
- **Declining a request** (feature, discount, exception): acknowledge it, state the decision, explain without dismissing, offer what is possible, leave the door open. Give no timeline for a feature that is not scheduled.
- An upset or already-escalated customer gets a faster reply, a concrete plan and a shorter interval until the next update. No news is still an update: "still investigating, here is what we know".
- Pricing, legal terms, security and roadmap statements are confirmed with their owner before they are sent.

For any refund, return, exception, chargeback or sales inquiry, read [references/policy-refunds-and-inquiries.md](references/policy-refunds-and-inquiries.md): written policy, statutory consumer rights and disputed charges change what the reply may offer.

## Escalation

Stay in support when a documented solution or workaround exists, it is a configuration issue, or the customer needs guidance rather than a fix. Escalate when a code change is confirmed to be needed, data is damaged, support cannot diagnose it, several customers are affected, a commitment is about to be missed, or a "fixed" issue has come back.

An escalation that gets acted on contains:

- **the ask**, named as one of: investigate the cause, prioritize a fix, make a product decision, approve an exception — and a deadline;
- **impact**, quantified: how many customers, blocked or inconvenienced, for how long, what revenue or contract is at risk;
- **reproduction**: starting state (account type, permissions), exact steps and input values, environment, how often it happens, the verbatim error text, and what has already been ruled out;
- **what has been tried**, and what the customer has been told and is expecting.

After escalating, the customer relationship stays with whoever escalated: keep updating them.

## Output

- **Triage**: category, priority with the reason, a two-to-three sentence summary, where to route it, and a first response.
- **Reply**: the send-ready text, followed by a short "for you, not to send" note listing facts to verify, commitments the draft makes, risks, and the follow-up date.
- **Escalation**: the structured hand-off above.

## Constraints

- A fix date, refund or feature appears in a reply only after the user has confirmed it.
- The reply owns the problem as "we"; it does not blame another team, a vendor or the customer.
- Internal notes, other customers' details and roadmap information stay out of customer-facing text.
