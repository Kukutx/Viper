# Cancel Flows and Payment Recovery

Read when designing the detail of a cancel flow, a pause, a grace period or failed-payment recovery for a subscription the user bills themselves. Each market's cancellation rules are in [cancellation-rules.md](cancellation-rules.md). A subscription billed by an app store follows the store's own flow ([store-billed-subscriptions.md](store-billed-subscriptions.md)); the offer logic here still decides what its retention offers carry.

## Route by the customer's state, not only the stated reason

| Customer | What it means | What helps |
| --- | --- | --- |
| new, under a month | never activated | onboarding help, a setup call, a longer trial; ask what they were trying to achieve |
| active but price-sensitive | value seen, price in question | a discount, annual billing, a lower plan |
| dormant for a month or more | already gone | a pause; ask what changed; the aim is to learn the reason |
| heavy user leaving for a competitor | a product gap | an honest comparison, a feedback call |

Someone who answers "too expensive" is asked a follow-up, since that answer often covers "I did not see the value" or "I did not use it enough". Check the billing period and whether this customer was already saved once.

## Offers

Match the offer to the reason. The figures are starting points:

| Reason | First offer | Fallback |
| --- | --- | --- |
| Too expensive | 20 to 30% off for two to three months | A cheaper plan |
| Not using it enough | A pause of one to three months | Free guided setup |
| Missing a feature | What is coming and when, if it is true | A workaround |
| Moving to a competitor | An honest comparison plus a discount | None |
| Technical problem | Hand over to support immediately | None |
| Needed it only for a while | A pause | None |
| Business closing | No offer | None |

- **Discount ladder**: at most two discounts in one cancel session, the smaller first, capped at about 30% and limited to two or three months before the normal price returns; larger ones teach customers to cancel in order to get the offer. Show the amount saved in money, not only the percentage. The fallback may be a lower plan or a second, slightly larger discount. A customer who accepted a discount and cancels again at full price is not offered the same one.
- **Downgrade** is the strongest save for a product with several plans: show what is kept and what is lost, keep the data, and show no upgrade prompt for at least a month afterwards. When a free plan exists, offer it before the cancellation completes; keeping the user matters more than keeping the payment.
- **Pause**: one, two or three months with one as the default, never longer, since longer pauses rarely end in a return; data kept, access removed, automatic resumption announced a week ahead and the day before; once per year.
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
- **Prevention**: emails 30, 15 and 7 days before a card expires and a banner in the last few days; an offer to add a backup payment method right after a recovered failure, when its value is obvious; an email 15 to 45 days before an annual or expensive renewal stating amount and date (California's window for terms of a year or more) (some markets require a renewal reminder; see [cancellation-rules.md](cancellation-rules.md)); and a check that the payment provider's automatic card-update service is on.
- **Measure**: recovery rate = recovered payments ÷ failed payments, by decline type; days to recover; money recovered against money lost to involuntary churn each month.

## Output

- **Cancel flow**: each screen in order with its text, the reason options, the offer per reason, and the confirmation wording.
- **Payment recovery**: the retry schedule by decline type, the email schedule with the purpose of each message, and the pre-expiry reminders.
