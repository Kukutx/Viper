# Google Play

Read for every audit, fix or comparison that involves a Google Play listing.

## What the store uses

| Fact | Source |
| --- | --- |
| App name 30 characters, short description 80, full description 4,000. Play says listing text helps discovery and that repetitive or irrelevant keywords can get an app suspended | Play Console Help, store listing and discovery |
| Title, icon and developer name: no emoji, emoticons or repeated special characters, no all-caps unless it is the brand, nothing indicating ranking, price or promotion | Play Console Help, metadata policy |
| Up to 8 screenshots per device type, at least two to publish; feature graphic 1024 × 500 px; the preview video may autoplay muted | Play Console Help, preview assets |
| Bad-behaviour thresholds: user-perceived crash rate 1.09% and ANR rate 0.47% overall, or 8% on one phone model. Above them Play may reduce visibility and show a warning | Android Developers, Android vitals |
| One default-graphics listing experiment, or up to five localized ones, at a time | Play Console Help, store listing experiments |

## Rules for fixes

- There is no hidden keyword field: terms can only live in the title, the short description and the full description, in natural sentences. Repeating a term to chase a density figure is the keyword spam the policy names; no density target is used here.
- A crash or ANR rate above the Android vitals thresholds is reported as a visibility problem next to the metadata findings, because Play may reduce exposure whatever the listing says.
