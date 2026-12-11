---
name: ecommerce-visual-copywriting
description: Turn product facts and evidence into ecommerce visuals — hero, PDP/A+, storyboard and in-image copy. Use for product images, PDP and listing visuals, not video scripts or storefront code.
license: MIT. LICENSE.txt has the upstream notices
---

# Ecommerce Visual Copywriting

## Use

Selling visuals for marketplaces and DTC stores (Taobao/Tmall, JD, Pinduoduo, Douyin, Xiaohongshu, WeChat Shop, Amazon, Shopify, TikTok Shop, Temu, Shopee, Lazada): hero/main images, PDP or detail pages, Amazon listing, A+ and Brand Story images, in-image copy, and image-generation prompts for them. This Skill plans and drafts; it does not upload, list or publish. A product video goes to `creative/promo-video` and a short-video post to `writing/social-content`; livestream scripts are outside this library. Ad campaigns to `marketing/paid-ads`, store code to `ecommerce/shopify-dev`, stock decisions to `ecommerce/inventory-reorder`.

## Product name first

A name or usable category name the user gave is used as-is, never replaced. Without one, ask once ("What is this product called? You can give me the name, or let me draft one from the images") and write no strategy or card until it is answered or naming is authorized. A name drafted from images is labeled "drafted from image, not the official name" and never adds material, process, origin or brand facts.

## Inputs and blockers

Inputs that change the result: platform/market, audience and use scene; the 1–3 selling points the user wants most and the evidence behind each (packaging, spec sheets, certificates, test reports, brand material, product and packaging photos); reference images, competitor material, brand palette.

Blockers stop a claim, not the job: missing certificate originals, missing product photos, seller copy that conflicts with the physical product (the product wins; ask). They are listed outside the draft as open items.

## Evidence ledger

Every factual, numerical, performance or credential claim that could reach the page is logged first as Claim | Source (file/page/image, SKU, market, conditions, date) | Status | Final handling:

- **Confirmed**: stated by packaging, spec sheet or certificate; usable as written.
- **Grounded**: directly derivable from a confirmed parameter; may become a benefit, never widened.
- **Needs proof**: needs a test, certificate, rule or approval; rewritten neutrally, or deleted and listed as an open item.
- **Forbidden**: treatment, guaranteed effect, fabricated endorsement; never drafted.

Only Confirmed and Grounded reach final copy. Of the four source kinds (certificate, supplier statement, visual observation, guess), only certificates and supplier statements cross-checked against parameters or the physical product count; observation and guesses stay in the notes, and a bare figure ("20kg load", "99%") with no traceable source is not used. A feature is not proof of performance ("has a foot pad" does not become "stable, non-slip"). No certificate, data, sales figure, review or efficacy is invented, and no guess is presented as fact.

## Conversion driver

Pick one primary driver and at most one secondary; pain-point copy is not the default. Driver (typical products → visual focus):

- Look and feel (beauty, jewelry, home, gifts → material, light, proportion, packaging, mood)
- Pain point / efficiency (cleaning, storage, tools → problem scene, before/after, fewer steps)
- Rational / parameters (3C, appliances, equipment → translated parameters, mechanism, specs, compatibility)
- Trust / evidence (food, tea, baby, high-ticket → origin, craft, certificates, tests, brand proof)
- Emotion / identity (fragrance, fashion, gifting, pets → scene, taste, ritual, identity)
- Price / bundle / promotion (Pinduoduo, Temu, Douyin, sets → what arrives, per-unit price, conditions, dates)

Each selling point is shaped Feature → Advantage → Benefit → Evidence; keep at most three evidenced buying reasons, fewer when evidence is short, never padded. A price claim is written only with currency, SKU, quantity, unit/bundle price, thresholds, audience, dates and shipping verified.

## Storyboard

One image answers one buying-decision question, in the buyer's order (what is it → what does it do for me → why this one → why believe it → how to buy); the image count follows the platform and information load, not a fixed five. Roles: Hero/KV1 (what product is this?), Benefit (what do I get from the key parameter or feature?), Proof (what evidence backs it?), Compare (which option, on objective dimensions, with no invented competitor data?), Scene (what does using it look like?), Spec/CTA (specs, bundle, conditions, next step?).

**KV1 names the product.** With overlay text, the main title states the product name or category word (a mood line cannot substitute) and the selling point is the sub-line or omitted; without added text, the real product and original packaging carry identity. It fails if, at mobile width with the sub-line covered, a stranger cannot name the category. A PDP runs hook → top benefits → mechanism/material/craft → scene → evidence → compare/choose → FAQ → specs/CTA, dropping modules that do not apply.

## Execution cards

One card per image or PDP module: visual task (its decision question); picture (subject, composition, lens, background, material, light, information hierarchy); in-image copy; layout (first eye landing, reading order, where numbers, evidence and disclaimers sit); image prompt and negative prompt; evidence note for any number, certificate, comparison or effect. Uploaded product or packaging photos are the authority for identity: packaging, logo, flavor, spec and accessories are never reshaped to look better.

- Read [references/style-and-prompts.md](references/style-and-prompts.md) before writing picture specs or image prompts: Style Lock, self-contained prompts, negative prompts, text rendering.
- Read [references/copy-and-review.md](references/copy-and-review.md) before writing final in-image copy and before delivering: copy limits, type sizes, the copy check and the self-review gate whose record every final delivery carries.

## Compliance

- No absolute or superlative marketing ("best", "No. 1", "only", "100%") and no medical or efficacy promise without evidence; a disclaimer does not repair a forbidden claim. A true fact is not thereby lawful to advertise.
- A product whose ads need review approval (medical devices, health food, drugs) and lacks the approval material gets a checklist plus a non-publishable structure draft, not finished copy.
- Platform rules and category policies expire: when a current size, banned word, category policy or main-image rule decides a claim or layout (some marketplaces allow no added text on the main image), check the official source and record what was read and when; if it cannot be verified, mark it "unverified" and proceed conservatively.
- Read [references/compliance-and-localization.md](references/compliance-and-localization.md) before writing copy for China-market images, a regulated or high-risk category (food, health food and supplements, drugs, medical devices, health care, children's products), or a market other than the source copy's.
- Final copy carries no placeholder, internal note or "to confirm"; missing items are cut from the copy and listed outside it.
