---
name: product-launch
description: Plan a product, app, game or store launch with readiness gates, phased rollout, Product Hunt and directory submissions and press pitches. Use for launches, not release QA or campaigns.
license: MIT
---

# Product Launch

## Use

Use when something is about to be made public and the work is to decide whether it is ready, in what phases it opens, where it is announced and to whom it is pitched: a new product, a major feature, an app or game release, a shop opening, a Product Hunt day, a round of directory submissions, a press pitch.

The technical go/no-go gate for the release artifact (smoke path, rollback, monitoring) belongs to `operations/release-checklist`. The ongoing campaign after launch belongs to `marketing/marketing-plan`. Store listing text belongs to `writing/app-store-copy` and store visuals to `design/app-store-assets`. If who the product is for is still open, `marketing/product-positioning` comes first.

## Domain inputs and blockers

- **What is launching**: a new product, a major update or a minor one. It sets the size of the effort.
- **Owned audience today**: email list size, community, followers. A launch with no owned audience plans the pre-launch around building one.
- **The date and what is fixed about it.**
- **Where visitors will land**, and whether that page exists yet.
- **For press**: what is new and true that a journalist could report.

Nothing can be submitted, checked or sent from here. Whether a directory is still live, whether a listing's link is followed, and who a journalist is are checked by the user or reported as not checked.

## Readiness gates

**Is the product ready to be shown?** Three tests:

- **Simple**: it does one thing.
- **Lovable**: someone would choose it; if nobody would be sorry to lose it, it is not there yet.
- **Complete**: within the scope chosen, the experience is whole.

Past that line, two delays look like diligence and are not: polishing in private, and adding one more feature. Name whichever is happening and recommend launching.

**Is there somewhere to send people?** Before any directory or press outreach, these are hard blockers, because a listing or article is only a link and needs a page that converts:

1. the product is publicly reachable;
2. a page states the price, even if the price is "free during beta";
3. a privacy policy and terms exist;
4. a logo in the formats listings ask for, real screenshots and a short demo video;
5. a page that states plainly what the product is and for whom, with one main heading;
6. for a directory campaign, honest comparison pages and use-case pages to link to (three of each is a working minimum).

Soft blockers: a template or resource library, and a group of early users willing to write reviews.

**Is the app wired to production?** When the product is an app still being wired to production on the user's own accounts (hosting, database, domain and DNS, email, auth, payments), that technical go-live is release work (`operations/release-checklist`); the launch waits for it.

## Phases and channels

Phases: internal (used inside the team only); alpha (a landing page with an early-access form); beta (a teaser and a waiting list); early access (invite the list in batches of 5 to 10%, or open to all at once); full launch (self-serve sign-up opens, charging starts, every channel announces). Each phase has one stated goal; skipping phases is fine when the goal of the skipped phase is already met.

**Channels come in three kinds.** Owned (email, blog, own community, website) is where everything leads. Rented (social platforms, app stores, video sites, forums): pick one or two and point them back to an owned channel. Borrowed (podcast guest slots, guest articles, partners with a complementary product, talks, creators, the communities the audience already uses, cross-promotion): use for reach the user does not have, and line it up weeks before the date.

**Size the announcement to the change**: a major update goes to every channel; a medium one to a segmented email and an in-app banner; a minor one to the changelog. Spacing small updates out shows the product is alive.

**After launch day**: an onboarding email to new sign-ups, a second mention in the regular newsletter, a comparison page, a section on the website, and follow-up with everyone who engaged.

**A launch that happened and produced little** is diagnosed, not repeated: too small an audience built beforehand, the wrong channel, a weak statement of value, poor execution on the day, or the wrong people reached. Find where the signups that did come arrived from, put more into that channel, turn the first users into testimonials, and set a 30-day recovery plan.

Read [references/product-hunt-and-directories.md](references/product-hunt-and-directories.md) when the plan includes a Product Hunt day, directory submissions or a business review site: planning logic, directory fit, the listing kit, checking each listing, and the plan's contents.

## Press

Press amplifies distribution; it rarely converts directly. Its value is links, legitimacy and material to quote. It is worth doing only when there is a real story (data only the user has, a point of view, a milestone, a customer's before and after), founder time for four to eight weeks, and a page to land on; without a story, do not pitch. When the launch includes press, read [references/press.md](references/press.md) for the angle, pitch, media list, follow-up and deliverable.

**If the launch goes wrong in public**: establish the facts, tell the affected people before anyone else, name one spokesperson, and publish a short holding statement that says when the next update comes and nothing yet about cause or scope, all within the first hour. A larger crisis is handled with `operations/crisis-communications`.

## Output

- **Launch plan**: the readiness verdict with each failed gate, the phases with a goal and date each, the channel list by kind, and three checklists (before, launch day, after).

## Constraints

- A platform's or store's launch rules (beta distribution, pre-registration, review times), ranking behaviour and a directory's policies come from its own current pages; community conventions are labelled as conventions.
- A public statement that involves a data breach, injury, a lawsuit or a regulator goes to a lawyer before anything is admitted or published.
- Do not plan paid votes, fake reviews or coordinated upvoting.
