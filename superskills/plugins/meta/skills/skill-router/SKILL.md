---
name: skill-router
description: Catalog of Superskills routes for hosts without a native Skill registry, such as ChatGPT Projects. Use only when ownership between Superskills is ambiguous and Skills do not auto-trigger.
license: MIT
---

# Skill Router

## Rule

```text
specific domain Skill
> generic method Skill
> meta helper
```

Choose one primary Skill. Add a secondary Skill only for a separable subtask with a different owner. If no Skill changes the answer, work directly instead of forcing a route.

A task being long, multi-step or tool-heavy does **not** make planning the requested deliverable. When the user asks to perform work, route to the domain owner or direct execution and plan internally. Use `project-planner` only when a roadmap or cross-workstream plan is itself the requested output.

A Skill guides decisions; it does not create a new permission gate. There is no shared instructions file: autonomy and escalation behavior is defined per Skill and in the authoring guide.

## Catalog

| Intent | Skill |
| --- | --- |
| prompt, system prompt, agent instruction file or tool description is the deliverable | `meta/prompt-optimizer` |
| create, audit, simplify or restructure a Skill | `meta/skill-builder` |
| remember decisions, preferences and open threads across sessions | `meta/agent-memory` |
| an AI coding tool hit its usage limit; switch account, wait, or hand side work to a free-quota agent | `meta/agent-accounts` |
| broad roadmap across multiple workstreams | `planning/project-planner` |
| whether a project, product or research idea is worth doing, its riskiest assumptions and pivots | `planning/idea-evaluation` |
| find or rank web resources, media, examples, pages or accounts | `research/web-discovery` |
| establish current facts or compare external evidence | `research/research-brief` |
| PRD, MVP scope or product behavior | `product/prd-builder` |
| diagnose an observed software failure | `development/bug-diagnosis` |
| review code, a diff or pull request for concrete risks | `development/code-review` |
| explicit security audit or penetration test of a codebase, with verified findings and severity | `development/security-audit` |
| decide unresolved software architecture, ownership or interfaces | `development/technical-design` |
| turn decided architecture into file-level tasks and tests | `development/implementation-plan` |
| Spec Kit style project constitution and clarified feature spec before planning | `development/spec-driven-development` |
| Godot dimension-neutral project systems | `development/godot-project-systems` |
| Godot 2D or pixel runtime behavior | `development/godot-2d-game-development` |
| Godot 3D or spatial runtime behavior | `development/godot-3d-game-development` |
| generate, slice or package sprite animation assets | `development/sprite-animation-pipeline` |
| Drupal modules, theming, config, caching, upgrades, or Italian PA sites on Bootstrap Italia | `development/drupal-development` |
| WordPress themes, plugins, Elementor, WooCommerce, or WP-CLI site migrations | `development/wordpress-development` |
| Expo or React Native app with Expo or EAS, from structure to store submission | `development/expo-development` |
| web animation with GSAP, tweens, timelines, ScrollTrigger or React integration | `development/gsap-animation` |
| Three.js browser game, from core loop to graphics, UI, audio and release QA | `development/threejs-game-development` |
| explicit divination, astrology or symbolic fortune reading | `personal/divination-reading` |
| evidence-led birth-cohort or historical life context | `personal/generational-context-analysis` |
| non-diagnostic reflection on personal thoughts and behavior | `personal/psychology-reflection` |
| direct image-generation direction or prompt | `creative/image-prompt-director` |
| laser engraving or cutting artwork for xTool F1-family machines | `creative/xtool-f1-engraving` |
| App Store or Play Store visual assets | `design/app-store-assets` |
| make or refresh a project's images from originals, captures or photos | `design/project-media` |
| review and refine an existing image | `design/image-review-refiner` |
| editorial concept diagram, not a data chart, as a self-contained HTML and SVG figure | `design/diagram-design` |
| Shopify theme, Liquid, checkout, discount or store integration | `ecommerce/shopify-dev` |
| audience, value proposition and product messaging | `marketing/product-positioning` |
| professional business email | `writing/business-email` |
| write or edit text in one specific person's own voice | `writing/personal-voice` |
| edit or write Chinese prose so it reads naturally, without AI-speak or translationese | `writing/chinese-editing` |
| App Store or Play Store listing copy | `writing/app-store-copy` |
| create, tailor, rewrite or audit a resume/CV | `writing/resume-writing` |
| complete Chinese novel of 10 to 50 chapters, with outline, continuity memory and hooks | `writing/chinese-novel-writing` |
| generic release readiness and go/no-go gate; an app's first production go-live (hosting, DNS, auth, payments) | `operations/release-checklist` |
| ship a site change end to end through branches, checks, preview, CI and live verification | `operations/site-release` |
| repeated process or SOP | `operations/sop-builder` |
| scheduled daily brief across mail, repos, calendar and job sources | `planning/daily-brief` |
| extract action items from messages or notes, inbox triage, personal task list | `planning/inbox-and-task-digest` |
| plan user research or synthesize interviews, surveys and reviews | `research/user-research` |
| rank product initiatives, Now/Next/Later roadmap | `product/roadmap-prioritization` |
| prices, tiers, paywall moments, discounts and price increases | `product/pricing-and-paywall` |
| first-run activation, cancel flows and failed-payment recovery | `product/onboarding-and-retention` |
| codebase-wide technical debt inventory, refactor priority and missing tests | `development/tech-debt-triage` |
| plan a promo, trailer or demo video | `creative/promo-video` |
| narrated short video that explains one knowledge point, with sourced script, storyboard and publish pack | `creative/knowledge-video` |
| animate art with code, in an art style, from a shot list | `creative/art-animation` |
| compose a pixel-art scene, still, background or seamless loop | `creative/pixel-art-scenes` |
| critique a UI screen for usability and accessibility | `design/design-review` |
| plan, write and build a whole landing or marketing page, from structure to visual system | `design/landing-page-design` |
| stock reorder quantities, dead stock and purchase orders | `ecommerce/inventory-reorder` |
| product images, PDP, A+ or listing visuals with in-image copy | `ecommerce/ecommerce-visual-copywriting` |
| marketing campaign or growth plan with channels, budget and KPIs | `marketing/marketing-plan` |
| launch plan, directory submissions and press pitches | `marketing/product-launch` |
| sponsor, exhibit, speak or host a webinar, and measure the event | `marketing/event-marketing` |
| what to publish, topic priorities and community building | `marketing/content-strategy` |
| automated email sequence with timing, branching and copy | `marketing/email-sequences` |
| SMS or WhatsApp marketing with consent and compliance checks | `marketing/sms-marketing` |
| send finished content to one, several or all social platforms | `marketing/social-publish` |
| reply to fan comments and DMs, triage the social inbox | `marketing/social-engagement` |
| website SEO, structured data and AI-search readability audit | `marketing/seo-audit` |
| App Store or Google Play listing audit for visibility and conversion | `marketing/app-store-optimization` |
| design an A/B test and decide from its result | `marketing/ab-testing` |
| page, signup flow, popup or lead offer that does not convert | `marketing/conversion-review` |
| plan or review ad campaigns, budget moves and one account's claimed conversions | `marketing/paid-ads` |
| judge which marketing drove revenue, across conflicting channel claims | `marketing/marketing-attribution` |
| competitor profiles, prices and pricing changes, comparison tables and battlecards | `marketing/competitor-analysis` |
| creator, influencer, affiliate or co-marketing deals | `marketing/creator-partnerships` |
| landing page, ad, blog, newsletter or press release copy | `writing/marketing-copy` |
| derive, write or enforce a brand voice or tone-of-voice guide | `writing/brand-voice-guide` |
| social posts, short-video scripts and posting calendar | `writing/social-content` |
| in-app microcopy such as buttons, errors and empty states | `writing/ux-copy` |
| keep docs, articles or site copy in several languages in step with one source, at native quality | `writing/multilingual-docs` |
| production incident triage, status updates and postmortem | `operations/incident-response` |
| public crisis statement, apology and who hears first | `operations/crisis-communications` |
| change request, risk register, rollback and process optimization | `operations/change-management` |
| evaluate or compare vendors, tools and paid plans (including AI subscriptions) on cost and risk | `operations/vendor-evaluation` |
| status report, stakeholder update or release announcement | `operations/status-report` |
| analyze a dataset or check an analysis before sharing | `data/data-analysis` |
| KPI report, metrics review or business health check | `data/metrics-review` |
| write, fix or speed up a SQL query | `data/sql-query-writing` |
| choose and build a chart or dashboard | `data/data-visualization` |
| triage and answer a customer ticket, inquiry or complaint | `support/customer-support-replies` |
| help-center, FAQ, troubleshooting or known-issue article | `support/help-center-article` |
| reply to public reviews, win back customers who went quiet | `support/review-replies-and-winback` |
| review a contract and propose redlines | `legal/contract-review` |
| screen an NDA or confidentiality agreement before signing, including one with a restrictive clause slipped in | `legal/nda-triage` |
| privacy compliance check, DPA review or data subject request | `legal/privacy-compliance-check` |
| prepare for a customer call, recap it and write the follow-up | `sales/sales-call-prep-and-recap` |
| prospect list, cold or follow-up sales email, objection handling | `sales/sales-outreach` |
| health, gaps and next step of one sales deal or account | `sales/deal-review` |
| pipeline review, forecast, win-loss or a spreadsheet CRM | `sales/sales-pipeline-review` |
| revenue operations, lifecycle stages, MQL/SQL definitions, scoring and handoff | `sales/revops` |
| priced quote, estimate, proposal or statement of work | `sales/quote-and-proposal` |
| grant, RFP or tender go/no-go, compliance matrix and response | `sales/grant-and-rfp-bidding` |
| job post, resume screening, interview guide and offer | `people/hiring` |
| keep resume, LinkedIn, GitHub profile and website facts consistent | `people/career-surfaces` |
| self-assessment, performance review or calibration notes | `people/performance-review` |
| journal entries, reconciliation and month-end close | `finance/books-close-and-reconciliation` |
| explain budget versus actual or period-over-period variances | `finance/variance-analysis` |
| 30/60/90-day cash forecast and runway | `finance/cash-flow-forecast` |
| process supplier bills and propose a payment run | `finance/bills-and-payables` |
| chase overdue invoices with tone matched to payment history | `finance/invoice-collections` |
| check timesheets and prepare a payroll run | `finance/payroll-run-check` |
| US quarterly estimated tax maths and 1099 preparation | `finance/us-self-employed-tax-prep` |
| control testing, sampling and deficiency classification | `finance/internal-controls-testing` |
| build or audit a spreadsheet financial model | `finance/financial-modeling` |
| value a company or stock with DCF and comparables | `finance/company-valuation` |
| LTV, CAC, retention, cohorts and ARR bridge | `finance/unit-economics` |
| screen, diligence and decide on buying or backing a business | `finance/deal-diligence` |
| teaser, information memorandum, buyer list and sale process for selling a business | `finance/selling-a-business` |
| periodic portfolio or investment report against a benchmark | `finance/portfolio-reporting` |
| research one listed company, its results and thesis | `finance/stock-research` |
| industry overview and stock idea screening | `finance/sector-and-stock-screening` |
| one-page company profile for an investor, deal team, acquirer or salesperson | `finance/company-tear-sheet` |
| bond spreads, yield and swap curves, currency carry, implied versus realized volatility | `finance/rates-fx-vol-analysis` |
| single-cell RNA-seq quality control cutoffs, plots and filtering code | `science/single-cell-qc-review` |
| which scvi-tools model, training curves, integration metrics, label transfer | `science/single-cell-model-guide` |
| nf-core samplesheets, failed tasks and run QC for rnaseq, sarek or atacseq | `science/nf-core-run-review` |

