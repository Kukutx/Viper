---
name: marketing-copy
description: Write or edit landing page, ad, blog, newsletter or press release copy with proof for every claim and no AI-speak. Use for marketing text, not a page build, store listing or social post.
license: MIT
---

# Marketing Copy

## Use

Public marketing text, written or edited: home, landing, pricing, feature and about pages, ad headlines and descriptions, blog posts, newsletters, press releases and case studies; also copy that "reads like AI", is flabby, or needs a voice and risky-claim check before publishing.

App Store and Google Play fields belong to `writing/app-store-copy`. An email to one person belongs to `writing/business-email`; an automated series to `marketing/email-sequences`. Social posts and threads belong to `writing/social-content`; text inside the product to `writing/ux-copy`. Designing and building a whole landing page, with its structure and visual system, belongs to `design/landing-page-design`; this Skill owns the words when they are the deliverable. Chinese articles, technical blogs and notes that sell nothing belong to `writing/chinese-editing`. If nobody can say who the page is for or why the product is different, that is `marketing/product-positioning`.

## Domain inputs and blockers

- **The piece and its single action**: the content type and the one thing a reader should do next; for an ad, also platform and placement.
- **Audience and their objections**, the difference from alternatives, and the proof on hand (numbers, customer quotes, reviews). For a landing page or ad, where the traffic comes from, because the headline has to match it.
- **Brand voice**: a supplied one is applied, and the reply says so. Without one, write in a neutral professional voice rather than inventing a brand personality. Working out a voice from existing material belongs to `writing/brand-voice-guide`.
- **Missing facts are placeholders**: a proof point, differentiator, result or quotation that was not supplied is written as `[NEED: what is missing]`. Case-study results, customer quotations and a press release's spokesperson quotation are requested from the user, never composed.

## Writing rules

1. Clear beats clever. A specific number replaces "saves time"; the customer's own words from reviews, interviews and tickets replace the company's.
2. One page has one primary action; one section advances one argument.
3. **Swap test.** A sentence that would be just as true on a competitor's site is rewritten with the fact that makes it this product's, or marked `[NEED: differentiator]`.
4. **Call to action** = verb + what the reader gets + a qualifier when needed ("Start the free trial", "Get the full checklist"); "Submit", "Sign up", "Learn more", "Click here" and "Get started" say nothing.
5. Urgency and risk reducers ("no card required", "cancel any time") appear only when true.
6. No exclamation marks. Headlines may be bolder than the brand's usual tone; body text is plainer.

Read when the task needs it:

- [references/formats.md](references/formats.md): drafting a blog post, newsletter, landing page, press release or case study (shape, where the call to action sits), or a web page's title, meta description and keywords.
- [references/pages-and-refresh.md](references/pages-and-refresh.md): writing a whole page (page types, the opening beats, sections, the "Now you can…" test, two audiences), the extra editing passes, or refreshing an old page.
- [references/ad-creative.md](references/ad-creative.md): any set of ad variants, video hooks, a creative plan, assembled search ads, or a review of ads that ran.
- [references/review.md](references/review.md): reviewing copy for claim risk, clarity and the user's guide before publishing, and the review output.

## Editing passes

On existing copy, and on a new draft before delivery:

1. **So what.** Each claim is followed to its consequence for the reader; a feature gets a "which means" bridge.
2. **Prove it.** "Trusted by thousands", "industry-leading" and "customers love us" need the number, the source or the customer's own words. A claim with no proof is withdrawn or softened, not decorated.
3. **Specific.** What cannot be made specific is usually filler and is cut.
4. **Zero risk.** Around the action, look for friction, an unanswered objection, a missing trust signal, a true risk reducer left unstated, or a vague "contact us".
5. **Line edit.** Remove very, really, just and actually; inflated words go plain (list in ai-tells.md below); passive becomes active; a nominalization goes back to its verb; one idea per sentence, usually no more than 25 words; web paragraphs of two to four sentences.

## AI-sounding patterns

Check every piece, and a batch of ads as a whole. The fix is to go back to the fact and rewrite; a synonym only produces the next tell, and so does an invented number. Two or more patterns in one paragraph mean the paragraph is rewritten, not patched. Handling, word lists and replacements for stock openings: [references/ai-tells.md](references/ai-tells.md) (English; for Chinese copy the patterns are in `writing/chinese-editing`, when it is installed).

- **Contrast reveal**: "It's not X. It's Y.", "Not just X, but Y", "You don't need X. You need Y."
- **Stacked negatives**: "No X, no Y, no Z."
- **Trailing add-on**: a clause tacked on after a comma that only restates.
- **Self-answered question, colon reveal**: "The result? …", "Here's the thing: …"
- **Stock phrases**: "Say goodbye to…", "Unlock the power of…", a generic "POV:" or "Stop scrolling" opener with nothing specific after it, "Get started today" as the action.
- **Placeholder adjectives** standing in for a fact: seamless, robust, powerful, streamline, empower.
- **Dashes**: any in a headline, subhead, call to action, ad, post or subject line; more than one or two a page in long copy.

Limits per section: one sentence fragment and one list of three; a batch varies its sentence shapes. These are not tells and stay: a real question in an FAQ, one true "no card required" beside the action, a list of three when there are exactly three things, a clause after a comma that adds a new fact.

## Output

- **Draft**: the copy by section; two or three alternative headlines and calls to action, each with its reason; meta title and description for a web page; every `[NEED: …]` listed at the end. Ads are grouped by angle with a character count per line.
- **Edit**: the revised copy, then the changes grouped by pass, so the author can accept or reject them.

## Constraints

- Statistics, testimonials, awards, customer names and results come only from the user. Invented proof damages trust and creates legal exposure: in the US, for example, the FTC's rule on consumer reviews and testimonials bans fake or AI-generated testimonials.
- Ad and channel character limits come from the platform's current specification, not memory, because an exceeded limit silently truncates: count every line and give a trimmed version of any line over.
- Pricing, guarantee and legal wording keeps its meaning even when it reads badly; mark it for its owner.
