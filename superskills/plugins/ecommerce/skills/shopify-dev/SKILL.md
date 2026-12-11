---
name: shopify-dev
description: Shopify themes, Liquid, sections, store settings, checkout and discount customization and app integration, native-first. Use for Shopify stores, not WooCommerce or product images.
license: MIT
---

# Shopify Development

## Use

Use for work inside a Shopify store: theme and Liquid changes, sections and blocks, admin configuration, checkout, discount, shipping and payment customization, metafields, and app or API integration.

A WooCommerce or other WordPress store belongs to `development/wordpress-development`. Product images and in-image copy belong to `ecommerce/ecommerce-visual-copywriting`; what and how much stock to reorder to `ecommerce/inventory-reorder`. Generic frontend or backend work that does not touch Shopify goes to the matching development Skill.

## Find the layer, then go native-first

Name the layer before proposing anything: admin setting, theme editor setting, theme code (Liquid, CSS, JS), app, Admin or Storefront API, checkout or platform constraint. Then take the first option that solves the problem:

1. a Shopify-native setting or feature;
2. what the current theme already offers (sections, blocks, settings);
3. a small theme change;
4. an app already installed;
5. a new app or dependency, only when the above cannot do it, with its cost and data access stated.

Inspect the current theme and store setup before proposing a rewrite; the theme's version, whether it is an Online Store 2.0 theme with JSON templates, and what apps inject decide where a change goes.

## Platform facts that change the approach

Shopify retires extension points on fixed dates. Read on shopify.dev and the Shopify Help Center (2026-12); check the current changelog before relying on any of them for a new build:

- **Shopify Scripts no longer run** (stopped 2026-06-30; editing ended 2026-04-15). Discount, shipping and payment logic is built with Shopify Functions, through discount settings or an app.
- **checkout.liquid, additional scripts and script tags on checkout pages are retired.** Checkout, Thank you and Order status changes use checkout UI extensions, checkout branding settings, and web pixels or customer events for tracking; old tracking snippets pasted into those pages need moving.
- **Theme work targets Online Store 2.0**: JSON templates, sections and blocks configurable in the theme editor, and app blocks from theme app extensions rather than code injected into theme files, so merchants can move and remove features without editing code and theme updates do not wipe them.
- **API work uses a dated API version and the GraphQL Admin API.** REST Admin is legacy, and new public apps for the App Store must use GraphQL (since 2025-04). Shopify releases versions quarterly and retires old ones, so the version in use is checked against the release calendar.

## Working rules

- Work on a duplicate or development theme, never the live theme directly; the published theme stays the rollback.
- Prefer a new snippet, section or block over editing vendor theme files, so a theme update can be taken; when a vendor file must change, record the change so it can be re-applied.
- Plan, market, checkout and app capabilities are checked against current Shopify documentation before a definitive "it can" or "it can't".
- Store data, payments, customer information and app permissions get their security, privacy and migration impact stated.

## Output

- **Recommended path** and the layer it lives in
- **Where to change it**: setting path, or file and template
- **Code or configuration steps**
- **Platform limitation or trade-off**, when relevant
- **Validation and rollback**: the templates, devices and markets checked, and how to undo

Mention an app only when it is genuinely the better path, or as a clearly secondary option.

## Completion

Done when the change is shown working on every affected template, on mobile and desktop, and in each affected market or language, in the theme editor preview or a development theme; the theme editor still loads the edited sections; and the rollback step is written down.