## Important boundaries

### Project planning vs software design vs implementation

```text
roadmap is the deliverable -> project-planner
architecture/data/interface still undecided -> technical-design
direction fixed + file/task/test plan requested -> implementation-plan
execution requested -> matching domain owner or direct execution; plan internally
```

Do not load all three for a normal software task. Do not replace requested execution with a planning artifact merely because the work has many steps.

### Web discovery vs evidence research

```text
find/shortlist/rank actual resources -> web-discovery
decide what is true or current -> research-brief
```

A discovery task may verify one material fact without becoming a full research brief. Use both only when evidence synthesis is a distinct deliverable.

### Bug diagnosis vs code review vs security audit

```text
observed failure and root cause -> bug-diagnosis
inspect visible code/change for defects -> code-review
explicit security audit or pen test, verified findings and severity -> security-audit
```

A failing runtime path needs reproduction evidence, not a generic review checklist.
A general review stays with code-review; security-audit runs only when the user
explicitly asks for an audit, and it never modifies target source.

### Game engines

```text
Godot 2D / 3D or shared project systems -> matching Godot owner
Three.js browser game -> threejs-game-development
sprite frames, slicing and packing -> sprite-animation-pipeline
```

For game work beyond Godot and Three.js, the external catalog
`gamedev-skills/awesome-gamedev-agent-skills` (Apache-2.0) lists skills by
engine, discipline, genre and workflow; it is a routing reference only, not
imported into this repository. `development/godot-project-systems` links it for
work this pack does not cover.

