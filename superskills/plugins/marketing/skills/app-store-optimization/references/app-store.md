# Apple App Store

Read for every audit, fix or comparison that involves an App Store listing.

## What the store uses

| Fact | Source |
| --- | --- |
| Search matches the app name, subtitle, keywords and primary category, and also weighs downloads, ratings and reviews. The description is not in that list, so judge it for conversion | Apple Developer, App Store search |
| Name up to 30 characters, subtitle up to 30, keywords separated by commas without spaces, limited to 100 bytes according to App Store Connect Help (the same as 100 characters for Latin text; other scripts use more bytes per character and fit fewer terms); promotional text up to 170, editable without a new version, and it does not affect search ranking; the description changes only with a new version | Apple Developer, search and product page |
| Up to 10 screenshots; the first one to three show in search results when there is no app preview; up to three previews of up to 30 seconds, autoplaying muted | Apple Developer, product page |
| In-app events appear in search (each up to 31 days, up to 10 published). Up to 70 custom product pages, which can be given keywords so they appear in search. A product page test has up to three treatments of icon, screenshots and previews, for up to 90 days, one test at a time | Apple Developer, in-app events, custom product pages, product page optimization |

- In fetched App Store HTML the promotional text often runs together with the description. When they cannot be told apart, ask the user to confirm in App Store Connect.
- For non-Latin scripts, rely on the counter in App Store Connect to see how the keyword field counts.
- Avoiding the same word in more than one search field is practice, not verified with Apple; never state it as store behaviour.

## What Apple's review rejects in metadata

App Review Guidelines section 2.3, read October 2026: screenshots that show only title art, a login page or a splash screen instead of the app in use; previews that use anything other than screen capture of the app; in-app purchases not made clear in the description, screenshots and previews; a name over 30 characters or metadata packed with trademarks, other apps' names, prices or irrelevant phrases; a subtitle with unverifiable claims; icons, screenshots and previews that are not suitable for a 4+ audience even when the app is rated higher; names, icons or imagery of other mobile platforms; a generic "what's new" for a significant change; a wrong category. A fix proposed here must not create one of these.
