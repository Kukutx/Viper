# First-party attribution

Read when the user controls the site or app and wants to own attribution instead of renting platform numbers, or when conversions in their own data never join to a first touch.

1. Analytics assigns an anonymous id at first visit and stamps first-touch properties on events.
2. At conversion (signup, booking, purchase), `identify()` with a stable id (email or user UUID) merges the anonymous history into a known person, so first-touch survives to the conversion.
3. Every conversion event can now be broken down by first-touch channel, and joined to revenue.

Two failure modes to check first: nothing ever calls `identify()`, so conversions never join to browsing history; and redirects overwrite the true first touch, so exclude OAuth and checkout referrers, own subdomains and dev hosts from referrer classification. A conversion that completes on a domain the user does not control (a booking tool, a hosted checkout) needs the anonymous id passed through that tool's metadata passthrough and returned in its webhook, then merged on receipt.

Only the anonymous id ever goes into a third-party URL, never an email or user UUID, because URLs end up in logs and referrer headers.
