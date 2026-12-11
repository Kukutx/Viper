# Models and measurement methods

Read when choosing, comparing or defending a credit model, a platform's attribution setting, or a measurement method (MTA, MMM, incrementality), or when the plan depends on business type.

## Attribution models

| Model | Credit rule | Best for | How it lies |
| --- | --- | --- | --- |
| First-touch | 100% to the first known touch | Top-of-funnel and demand-gen valuation, short cycles | Ignores everything that closed the deal |
| Last-touch | 100% to the last touch before conversion | Direct response, quick e-commerce | Over-credits bottom-funnel, branded search and direct |
| Last non-direct | Last touch, skipping direct | A cheap fix for direct pollution | Still single-touch, only moves the blind spot |
| Linear | Equal credit to every touch | Long multi-touch journeys | Treats a throwaway visit like a demo |
| Time-decay | More credit nearer conversion | Longer cycles where recency matters | Under-credits the top of funnel |
| Position-based | 40% first, 40% last, 20% middle | B2B with clear created and closed moments | The 40/40/20 split is arbitrary |
| Data-driven | Credit from modelled marginal contribution | High-volume accounts with enough conversions | A black box that needs volume and cannot see touches it was never fed |

- Data-driven attribution needs conversion volume; on thin data it adds noise dressed as science. Take the platform's current data requirement from its help page rather than from memory. When volume is thin, prefer last-click, or compute position-based or first-plus-last side by side on first-party or CRM data.
- Google Ads now supports only last-click and data-driven attribution; first-click, linear, time-decay and position-based are no longer offered there. Check the current options before naming a model in any other platform. Treat the full table as concepts to compute on the user's own event path, CRM or warehouse, not as dropdown options.
- The model matters far less than being consistent and pairing it with an out-of-model sanity check.

## The three measurement paradigms

Models split credit inside tracked data. Paradigms get at causality, and they get more rigorous and more expensive in this order:

| Paradigm | What it is | Answers | Needs | Watch out |
| --- | --- | --- | --- | --- |
| MTA (multi-touch attribution) | Stitch user-level touches, apply a model | Which touchpoints appear on converting journeys | Clean cross-device user-level tracking | Cookie loss and privacy gut user-level data; click paths over-weight search and direct |
| MMM (media mix modelling) | Top-down regression of spend against outcomes over time | Each channel's aggregate contribution, including offline and brand | Two to three years of weekly data with real spend variation | Correlational, slow to react, needs budget swings to learn |
| Incrementality (geo holdout, PSA, ghost ads, on/off) | Controlled experiment, exposed against withheld | Did this channel cause lift that would not have happened anyway | Ability to withhold, enough volume for significance | The gold standard, but only a few things can be tested at a time |

How to choose: small budget or short cycle, good UTMs plus last-non-direct plus a self-reported survey beats a fancy model. Mid budget with several channels, MTA day to day plus periodic incrementality tests on the biggest line items. Large budget with offline and brand spend, MMM for the portfolio plus incrementality to validate MMM's coefficients.

## Business-type fork

- **B2B SaaS, long cycle, sales-assisted.** Journeys span weeks to months and several people, so single-touch models mislead badly. Anchor on the CRM as source of truth, use first-touch and position-based side by side, lean hard on self-reported attribution at demo or signup, and treat pipeline and revenue attribution as the real scoreboard.
- **E-commerce and DTC, short cycle, self-serve.** Fast journeys, high volume, spend concentrated in paid social and search. Anchor on platform ROAS but distrust it, validate with MMM once spend is material and geo-holdouts on the biggest channels, and use a post-purchase survey to catch what pixels miss. Last-touch is defensible for quick-turn SKUs; MMM plus incrementality is how the real budget gets allocated.