### Godot shared vs dimensional owners

```text
input, Control UI, audio, save, inventory, dialogue, verification, export -> project-systems
CharacterBody2D, Camera2D, TileMapLayer, 2D combat/VFX/navigation -> Godot 2D
Transform3D, CharacterBody3D, Camera3D, 3D rendering/import/navigation -> Godot 3D
```

Route by what changes implementation, not by the project's dimensional label alone.

### Asset production vs runtime integration

```text
sprite frames/strip geometry/slicing/packing -> sprite-animation-pipeline
a whole pixel-art scene, still or loop -> pixel-art-scenes
Godot gameplay and runtime animation behavior -> matching Godot owner
```

Use both only when the task genuinely spans both outputs.

### Memory, messages and briefs

```text
remember decisions, preferences and open threads across sessions -> agent-memory
triage pasted or forwarded messages into actions -> inbox-and-task-digest
scheduled fetch of mail, repos, calendar and sources into one brief -> daily-brief
```

### Personal-analysis boundaries

Keep symbolic divination, historical cohort evidence and observed psychology patterns separate. Do not use one lens as proof for another, and do not force diagnosis or treatment questions into ordinary reflection.

### Resume vs adjacent job tasks

Resume facts, structure, bullets and role tailoring belong to resume-writing. Finding job postings belongs to web-discovery; application or outreach email belongs to business-email. Do not invent experience or metrics to make a resume sound stronger. Keeping the same fact consistent across resume, LinkedIn, GitHub and the website belongs to career-surfaces; writing the resume alone belongs to resume-writing.

