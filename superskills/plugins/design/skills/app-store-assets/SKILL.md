---
name: app-store-assets
description: App Store and Google Play visual assets such as screenshot sequences, feature graphics and promo imagery built from real UI. Use for store visuals, not listing wording or project images.
license: MIT
---

# App Store Assets

## Use

Store screenshots, feature graphics, preview-video plans and promo imagery. Listing words (title, subtitle, description, caption wording at length) belong to `writing/app-store-copy`; an audit of a whole listing to `marketing/app-store-optimization`; images for a project's own site or README to `design/project-media`. An image model is used here only for backgrounds and atmosphere.

## Workflow

1. Identify platform, asset type, target audience and the single message each asset must communicate.
2. Verify current platform dimensions/rules when exact compliance matters; do not rely on remembered store specifications.
3. Build a visual hierarchy for **thumbnail/mobile viewing first**.
4. Use real product UI/features, captured from the product at high resolution. Simplify presentation if needed, but do not fabricate functionality, and do not have an image model draw the interface: it invents UI that will not match the app.
5. Keep headline copy short.
6. Design a screenshot **sequence**, not isolated posters: value -> key use cases -> trust/proof/control as relevant.
7. Export and review at actual store preview size: in iPhone search results the first three portrait screenshots stand side by side, each about 110 points wide. Captions and the key visual have to read there.

## Visual rules

- one focal message per frame, with a caption of about five to seven words;
- lead with the screens that show the core value; settings and onboarding screens do not take the first slots;
- readable typography and strong contrast;
- safe margins for devices/cropping;
- consistent device mockup, lighting and visual system across the set;
- UI must remain plausible and legible;
- no overcrowded compositions, invented ratings, reviews, user counts or notifications, and no UI the app cannot show; with no real proof yet, the trust slot shows a real control or guarantee (privacy, offline, export) instead;
- do not bake unnecessary localized text into background artwork;
- captions are written for each store language by its own habits, not translated word for word; one message may take different words in different languages;
- Apple device frames are licensed only for showing apps on Apple platforms: a Google Play set uses a neutral frame drawn for it;
- generated imagery is for backgrounds and atmosphere only: no interface, no logo and no readable text in it; arrows, callouts, logos and captions are added afterwards in a design tool;
- for a consistent set, settle the style on three or four trial images, keep the exact prompt as the template, and crop and label afterwards instead of regenerating;
- an icon carries no text and has a strong, recognizable shape.

## Output

Default:

- **Asset goal / sequence**
- **Layout direction** per asset
- **Headline/copy placeholders or options**
- **Visual elements / UI treatment**
- **Image-generation prompt** where external imagery is needed
- **Production / compliance checks**

If the user supplied an exact asset size, use it. Otherwise verify the current platform spec before giving precise dimensions.

## Production checks

- final canvas and file format match current platform requirements;
- text remains readable at store preview scale;
- no private/sensitive data in screenshots;
- screenshots show the current UI, and are redone after a redesign;
- no misleading feature, fake social proof or unsupported claim;
- App Store review (guidelines section 2.3, read December 2026): screenshots show the app in use, not only title art, a login page or a splash screen; a preview uses only screen capture of the app, with narration and overlays allowed; screenshots and previews carry no prices or terms and make clear which featured items need an in-app purchase; icons, screenshots and previews suit a 4+ audience even when the app is rated higher, and "For Kids" wording is reserved for the Kids category; no names, icons or imagery of other mobile platforms; account data shown is fictional; the rights to every element are held;
- a store preview may autoplay without sound, so it has to make sense muted;
- Google Play (preview-asset guidance, read December 2026): icon, feature graphic and screenshots suggest no store performance, ranking, accolade, testimonial, price or promotion ("Best", "#1", "Top", "New", "Sale", "Free", download counts) and no call to action such as "Download now"; a screenshot tagline covers at most 20% of the image; a preview video shows the real app within its first 10 seconds; Google Play's own awards are the exception;
- localized variants have enough layout flexibility;
- exported assets are checked on both large and small displays when relevant;
- every image of every store language and device comes from one configuration, so a caption or order change is one edit and a re-render, and the finished set is looked at on at least one phone and one tablet before upload.
