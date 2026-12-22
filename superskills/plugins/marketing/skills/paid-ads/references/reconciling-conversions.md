# Reconciling Conversions

Read when the platform's claimed conversions disagree with analytics or the user's own records ("the ad platform says 50 sales, analytics says 30"). When the question widens to which channels deserve the credit (model choice, untracked channels, a "how did you hear about us" survey, media-mix modelling), that is `marketing/marketing-attribution`; this file keeps the account-level reconciliation.

1. **Name one source of truth for the number of conversions**, normally the system where the money or the signed-up account actually lands.
2. **Platform numbers are never added together.** A sale claimed by two platforms is one sale, and conversions counted under different attribution windows are not summed.
3. **Report both figures and name the gap.** First put both on the same date range, time zone, currency and definition of a conversion. Platforms count more because of view-through conversions, cross-device matching, their attribution window and several touches claiming one sale. Internal records count less because the source field is blank, calls and walk-ins carry no digital trace, and some forms never become records.
4. **Decide on the internal cost per sale**; the platform's figure is the optimistic ceiling. Do not produce one blended ROI, because it gets forwarded to partners and lenders as fact.
5. Look for agreement in direction, not in value. "The platform claims twice what analytics shows" is not turned into "halve the platform"; check the windows and view-through settings first, and settle a real dispute with a holdout test (see the incrementality section of [b2b-search-and-measurement.md](b2b-search-and-measurement.md)).
6. A large direct-and-brand share often means something upstream is working unseen.

**Readout**: the question, the source of truth, what each source says (deduplicated, not summed), the gap explained, confidence and blind spots, the recommendation and the test that would settle it.