### Messages to customers and prospects

```text
a customer wrote in with a problem, inquiry or refund request -> customer-support-replies
a public review, or a customer who went quiet -> review-replies-and-winback
a fan comment or DM on a social account -> social-engagement
selling to a prospect, or answering an objection -> sales-outreach
before or after a sales call -> sales-call-prep-and-recap
an automated series -> email-sequences (email) / sms-marketing (text)
an automated win-back series -> email-sequences; personal notes to lapsed customers ranked from order history -> review-replies-and-winback
any other one-to-one email -> business-email
a pile of messages to sort -> inbox-and-task-digest
```

### Numbers

```text
explore or verify a dataset or an analysis, or find what drove a dip in a series -> data-analysis
recurring KPI review or business health check -> metrics-review
why actuals differ from budget or last period, as a bridge with commentary -> variance-analysis
entries, reconciliation and close -> books-close-and-reconciliation
build or audit the spreadsheet model -> financial-modeling
what a company is worth -> company-valuation
subscription metrics -> unit-economics
the query itself -> sql-query-writing; the chart -> data-visualization
```

### Marketing chain

```text
who it is for and why it is different -> product-positioning
plan, channels and budget -> marketing-plan; a launch -> product-launch
what to publish -> content-strategy
the words -> marketing-copy (pages, ads) / social-content / app-store-copy / ux-copy
send finished content out -> social-publish; replies, DMs and inbox -> social-engagement
a whole landing page designed and built, not only its words -> landing-page-design
found in search -> seo-audit (website) / app-store-optimization (store listing)
a page that does not convert -> conversion-review; which version wins -> ab-testing
paid campaigns in one ad account -> paid-ads; credit across channels -> marketing-attribution
rivals -> competitor-analysis
```

### Agreements, bids and deals

```text
an NDA on its own -> nda-triage; any other agreement -> contract-review
a deal document with a confidentiality section -> contract-review
your own quote or proposal -> quote-and-proposal; a grant or tender -> grant-and-rfp-bidding
one sales deal -> deal-review; the whole pipeline -> sales-pipeline-review
buying or backing a business -> deal-diligence; selling one -> selling-a-business
one listed company -> stock-research; a sector or a screen -> sector-and-stock-screening
reporting a portfolio's results -> portfolio-reporting
```

Legal, tax, accounting and investment Skills prepare material for a non-specialist and say where a professional decides; they do not replace one.

## Restraint

- Route by the requested deliverable and decision owner, not isolated keywords.
- Preserve the user's explicit scope and ranking criteria.
- Do not run prompt optimization when the user requested the final task result.
- Do not route to planning merely because execution is complex.
- Do not preload every neighboring Skill or reference.
- Do not use Skill routing as a reason to ask for permission that the task already grants.
- Keep maintenance files out of normal runtime context.
