---
name: ecommerce-visual-copywriting
description: Turn product facts and evidence into ecommerce visuals — hero, PDP/A+, storyboard and in-image copy. Use for product images, PDP and listing visuals, not video scripts or storefront code.
---

# Ecommerce Visual Copywriting

Adapted from `feichanggege/ecommerce-visual-copywriting-skill` (MIT); see maintenance `sources.md` for attribution and what was left out.

## Use

Use when a product needs selling visuals: hero/main images, a PDP or detail page, an Amazon listing, A+ content or Brand Story, in-image copy, or image-generation prompts for any of those. Works across marketplaces and DTC stores (Taobao/Tmall, JD, Pinduoduo, Douyin, Xiaohongshu, WeChat Shop, Amazon, Shopify, TikTok Shop, Temu, Shopee, Lazada).

Short-video and livestream scripts, media buying, store operations and storefront code belong elsewhere: video scripts to `creative/knowledge-video` or `creative/promo-video`, ad campaigns to `marketing/paid-ads`, store implementation to `ecommerce/shopify-dev`, stock decisions to `ecommerce/inventory-reorder`.

## Before anything: the product name

Confirm the product name before drafting strategy or storyboard. If the user gave a name or a usable category name, use it as-is; do not replace it. If no name was given, ask once — "What is this product called? You can give me the name, or let me draft one from the images" — and wait. A name drafted from images is labeled "drafted from image, not the official name" and never gains material, process, origin or brand facts. No strategy or execution card is written until the name is answered or naming is authorized.

## Inputs and blockers

Ask once, in one round, for what is missing; unanswered preference questions fall back to stated defaults and work continues. Never re-ask a dimension already answered or visible in the materials.

- Product: what it is, platform/market, audience, use scene.
- Selling points: the 1–3 the user most wants, and which have certificates, test reports or parameters behind them.
- Evidence: packaging, spec sheets, certificates, test reports, brand material, product and packaging photos.
- Visual references: reference images, competitor material, brand palette.

Blockers stop a claim, not the whole job: missing certificate originals, missing product photos, facts that conflict between seller copy and the physical product (the physical product wins; ask). List them outside the draft as open items; never fill them with invented data.

## Evidence ledger

Every factual, numerical, performance or credential claim that could reach the final page goes in the ledger first:

| Claim | Source (file/page/image, SKU, market, conditions, date) | Status | Final handling |
| --- | --- | --- | --- |
| Directly supported by packaging, spec sheet or certificate | — | Confirmed | Usable as written |
| Directly derivable from a confirmed parameter | — | Grounded | May become a benefit; do not widen it |
| Needs a test, certificate, rule or approval | — | Needs proof | Rewrite neutrally, or delete and list as an open item |
| Treatment, guaranteed effect, fabricated endorsement | — | Forbidden | Never enters the draft |

Only Confirmed and Grounded enter final copy. A bare claim ("20kg load", "99%") with no traceable source is not used. Sources fall into four kinds — certificate, supplier statement, visual observation, guess — and only certificates, plus supplier statements cross-checked against parameters or the physical product, reach the final draft. Observation and guess stay in the notes. Presence of a feature is not proof of performance ("has a foot pad" does not become "stable, non-slip").

## Conversion driver

Do not default every product to pain-point copy. Pick one primary driver and at most one secondary:

| Driver | Typical products | Visual focus |
| --- | --- | --- |
| Look and feel | beauty, jewelry, home, gifts | material, light, proportion, packaging, mood |
| Pain point / efficiency | cleaning, storage, tools | problem scene, before/after, fewer steps |
| Rational / parameters | 3C, appliances, equipment | parameters translated, mechanism, specs, compatibility |
| Trust / evidence | food, tea, baby, high-ticket | origin, craft, certificates, tests, brand proof |
| Emotion / identity | fragrance, fashion, gifting, pets | scene, taste, ritual, identity |
| Price / bundle / promotion | Pinduoduo, Temu, Douyin, sets | what arrives, per-unit price, conditions, dates |

