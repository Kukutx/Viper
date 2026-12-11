# Store-Billed Subscriptions

Read when the App Store or Google Play bills the subscription. The store owns the cancellation screen, the payment retries and its billing messages; the app designs what happens around them. Store features change every year: the facts below were checked in December 2026, and each is confirmed in the store's current documentation before a design depends on it.

## Who bills, purchase by purchase

- A purchase made inside the app through the store's billing is store-billed. A purchase made on the user's own website is billed by the user, even when the customer only ever uses the app, and the self-billed cancel flow and retry rules apply to it.
- Apps on the App Store's United States storefront may link to purchases outside the app (App Review Guidelines 3.1.1(a) and 3.1.3); other storefronts allow it only with region-specific entitlements. Google Play has not required its own billing for apps serving users in the United States since 29 October 2025, through programs whose fees it is still phasing in. Where both paths exist, subscribers are segmented by the path they bought through, because each segment gets a different flow.

## Cancellation

- **Apple retention messages**, set up in App Store Connect (or through the Retention Messaging API), appear when a subscriber starts cancelling: text, text with an image, or text with a retention offer (a discount or a free period) for subscribers who are eligible. The message text must not name a specific offer or price, since every subscriber sees it, and must be localized for every storefront where the subscription is sold. The reason-matched offers in the self-billed flow translate into which retention offer, if any, each message carries.
- **Google Play pause** is on by default (one to three months for monthly and longer plans); access stops during the pause, and the app offers a link to resume early.
- Outside these, the app's part is a clear route to the store's subscription settings and a reason to stay shown before the user leaves the app, never an obstacle.

## Payment failures

- **Apple**: a failed renewal enters billing retry, during which the App Store tries to collect for up to 60 days. Billing Grace Period is off until it is turned on in App Store Connect: 3, 16 or 28 days for monthly and longer plans (3 or 6 for weekly), with full access kept and the original billing date kept if payment is recovered inside it. Without it, the subscriber's paid days stop until Apple collects. The app may show its own message during billing retry and link to the account's payment settings (`https://apps.apple.com/account/billing`, iOS and macOS).
- **Google Play**: grace period and account hold are both on by default, and the default total window is 60 days (account hold lasts 60 days minus the grace period). Access continues during the grace period and is blocked during account hold. When the app opens, call the In-App Messaging API so Play shows the payment-declined message with a link to fix the payment method; content used outside the app needs an email or push as well, because the snackbar only appears in the app.
- **The app's job in both**: read the subscription state from the store's server notifications, grant or block access from it, and keep its own emails consistent with the store's messages instead of adding a second retry schedule.

## Price increases

A price increase that needs the subscriber's consent cancels those who do not accept (Apple asks for consent above set thresholds or where a region requires it; Google Play runs opt-in or opt-out increases). Count those cancellations as churn caused by the price change, not as ordinary voluntary churn.
