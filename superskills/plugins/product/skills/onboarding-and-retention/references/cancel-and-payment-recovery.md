# Cancel Flows and Payment Recovery

Read when designing the detail of a cancel flow, a pause, a grace period or failed-payment recovery for a subscription the user bills themselves, or when a cancellation rule for a market is in question. A subscription billed by an app store follows the store's own flow ([store-billed-subscriptions.md](store-billed-subscriptions.md)); the offer logic here still decides what its retention offers carry.

## Route by the customer's state, not only the stated reason

| Customer | What it means | What helps |
| --- | --- | --- |
| new, under a month | never activated | onboarding help, a setup call, a longer trial; ask what they were trying to achieve |
| active but price-sensitive | value seen, price in question | a discount, annual billing, a lower plan |
| dormant for a month or more | already gone | a pause; ask what changed; the aim is to learn the reason |
| heavy user leaving for a competitor | a product gap | an honest comparison, a feedback call |

Someone who answers "too expensive" is asked a follow-up, since that answer often covers "I did not see the value" or "I did not use it enough". Check the billing period and whether this customer was already saved once.

## Offers

- **Discount ladder**: at most two discounts in one cancel session, the smaller first, capped at about 30% and limited to two or three months before the normal price returns. A customer who accepted a discount and cancels again at full price is not offered the same one.
- **Downgrade** is the strongest save for a product with several plans: show what is kept and what is lost, keep the data, and show no upgrade prompt for at least a month afterwards. When a free plan exists, offer it before the cancellation completes; keeping the user matters more than keeping the payment.
- **Pause**: one, two or three months with one as the default; data kept, access removed, automatic resumption announced a week ahead and the day before; once per year.
- **Annual plans**: first pause the remaining term, then adjust the plan with a credit at renewal, then a personal contact, then a partial refund with a downgrade. Be generous with refunds; a bad refund experience becomes a public review.
- **Team accounts**: only an owner can cancel; show the effect on the team ("your eight members lose access").

## After cancellation

The confirmation says when access ends, how long data is kept and how to come back, with a reactivation button. If the save flow breaks, the cancellation still completes and a receipt is emailed. Afterwards: confirmation at once, nothing the next day, a short survey after a week, what is new after a month, a message at two months only when the stated reason has been fixed, and one last offer at three months.

## Failed payments

- **Card network limits come first.** Networks restrict retries: Visa, for example, does not allow retrying a decline in its "issuer will never approve" category and caps the others at a set number of attempts in 30 days, and processors block excessive retries. Take the current limits from the payment processor, whose built-in retry logic usually already follows them, and fit the schedule below inside them.
- **By decline type**: a soft decline gets about four attempts over a week as a default (24 hours, then days 3, 5 and 7), with insufficient funds retried after two to three days and a network or processing error within a day; an unspecific refusal is retried once more and then a new card is requested; a lost card or closed account is never retried; a decline that needs authentication sends the customer to complete it. Retry timing worth testing: the day of the month of the last successful charge, shortly after common paydays, weekday mornings.
- **Grace period** of one to two weeks after the last retry, during which retries and reminders continue and a banner shows in the product. Business accounts keep full access and individuals read-only; locking at once is for very cheap plans only. At the end the account is suspended, not deleted. A successful payment stops every reminder and restores access immediately.
- **Reminder emails** state the amount, the card type and last four digits, the reason when known, and a link that opens the update page directly. A default rhythm is days 0, 3, 7 and 10 after the failure. The first is calm and says access is unaffected for now; the one around a week later names the suspension date and what will be lost; the last gives the data retention period and adds that no action is needed if cancelling was the intention.
- **In the product**: a banner on every page during recovery, dismissible but back in the next session, one click from the update page, never blocking use; a modal with "remind me later" for the final warning.
- **Prevention**: emails 30, 15 and 7 days before a card expires and a banner in the last few days; an offer to add a backup payment method right after a recovered failure, when its value is obvious; an email about a week before an annual or expensive renewal stating amount and date (some markets require a renewal reminder; see the table below); and a check that the payment provider's automatic card-update service is on.
- **Measure**: recovery rate = recovered payments ÷ failed payments, by decline type; days to recover; money recovered against money lost to involuntary churn each month.

## Cancellation rules by market

Checked in December 2026. Each changes; re-check the current rule for every market the user sells in before stating it as current, and leave the legal reading to the user's lawyer.

| Market | Rule at the last check |
| --- | --- |
| United States, federal | The FTC's 2024 "click-to-cancel" amendments to its Negative Option Rule were vacated by the Eighth Circuit in July 2025. The FTC began new rulemaking with an advance notice in March 2026; no new rule had followed by December 2026. The Restore Online Shoppers' Confidence Act and the FTC Act's ban on deceptive practices still apply. |
| California | For contracts made, amended or extended from 1 July 2025: a subscription accepted online can be cancelled online at will, through a prominent direct link or button or an immediate termination email; a save offer is allowed while the way to cancel stays available alongside it; annual plans get a yearly reminder; a price change is notified 7 to 30 days before it takes effect. Other states have their own automatic-renewal laws. |
| Germany | An online consumer subscription has a button labelled "Verträge hier kündigen" (or equally clear) leading to a confirmation page with a "jetzt kündigen" button, both always easy to reach (§ 312k BGB). Without them the customer may cancel at any time without notice. |
| European Union | Since 19 June 2026, a contract concluded online that carries the 14-day right of withdrawal offers a "withdraw from contract here" function during that period (Consumer Rights Directive Article 11a, added by Directive (EU) 2023/2673). This covers withdrawal, not the ending of a running subscription. |
| United Kingdom | The subscription contracts regime of the Digital Markets, Competition and Consumers Act 2024 is due to start on 1 January 2027 (its regulations were still in draft in December 2026): a subscription joined online can be left online without unnecessary hurdles, reminders are required, and 14-day cooling-off periods apply at the start and after a trial or a term of 12 months or more renews. Retention offers are allowed if they do not frustrate or unreasonably lengthen cancellation. |

The flow in this file is built around what these rules share (cancellation as easy as signup, one offer with the way out always visible, a confirmation that says when access ends); whether it complies in a given market is the lawyer's call.