Then shape each selling point as Feature → Advantage → Benefit → Evidence. Keep at most three evidenced buying reasons (Top 3); fewer is fine, never pad to three. Price claims need currency, SKU, quantity, unit/bundle price, thresholds, audience, dates and shipping verified, or they are not written.

## Style Lock

Lock the look before writing details; every image in one set shares it:

- **Product identity**: packaging text, logo, colors, proportions, structure, material, key details that must not change.
- **Composition**: subject share, angle, whitespace, eye flow, whether people or props are allowed.
- **Color, light, type**: main/support/accent colors; natural, studio, hard or soft light; title/number/body hierarchy, mobile-first legibility.
- **Background and scene**: plain, studio, real scene, brand mood.
- **Reference fidelity**: with a reference image, list what must stay and what may change.
- **Negative constraints**: no added logos, accessories, textures, people, structures, efficacy symbols or invented details.

When the user uploads product or packaging photos, the real product in the photos is the authority; never reshape packaging, logo, flavor, spec or accessories to look better.

## Storyboard

One image answers one buying-decision question; the count follows the platform and the information load, not a fixed "5 images". Order follows the buyer's decision process: what is it → what does it do for me → why this one → why believe it → how to buy.

| Role | Decision question |
| --- | --- |
| Hero / KV1 | What product is this? |
| Benefit | What do I get from the key parameter or feature? |
| Proof | What evidence backs it? |
| Compare | Which option, on objective dimensions, without invented competitor data? |
| Scene | What does using it look like? |
| Spec / CTA | Specs, bundle, conditions, next step? |

**KV1 names the product first.** When overlay text is allowed, the main title itself states the product name or category word (a mood line cannot substitute for it); the selling point is the sub-line or omitted. Shrink to mobile width and cover the sub-line: if a stranger cannot name the product category from the product and title alone, the KV1 fails. Images without added text establish identity from the real product and its original packaging instead. PDP narrative runs hook → top benefits → mechanism/material/craft → scene → evidence → compare/choose → FAQ → specs/CTA, dropping modules that do not apply.

## Execution cards

One card per image or PDP module. Every card carries:

- **Visual task**: which decision question it answers.
- **Picture**: subject, composition, lens, background, material, light, information hierarchy.
- **In-image copy**: title plus supporting lines; short, specific, provable (see copy limits below).
- **Layout**: first eye landing, reading order, where numbers/evidence stand out, where disclaimers sit.
- **Image prompt**: self-contained — product structure/material, light, composition, whitespace, Style Lock, reference constraints, text rendering. No "same as above"; each prompt must work pasted alone into a fresh session.
- **Negative prompt**: no packaging distortion, logo errors, garbled text, added structures, malformed hands/bodies, style drift.
- **Evidence note**: source for any number, certificate, comparison or effect on that card.

**In-image copy limits** (internal baseline, not platform rules): hero — one title (≤12 Chinese characters / ≤6 English words) + at most two support lines (≤18 chars / ≤10 words each) + at most one number or evidence tag; PDP module — one title + at most three points. Count final strings exactly; over the limit, cut words or split the image, never shrink type to cram it in. On a 1080px canvas: title ≥72px, support ≥42px, disclaimers ≥36px; check at ~360px preview width. Citations, conditions and disclaimers that affect understanding sit next to the claim they qualify, not hidden at the bottom.

**Text rendering, one of two per card (default is the first):**

- **Blank layout (default)**: the prompt reserves a clean text area; copy is overlaid later by a designer or layout tool. Original packaging text and logos stay faithful; if fidelity fails, composite the original product photo.
- **Model-rendered text (exception)**: only when the user asks for it and the text is very short (≤8 Chinese characters or ≤6 English words, one title). The prompt quotes the exact string, language, font style, position and hierarchy. After generation, verify every character; any error, omission or garbled text fails and falls back to blank layout with later overlay.

