---
name: app-store-copy
description: App Store and Google Play listing copy (title, subtitle, descriptions, promotional text, captions, What's New, keywords) from real features. Use for store wording, not visuals or ASO audits.
license: MIT
---

# App Store Copy

## Use

Use when the deliverable is store wording: name, subtitle or short description, long description, promotional text, screenshot captions, What's New or keyword direction.

If the audience, core problem or differentiated value is still unresolved, that is `marketing/product-positioning`; do not invent positioning to fill the gap. Screenshot sequence and composition belong to `design/app-store-assets`; scoring a live listing for search visibility and conversion belongs to `marketing/app-store-optimization`.

## Field limits

Copy that does not fit is cut by the console or rejected, so count every field and give the count. Limits as checked in 2026-12; they change, so re-check App Store Connect Help ("App information", "Platform version information") and Play Console Help ("Best practices for your store listing") when exact compliance matters.

| Field | App Store | Google Play |
| --- | --- | --- |
| Name / title | 30 characters | 30 characters |
| Subtitle / short description | 30 characters | 80 characters |
| Promotional text | 170 characters; changes without a new version | no such field |
| Description | 4,000 characters | 4,000 characters |
| Keywords | 100 **bytes**, so Chinese or Japanese keywords fit far fewer characters | no field; write terms into the text naturally, never as a list |
| What's New | 4,000 characters | release notes; take the limit from Play Console |

## Metadata rules that cause rejection

- **Apple** (App Review Guideline 2.3.7): no trademarked terms, other apps' names, prices or irrelevant phrases in any metadata; the subtitle does not reference other apps or make unverifiable claims. Guideline 2.3.12: What's New describes significant changes specifically; generic text is accepted only for simple bug fixes, security and performance updates.
- **Google Play** (Metadata policy): title, icon and developer name carry no emoji, emoticons, repeated special characters or all caps (unless the brand is written that way), and nothing about store performance or rank ("#1", "App of the year", "Popular"), price or promotion ("10% off", "free for limited time"), or Play programmes ("Editor's choice", "New"). The short description avoids pricing and ranking claims such as "free" or "best". No unattributed or anonymous testimonials anywhere in the listing.

## Writing

- Lead with the concrete user benefit; features are the evidence.
- Use only features the user supplied or that can be verified, and describe each only as far as the user described it. Behaviour they did not state (a widget that shows progress or starts a session, features that trigger each other) and experience claims ("界面简洁", "打开就能开始") go to a "to confirm" list instead of the copy.
- Keep discovery copy, screenshot captions and release notes separate. A caption carries one benefit and stays short enough to read on a thumbnail; detail belongs in the description.
- Release notes say what the user can now do and what was fixed. "Bug fixes and improvements" and internal ticket numbers say nothing. A required update says who is affected, what they must do and from when.
- Each market gets its own terms and tone, and its own count: translated text changes length, and keywords change byte size.
- Privacy and regulated claims match actual product behaviour and the app's privacy disclosures.

## Output

Only the fields the user asked for, each with its count against the limit. Add the "to confirm" list and any claims to avoid. A request for one field gets one field.

## Completion

Before returning, reread every sentence against the supplied feature list: each one either restates a supplied fact or is moved to "to confirm". No invented features, ratings, awards, user numbers, reviews or performance claims remain, and every field is within its limit.