**Copy quality check** (every line, before delivery): does it answer "what does this do for me, and why buy it" — if not, cut or rewrite; text adds what the picture cannot show (motion, occasion, feel, spec, pairing), never restates the picture; numbers carry a place, a feel or a comparison object, never a bare parameter as a headline; jargon stays in the spec area, the selling area speaks the buyer's language; FAQ answers only real questions for this product, with a definite judgment, and only when there is evidence to answer; bundle/quantity clarifications ("single item", "props not included") live in the spec table or a readable note, not in the selling copy.

## Compliance guardrails

- No absolute or superlative marketing ("best", "No. 1", "only", "100%") and no medical or efficacy promise without evidence; a disclaimer does not repair a forbidden claim.
- For China-market main and detail images, apply the conservative defaults of the PRC Advertising Law before writing copy: verify claims against the category and the material, keep citations (source, conditions, scope, time limit) visible next to the claim, and stop at a checklist plus a non-publishable structure draft when a required ad review (medical devices, health food, drugs) lacks approval material. Never work around the rules with homophones, pinyin, split characters or visual hints.
- High-risk categories get conservative treatment and a note that the target market's current law, regulation and platform rules govern: ordinary food, health food/dietary supplements, drugs and medical devices, health care, children's products.
- Platform rules expire: when a current size, banned word, category policy or main-image rule matters, verify the official source and record what was read and when; when it cannot be verified, mark it "unverified" and proceed on conservative principles.
- Facts and legality are separate checks: a fact being true does not make it lawful to advertise.

## Localization, not translation

Cross-border work localizes: keep the fact boundary, rewrite the expression, units, scenes, buying reasons and information density for the target market. A Chinese approval does not transfer overseas; each market's rules are re-checked. Units, plugs, voltage and sizes follow the real SKU.

## Self-review gate

Draft → self-review → rewrite → deliver, in the same pass. Score five dimensions 0–100, pass line 80 each, anchored on the conditions below; any dimension under 80 is rewritten (that dimension only), at most two rewrite rounds. After two rounds, deliver only what passed and list the rest outside the draft as open items with what is missing.

| Dimension | Pass conditions (all required for ≥80) |
| --- | --- |
| Evidence and compliance | Every fact, number and credential traces to the ledger; nothing "needs proof" is stated as fact; no placeholder or internal note in final copy; process/material/performance wording follows the source and matches the product photo |
| Conversion logic | Every image has its own decision task; Top 3 reasons are clear (fewer if evidence is short); KV1 names the product; copy passes the quality check above |
| Visual hierarchy | First eye landing is explicit; copy stays within the limits; product share is reasonable; mobile preview and type sizes are specified (or marked "to verify" for ungenerated images) |
| Consistency | Style Lock holds across the set; product identity matches the reference; type and tone are consistent |
| Executability | A designer or image model needs no guessing; every prompt is self-contained; every card states its text rendering and copy check; no "TBD" or "as above" |

Attach the self-review record to every final delivery:

```markdown
### Self-review
| Dimension | Score | Basis (one line: which pass conditions are met) | Rewritten |
|---|---|---|---|
| Evidence and compliance |  |  |  |
| Conversion logic |  |  |  |
| Visual hierarchy |  |  |  |
| Consistency |  |  |  |
| Executability |  |  |  |
- Rewrite rounds: 0 / 1 / 2
- Open items: none (or dimension, reason, what is missing)
```

## Constraints

- Never invent certificates, data, sales, reviews, certifications or efficacy; never present a guess as a fact.
- A draft is not a deliverable: no placeholder, internal note or "to confirm" survives into final copy — missing items are deleted from the copy and listed outside it.
- Do not publish or list anything; this skill plans and drafts visuals, it does not upload or release them.
- Platform rules, laws and category policies change; a rule that was true last month is verified again when it decides a claim.
