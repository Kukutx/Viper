# Skill 一览

给人浏览的 Skill 索引：每个分类插件一节，列出每个 Skill 的文件夹、`SKILL.md` 的标题和 frontmatter 里的 `description`。

下方表格由 `tools/build_manifests.py` 从各分类的 `plugin.json` 和各 Skill 的 `SKILL.md` 生成，`python3 tools/sync_adapters.py` 写入，过期会被 `python3 tools/check.py` 拒绝；不要手改生成区，改 `SKILL.md` 或 `plugin.json` 后重新生成。它不是第二份手写目录：唯一手写、也是唯一用于路由的目录是 Router 的 `## Catalog`（[`plugins/meta/skills/skill-router/SKILL.md`](../plugins/meta/skills/skill-router/SKILL.md)）。

<!-- BEGIN GENERATED: skill index (tools/build_manifests.py) -->
共 19 个插件、127 个 Skill。标 † 的 25 个改编自其他项目，† 链接到随 Skill 分发的 `LICENSE.txt`（上游许可声明）。

[creative](#creative) · [data](#data) · [design](#design) · [development](#development) · [ecommerce](#ecommerce) · [finance](#finance) · [legal](#legal) · [marketing](#marketing) · [meta](#meta) · [operations](#operations) · [people](#people) · [personal](#personal) · [planning](#planning) · [product](#product) · [research](#research) · [sales](#sales) · [science](#science) · [support](#support) · [writing](#writing)

## creative

`superskills-creative` · 6 个 Skill · Image-generation direction, art animated with code, pixel-art scenes and loops, promo video planning, narrated knowledge videos and xTool F1 engraving design.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`art-animation`](../plugins/creative/skills/art-animation/) [†](../plugins/creative/skills/art-animation/LICENSE.txt) | Art Animation | Animate art with code for an explainer or art-history film, with one locked style, narration grammar, shot list and camera rules. Use when frames must move, not for a script-only package. |
| [`image-prompt-director`](../plugins/creative/skills/image-prompt-director/) | Image Prompt Director | Image-generation prompts and art direction for illustrations, product visuals, characters and marketing imagery. Use to plan or prompt a new image, not to critique an existing one. |
| [`knowledge-video`](../plugins/creative/skills/knowledge-video/) [†](../plugins/creative/skills/knowledge-video/LICENSE.txt) | Knowledge Video | Narrated, source-backed 知识短片 or 科普短视频 package for one knowledge point, with hook, script, fact list, storyboard and publish copy. Use for explainer shorts, not product promos. |
| [`pixel-art-scenes`](../plugins/creative/skills/pixel-art-scenes/) [†](../plugins/creative/skills/pixel-art-scenes/LICENSE.txt) | Pixel Art Scenes | Compose pixel-art scenes, stills and seamless loops with a plan, computed light, palette ramps and measured checks. Use to draw a whole pixel scene, not sprite sheets or game engine setup. |
| [`promo-video`](../plugins/creative/skills/promo-video/) | Promo Video | Plan a promo, trailer or demo video for an app, game or product with capture, footage or AI shots, script and shot list. Use for product video, not knowledge explainers or post copy. |
| [`xtool-f1-engraving`](../plugins/creative/skills/xtool-f1-engraving/) | xTool F1 Engraving | xTool F1 laser engraving artwork with material-aware detail, laser choice, vector vs raster, layer plan and test grid. Use for engraving or cutting files, not general illustration prompts. |

## data

`superskills-data` · 4 个 Skill · Data analysis and pre-share checks, metrics reviews, SQL query writing and chart design.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`data-analysis`](../plugins/data/skills/data-analysis/) | Data Analysis | Analyze a dataset, CSV, metric trend or raw experiment export and check the numbers before sharing. Use to explore data or explain a change, not for SQL, charts or recurring KPI reports. |
| [`data-visualization`](../plugins/data/skills/data-visualization/) | Data Visualization | Choose the right chart and build clear, honest, accessible charts or a one-page KPI dashboard from data. Use for a chart, plot or dashboard, not for what numbers mean or concept diagrams. |
| [`metrics-review`](../plugins/data/skills/metrics-review/) | Metrics Review | Turn business, product or marketing metrics into a KPI report or health check with a scorecard, trends and next actions. Use for weekly or monthly reviews, not for exploring a raw dataset. |
| [`sql-query-writing`](../plugins/data/skills/sql-query-writing/) | SQL Query Writing | Write, fix or speed up SQL for Postgres, MySQL, BigQuery, Snowflake, Redshift or Databricks — CTEs, window functions, cohorts, funnels. Use for the query itself, not for reading results. |

## design

`superskills-design` · 6 个 Skill · App Store / Play Store visual assets, project media, landing page design, UI design review, review of existing images, and editorial diagram design.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`app-store-assets`](../plugins/design/skills/app-store-assets/) | App Store Assets | App Store and Google Play visual assets such as screenshot sequences, feature graphics and promo imagery built from real UI. Use for store visuals, not listing wording or project images. |
| [`design-review`](../plugins/design/skills/design-review/) [†](../plugins/design/skills/design-review/LICENSE.txt) | Design Review | Critique a UI screen, mockup or screenshot for usability, hierarchy, consistency and WCAG accessibility, with severity-ranked fixes. Use for interface reviews, not for generated artwork. |
| [`diagram-design`](../plugins/design/skills/diagram-design/) [†](../plugins/design/skills/diagram-design/LICENSE.txt) | Diagram Design | Design an editorial diagram as a self-contained HTML and SVG figure, one focal accent inside a complexity budget. Use when a visual teaches more than prose, not for data charts or tables. |
| [`image-review-refiner`](../plugins/design/skills/image-review-refiner/) | Image Review Refiner | Review an existing generated or designed image against its purpose, keep what works, rank defects and write precise edit instructions. Use for image critique, not UI screens or new images. |
| [`landing-page-design`](../plugins/design/skills/landing-page-design/) [†](../plugins/design/skills/landing-page-design/LICENSE.txt) | Landing Page Design | Plan, write and build a single-goal landing or marketing page with section structure, conversion copy, SEO and a default visual system. Use for a new or restyled page, not copy-only edits. |
| [`project-media`](../plugins/design/skills/project-media/) | Project Media | Make or refresh a project's site, README or resume images from originals, own-page captures or photos, with capture specs and badge rules. Use for project media, not store listing assets. |

## development

`superskills-development` · 16 个 Skill · Bug diagnosis, code review, technical design, spec-driven development, implementation planning, technical debt triage, Drupal and WordPress sites, Godot 4.x (shared, 2D, 3D) and sprite animation pipelines, plus security audits, Expo apps, GSAP web animation and Three.js browser games.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`bug-diagnosis`](../plugins/development/skills/bug-diagnosis/) [†](../plugins/development/skills/bug-diagnosis/LICENSE.txt) | Bug Diagnosis | Diagnose a software bug, error, crash, failing test or regression from symptoms, logs, code and recent changes. Use when something observably fails, not for reviewing code with no failure. |
| [`code-review`](../plugins/development/skills/code-review/) [†](../plugins/development/skills/code-review/LICENSE.txt) | Code Review | Review code, a diff or a pull request for concrete correctness, security, data, performance and integration risks. Use for code or PR review, not for an observed failure or a security audit. |
| [`drupal-development`](../plugins/development/skills/drupal-development/) | Drupal Development | Drupal 11 and 12 modules, hooks, config, Composer, Twig, Views, Migrate, caching, security, tests and upgrades, plus Italian PA sites on Bootstrap Italia. Use for Drupal, not WordPress. |
| [`expo-development`](../plugins/development/skills/expo-development/) [†](../plugins/development/skills/expo-development/LICENSE.txt) | Expo Development | Build, run and ship an Expo and React Native app, from project structure to EAS builds, updates and store submission. Use when the project uses Expo or EAS, not plain React Native. |
| [`godot-2d-game-development`](../plugins/development/skills/godot-2d-game-development/) | Godot 2D Game Development | Godot 4 2D runtime work such as CharacterBody2D movement, Camera2D, TileMapLayer, combat, animation, VFX, navigation, pixel-art import. Use when 2D semantics matter, not shared UI or save. |
| [`godot-3d-game-development`](../plugins/development/skills/godot-3d-game-development/) | Godot 3D Game Development | Godot 4 3D runtime work such as transforms, CharacterBody3D physics, Camera3D, 3D collision, rendering, rigged imports, navigation. Use when 3D semantics matter, not for shared UI or saves. |
| [`godot-project-systems`](../plugins/development/skills/godot-project-systems/) | Godot Project Systems | Godot 4 architecture, InputMap, Control UI, audio, saves, inventory, dialogue, localization, tests and export for 2D and 3D alike. Use when dimension is irrelevant, not for 2D or 3D physics. |
| [`gsap-animation`](../plugins/development/skills/gsap-animation/) [†](../plugins/development/skills/gsap-animation/LICENSE.txt) | GSAP Animation | Build web animation with GSAP, from tweens and timelines to ScrollTrigger, React integration and performance rules. Use when animating DOM or SVG on the web, not for CSS-only transitions. |
| [`implementation-plan`](../plugins/development/skills/implementation-plan/) [†](../plugins/development/skills/implementation-plan/LICENSE.txt) | Implementation Plan | Turn a settled technical direction into file-level changes, ordered tasks, tests and rollout steps. Use when that plan is the deliverable, not for undecided architecture or a roadmap. |
| [`security-audit`](../plugins/development/skills/security-audit/) [†](../plugins/development/skills/security-audit/LICENSE.txt) | Security Audit | Audit a codebase for security vulnerabilities, with verified findings, severity and smallest fixes. Use when an explicit security audit or pen test is requested, not for general code review. |
| [`spec-driven-development`](../plugins/development/skills/spec-driven-development/) [†](../plugins/development/skills/spec-driven-development/LICENSE.txt) | Spec-Driven Development | Write a project constitution and a clarified feature spec in the Spec Kit style, with a specify then clarify gate. Use when what to build is open, not for task breakdown or MVP PRDs. |
| [`sprite-animation-pipeline`](../plugins/development/skills/sprite-animation-pipeline/) | Sprite Animation Pipeline | Produce game-ready 2D or pixel sprite animation assets by planning strips, slicing, normalizing, packing and timing metadata. Use for asset files, not engine import settings or gameplay. |
| [`tech-debt-triage`](../plugins/development/skills/tech-debt-triage/) | Tech Debt Triage | Inventory and rank technical debt by impact, risk and effort, choose what to refactor first and which tests to add. Use for a codebase-wide debt audit or refactor backlog, not for one diff. |
| [`technical-design`](../plugins/development/skills/technical-design/) | Technical Design | Decide unresolved software architecture such as ownership, data model, interfaces, consistency, failure and migration. Use while the architecture is open, not for task plans of decided work. |
| [`threejs-game-development`](../plugins/development/skills/threejs-game-development/) [†](../plugins/development/skills/threejs-game-development/LICENSE.txt) | Three.js Game Development | Build a Three.js browser game end to end, from core loop and gameplay to graphics, UI, audio and release QA. Use when building a web game with Three.js, not for a Godot or native game. |
| [`wordpress-development`](../plugins/development/skills/wordpress-development/) | WordPress Development | WordPress themes, child and block themes, Elementor, custom plugins, WooCommerce, REST, WP-CLI, caching, security and migrations. Use for WordPress sites, not Drupal or Shopify stores. |

## ecommerce

`superskills-ecommerce` · 3 个 Skill · Shopify theme, Liquid and store integration work, inventory reorder decisions, and ecommerce visual plans for product images, PDP and listings.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`ecommerce-visual-copywriting`](../plugins/ecommerce/skills/ecommerce-visual-copywriting/) [†](../plugins/ecommerce/skills/ecommerce-visual-copywriting/LICENSE.txt) | Ecommerce Visual Copywriting | Turn product facts and evidence into ecommerce visuals — hero, PDP/A+, storyboard and in-image copy. Use for product images, PDP and listing visuals, not video scripts or storefront code. |
| [`inventory-reorder`](../plugins/ecommerce/skills/inventory-reorder/) | Inventory Reorder | Decide what stock to reorder and how much from sales and inventory data, with days of cover, lead time, dead-stock flags and draft purchase orders. Use for restocking, not storefront work. |
| [`shopify-dev`](../plugins/ecommerce/skills/shopify-dev/) | Shopify Development | Shopify themes, Liquid, sections, store settings, checkout and discount customization and app integration, native-first. Use for Shopify stores, not WooCommerce or product images. |

## finance

`superskills-finance` · 18 个 Skill · Bookkeeping and close, cash flow, payables and collections, payroll checks, internal controls testing, variance analysis, valuation, financial models, unit economics, buying and selling a business, stock research and screening, company profiles, rates and currency analysis, portfolio reports and US self-employed tax preparation.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`bills-and-payables`](../plugins/finance/skills/bills-and-payables/) | Bills and Payables | Process supplier bills, catch duplicates, code them to accounts, match orders and propose this week's payment run against cash. Use when you owe suppliers, not for chasing money owed to you. |
| [`books-close-and-reconciliation`](../plugins/finance/skills/books-close-and-reconciliation/) | Books Close and Reconciliation | Draft journal entries and accruals, reconcile bank, ledger and payment records, and run a month-end close with a plain P&L summary. Use when closing the books, not for tax or cash forecasts. |
| [`cash-flow-forecast`](../plugins/finance/skills/cash-flow-forecast/) | Cash Flow Forecast | Forecast cash for the next 30, 60 and 90 days from receivables, payables, payroll and fixed costs, with low and high cases. Use to check if cash covers payroll, not for bookkeeping or tax. |
| [`company-tear-sheet`](../plugins/finance/skills/company-tear-sheet/) | Company Tear Sheet | Write a one or two page company profile (公司一页纸) for an investor, deal team, acquirer or salesperson from supplied financials, with arithmetic checks. Use for a snapshot, not a stock thesis. |
| [`company-valuation`](../plugins/finance/skills/company-valuation/) | Company Valuation | Value a company, stock or stake with DCF, WACC, terminal value, comparables, scenarios and sensitivity tables. Use when asking what it is worth, not for a decision to buy or the model build. |
| [`deal-diligence`](../plugins/finance/skills/deal-diligence/) | Deal Diligence | Screen, diligence and decide on buying a business or backing a startup with red flags, interview questions, IRR and MOIC maths and a memo. Use as the buyer, not for selling or listed stocks. |
| [`financial-modeling`](../plugins/finance/skills/financial-modeling/) | Financial Modeling | Build or audit a spreadsheet financial model like a three-statement projection, revenue build or budget, and find why it will not balance. Use for the model, not valuation or variances. |
| [`internal-controls-testing`](../plugins/finance/skills/internal-controls-testing/) | Internal Controls Testing | Plan and document control testing for SOX 404 or an audit, with control matrices, sampling, workpapers and deficiency classification. Use when preparing controls work, not for bookkeeping. |
| [`invoice-collections`](../plugins/finance/skills/invoice-collections/) | Invoice Collections | Chase overdue invoices, rank who owes what, check for recent payments first and draft reminders matched to each customer's payment history. Use when customers owe you, not for bills you owe. |
| [`payroll-run-check`](../plugins/finance/skills/payroll-run-check/) | Payroll Run Check | Prepare a payroll run from timesheets into a per-person sheet, flagging missed punches, unusual overtime, rate changes and gaps before pay is released. Use before a run, not for tax filing. |
| [`portfolio-reporting`](../plugins/finance/skills/portfolio-reporting/) | Portfolio Reporting | Write a periodic portfolio report with returns after fees against an agreed benchmark, attribution, allocation drift and commentary. Use for family or client reports, not stock research. |
| [`rates-fx-vol-analysis`](../plugins/finance/skills/rates-fx-vol-analysis/) | Rates, FX and Volatility Analysis | Read pasted market data on bond spreads, yield and swap curves, real rates, currency carry and implied versus realized volatility. Use for rates, FX or vol questions, not stock research. |
| [`sector-and-stock-screening`](../plugins/finance/skills/sector-and-stock-screening/) | Sector and Stock Screening | Map an industry or theme and screen for stock ideas with value, growth, quality and red-flag filters, value chains and crowding checks. Use for 行业分析 or 选股, not for one company's results. |
| [`selling-a-business`](../plugins/finance/skills/selling-a-business/) | Selling a Business | Prepare the sale of a business, app, site or stake with an anonymous teaser, information memorandum, tiered buyer list and offer requests. Use as the seller, not for buying or valuing one. |
| [`stock-research`](../plugins/finance/skills/stock-research/) | Stock Research | Research one listed company, its business and moat, earnings results and previews against consensus, guidance and a falsifiable thesis. Use for 财报分析 or a stock thesis, not for screening. |
| [`unit-economics`](../plugins/finance/skills/unit-economics/) | Unit Economics | Work out LTV, CAC, payback, churn, retention, cohorts and an ARR bridge for a subscription app, SaaS or recurring-revenue business. Use when judging revenue quality, not for setting prices. |
| [`us-self-employed-tax-prep`](../plugins/finance/skills/us-self-employed-tax-prep/) | US Self-Employed Tax Prep | Prepare US federal quarterly estimated tax maths and a 1099-NEC contractor list as notes for an accountant. Use for US self-employment tax, 1099s and W-9s, not for filing or non-US tax. |
| [`variance-analysis`](../plugins/finance/skills/variance-analysis/) | Variance Analysis | Explain budget versus actual or period-over-period differences with price, volume and mix drivers and a bridge that ties out. Use for variance commentary, not exploring a trend or budgeting. |

## legal

`superskills-legal` · 3 个 Skill · Contract review, NDA triage and privacy compliance checks for non-lawyers.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`contract-review`](../plugins/legal/skills/contract-review/) | Contract Review | Review a contract or terms clause by clause, flag risky terms, propose redlines with fallbacks before signing. Use for vendor, client, SaaS or freelance contracts, not for an NDA alone. |
| [`nda-triage`](../plugins/legal/skills/nda-triage/) | NDA Triage | Screen an incoming NDA or confidentiality agreement as sign, change or do not sign, checking carve-outs, term, residuals and hidden non-competes. Use for an NDA to sign, not other contracts. |
| [`privacy-compliance-check`](../plugins/legal/skills/privacy-compliance-check/) | Privacy Compliance Check | Check a feature, data practice or privacy policy against GDPR and CCPA, review a DPA, or answer a data access or deletion request. Use for privacy questions, not contract redlines. |

## marketing

`superskills-marketing` · 17 个 Skill · Positioning, marketing plans, launches, events, SEO and app store optimization, ads, experiments, conversion, content strategy, email and SMS sequences, competitors, creator partnerships, social publishing and engagement.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`ab-testing`](../plugins/marketing/skills/ab-testing/) | A/B Testing | Design an A/B test with hypothesis, sample size, primary and guardrail metrics, and read the result without peeking errors. Use for experiments and which version wins, not auditing a page. |
| [`app-store-optimization`](../plugins/marketing/skills/app-store-optimization/) | App Store Optimization | ASO audit of an App Store or Google Play listing, scoring metadata, screenshots, ratings and updates with ranked fixes. Use when a listing underperforms, not to write copy or design art. |
| [`competitor-analysis`](../plugins/marketing/skills/competitor-analysis/) | Competitor Analysis | Profile competitors and build comparison tables, battlecards or comparison pages, every claim labelled and dated. Use for research on named rivals, not for positioning your own product. |
| [`content-strategy`](../plugins/marketing/skills/content-strategy/) | Content Strategy | Plan what to publish with content pillars, topic clusters, a scored topic list, an editorial calendar and community. Use for what to write or post about and where, not writing the pieces. |
| [`conversion-review`](../plugins/marketing/skills/conversion-review/) | Conversion Review | Review a landing page, signup or checkout flow, popup or lead form for conversion problems with ranked fixes. Use when a page does not convert, not for SEO, test design or UI critique. |
| [`creator-partnerships`](../plugins/marketing/skills/creator-partnerships/) | Creator Partnerships | Find and vet creators or partners, set deal terms, write the creator brief, handle ad disclosure and measure the result. Use for influencer, UGC, affiliate or co-marketing deals, not press. |
| [`email-sequences`](../plugins/marketing/skills/email-sequences/) | Email Sequences | Design automated email sequences (welcome, onboarding, nurture, re-engagement, win-back, launch) with timing, branching, exits and full copy. Use for drip series, not one-off emails or SMS. |
| [`event-marketing`](../plugins/marketing/skills/event-marketing/) | Event Marketing | Decide whether to sponsor, exhibit at, speak at or host an event, webinar or dinner, plan it and measure it by cost per qualified meeting. Use for conferences and webinars, not launches. |
| [`marketing-attribution`](../plugins/marketing/skills/marketing-attribution/) [†](../plugins/marketing/skills/marketing-attribution/LICENSE.txt) | Marketing Attribution | Judge which marketing drove revenue with attribution models, MMM, incrementality tests and self-reported attribution. Use when channels disagree on credit, not for one ad account's review. |
| [`marketing-plan`](../plugins/marketing/skills/marketing-plan/) | Marketing Plan | Plan a marketing campaign or growth plan with objective, audience, channel mix, calendar, budget split and KPIs. Use for campaigns or stuck growth, not positioning, launch or copy. |
| [`paid-ads`](../plugins/marketing/skills/paid-ads/) [†](../plugins/marketing/skills/paid-ads/LICENSE.txt) | Paid Ads | Plan and review Google, Meta or TikTok ad campaigns, judge spend, cost per result and ROAS, and check claimed conversions. Use for ad accounts, not ad copy or cross-channel attribution. |
| [`product-launch`](../plugins/marketing/skills/product-launch/) | Product Launch | Plan a product, app, game or store launch with readiness gates, phased rollout, Product Hunt and directory submissions and press pitches. Use for launches, not release QA or campaigns. |
| [`product-positioning`](../plugins/marketing/skills/product-positioning/) | Product Positioning | Define who a product is for, the problem it solves, its category, differentiated value and messaging pillars. Use when positioning is unclear, not for competitor battlecards or copy polish. |
| [`seo-audit`](../plugins/marketing/skills/seo-audit/) [†](../plugins/marketing/skills/seo-audit/LICENSE.txt) | SEO Audit | Audit a website or store for SEO and AI-search readability, covering indexing, technical issues, on-page, structured data and keywords. Use when a site is not found, not app stores or ads. |
| [`sms-marketing`](../plugins/marketing/skills/sms-marketing/) | SMS Marketing | Plan SMS or WhatsApp marketing such as cart recovery and promo texts with consent, opt-out, quiet hours and message-length checks. Use for text-message marketing, not for email sequences. |
| [`social-engagement`](../plugins/marketing/skills/social-engagement/) | Social Engagement | Reply to fan comments and DMs and triage the social inbox, draft-first, with no auto-replies or auto-follows. Use for fan replies and DM checks, not publishing or support tickets. |
| [`social-publish`](../plugins/marketing/skills/social-publish/) | Social Publish | Publish content to one, several or all social platforms on the user's explicit instruction, with preflight, verification and a ledger. Use when content is ready, not for writing it. |

## meta

`superskills-meta` · 5 个 Skill · Prompt optimization, Skill authoring, cross-session memory, AI tool accounts and the Superskills router.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`agent-accounts`](../plugins/meta/skills/agent-accounts/) | Agent Accounts | Recognise AI CLI quota limits, ask once before switching accounts, hand side tasks to a free-quota agent. Use when a coding tool hits its usage limit, not for comparing AI plans. |
| [`agent-memory`](../plugins/meta/skills/agent-memory/) [†](../plugins/meta/skills/agent-memory/LICENSE.txt) | Agent Memory | Cross-session memory in plain files the user owns, holding decisions, preferences and open threads, forgotten on request. Use when context must survive sessions, not for writing Skills. |
| [`prompt-optimizer`](../plugins/meta/skills/prompt-optimizer/) | Prompt Optimizer | Write or improve a prompt, system prompt or reusable AI instruction as the deliverable. Use when the prompt itself is wanted, not as preprocessing for a task or for building an Agent Skill. |
| [`skill-builder`](../plugins/meta/skills/skill-builder/) [†](../plugins/meta/skills/skill-builder/LICENSE.txt) | Skill Builder | Create, audit, simplify or restructure Agent Skills, including ownership, descriptions, references and evals. Use for reusable Skill files, not a standalone prompt or remembered preferences. |
| [`skill-router`](../plugins/meta/skills/skill-router/) | Skill Router | Catalog of Superskills routes for hosts without a native Skill registry, such as ChatGPT Projects. Use only when ownership between Superskills is ambiguous and Skills do not auto-trigger. |

## operations

`superskills-operations` · 8 个 Skill · Release gates, site release pipelines, SOPs, incident response, crisis communications, change management, vendor evaluation and status reports.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`change-management`](../plugins/operations/skills/change-management/) | Change Management | Write a change request or rollout plan with impact, risk register, communication and rollback triggers, or fix a slow process. Use before a change people rely on, not release go/no-go. |
| [`crisis-communications`](../plugins/operations/skills/crisis-communications/) | Crisis Communications | Tier a public crisis such as a breach, outage backlash, billing error or viral complaint, order who hears first and draft statements. Use when outsiders know, not to run the incident. |
| [`incident-response`](../plugins/operations/skills/incident-response/) | Incident Response | Run a production incident from severity triage and status updates to a blameless postmortem with timeline, root cause and actions. Use when a live service fails, not for one bug. |
| [`release-checklist`](../plugins/operations/skills/release-checklist/) [†](../plugins/operations/skills/release-checklist/LICENSE.txt) | Release Checklist | Build a go/no-go release gate (blocking checks, smoke path, rollback, monitoring) or an app's first go-live. Use when no project workflow owns the release, not for shipping a site change. |
| [`site-release`](../plugins/operations/skills/site-release/) | Site Release | Ship a site change end to end through shared and personal branches, checks by change kind, local preview, CI gates and live verification. Use for a site repo, not a generic go/no-go gate. |
| [`sop-builder`](../plugins/operations/skills/sop-builder/) | SOP Builder | Turn a repeated process into a short executable SOP with trigger, inputs, decision points, checks and definition of done. Use when the work recurs, not for one-time tasks or roadmaps. |
| [`status-report`](../plugins/operations/skills/status-report/) | Status Report | Write a status report, stakeholder update or release announcement with honest green, yellow or red status, risks and asks. Use when progress must be reported, not for KPI analysis. |
| [`vendor-evaluation`](../plugins/operations/skills/vendor-evaluation/) | Vendor Evaluation | Compare vendors, SaaS tools, paid plans or suppliers on total cost, risk and fit, then decide to buy, renew, negotiate or walk away. Use when choosing what to buy, not for contract wording. |

## people

`superskills-people` · 3 个 Skill · Hiring, interviews and offers, performance reviews, and keeping career surfaces consistent.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`career-surfaces`](../plugins/people/skills/career-surfaces/) | Career Surfaces | Keep career facts consistent across resume, LinkedIn, GitHub profile and website, each with its own audience and source. Use when a job title, date or project changes, not a resume alone. |
| [`hiring`](../plugins/people/skills/hiring/) [†](../plugins/people/skills/hiring/LICENSE.txt) | Hiring | Job posts, resume screening rubrics, structured interview guides with scorecards, candidate replies and offer drafts. Use when you are hiring, not for your own resume or current staff. |
| [`performance-review`](../plugins/people/skills/performance-review/) | Performance Review | Write a self-assessment, a manager's performance review or calibration notes with specific evidence, behaviour-based feedback and a development plan. Use for review cycles, not for hiring. |

## personal

`superskills-personal` · 3 个 Skill · Divination readings, generational context analysis and non-diagnostic psychology reflection.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`divination-reading`](../plugins/personal/skills/divination-reading/) | Divination Reading | Divination readings such as 八字, 紫微, 六爻, 塔罗 Tarot, Jyotisha and Western astrology. Use when the user explicitly asks for 算命, 占卜 or a symbolic reading, not for evidence-based cohort analysis. |
| [`generational-context-analysis`](../plugins/personal/skills/generational-context-analysis/) | Generational Context Analysis | Evidence-led analysis of how birth cohort, place and historical conditions shaped childhood, worldview, career, relationships and money. Use for generation or era questions, not astrology. |
| [`psychology-reflection`](../plugins/personal/skills/psychology-reflection/) | Psychology Reflection | Non-diagnostic reflection on thoughts, emotions, habits, decisions and relationship patterns, with small experiments. Use for procrastination, rumination or stuck choices, not for diagnosis. |

## planning

`superskills-planning` · 4 个 Skill · Idea evaluation, cross-workstream project roadmaps, inbox and task digests, and the scheduled daily brief.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`daily-brief`](../plugins/planning/skills/daily-brief/) | Daily Brief | Scheduled unattended daily brief from configured mail, calendar, repo and hub sources that syncs the hub and lists what needs the owner. Use for the daily run, not pasted messages. |
| [`idea-evaluation`](../plugins/planning/skills/idea-evaluation/) | Idea Evaluation | Judge whether a project, product or research idea is worth doing by scoring assumptions, testing the riskiest first and planning pivots. Use before committing effort, not for ordering work. |
| [`inbox-and-task-digest`](../plugins/planning/skills/inbox-and-task-digest/) | Inbox and Task Digest | Triage pasted emails, chats or meeting notes into what needs you, drafted replies and handled, extract actions and keep a task list. Use for inbox catch-up, not roadmaps or the daily brief. |
| [`project-planner`](../plugins/planning/skills/project-planner/) | Project Planner | Turn a broad multi-workstream goal into a roadmap with deliverables, dependencies, risks and next actions. Use only when a roadmap is the requested output, not for file-level software plans. |

## product

`superskills-product` · 4 个 Skill · PRDs and MVP scope, roadmap prioritization, pricing and paywalls, onboarding and retention.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`onboarding-and-retention`](../plugins/product/skills/onboarding-and-retention/) | Onboarding and Retention | Design onboarding and activation, cancel flows with save offers, failed-payment recovery and churn warning signs for an app or subscription. Use when users stall or leave, not for pricing. |
| [`prd-builder`](../plugins/product/skills/prd-builder/) | PRD Builder | Turn a product or feature idea into a buildable PRD with MVP scope, non-goals, flows and testable acceptance criteria. Use when specifying a feature, not technical design or a Spec Kit spec. |
| [`pricing-and-paywall`](../plugins/product/skills/pricing-and-paywall/) | Pricing and Paywall | Set prices, tiers, free versus paid limits, paywalls, upgrade moments, discounts and price increases. Use when deciding what an app, SaaS or shop charges, not unit economics or cancel flows. |
| [`roadmap-prioritization`](../plugins/product/skills/roadmap-prioritization/) | Roadmap Prioritization | Rank features and initiatives with RICE or value versus effort, build a Now/Next/Later roadmap as capacity changes. Use to choose what to build next, not project plans or idea go/no-go. |

## research

`superskills-research` · 3 个 Skill · Web resource discovery, evidence-led research briefs and user research.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`research-brief`](../plugins/research/skills/research-brief/) | Research Brief | Source-backed brief that establishes current facts or compares external evidence, with uncertainty stated. Use when the answer depends on what is true or current, not finding media or pages. |
| [`user-research`](../plugins/research/skills/user-research/) | User Research | Plan user research and synthesize interviews, surveys, usability tests, reviews or tickets into themes, segments and ranked recommendations. Use for learning from users, not market facts. |
| [`web-discovery`](../plugins/research/skills/web-discovery/) | Web Discovery | Find, shortlist and rank actual web resources (videos, images, examples, pages, job postings, accounts, tools) that best match a request. Use for finding things, not deciding what is true. |

## sales

`superskills-sales` · 7 个 Skill · Sales call prep and recap, outreach, deal and pipeline reviews, RevOps, quotes and proposals, grant and RFP bids.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`deal-review`](../plugins/sales/skills/deal-review/) | Deal Review | Review one B2B deal or account for health, qualification gaps, stakeholders, next-stage blockers and renewal risk. Use when judging whether one deal will close, not a whole pipeline. |
| [`grant-and-rfp-bidding`](../plugins/sales/skills/grant-and-rfp-bidding/) | Grant and RFP Bidding | Grant, RFP or tender go/no-go screen, compliance matrix and response drafted without invented facts. Use when answering a formal solicitation, not for an ordinary client quote. |
| [`quote-and-proposal`](../plugins/sales/skills/quote-and-proposal/) | Quote and Proposal | Turn job notes, a transcript, photos, drawings or a brief into a priced quote, estimate, proposal or SOW with exclusions. Use when pricing a client job, not grants, tenders or contracts. |
| [`revops`](../plugins/sales/skills/revops/) [†](../plugins/sales/skills/revops/LICENSE.txt) | RevOps | Design revenue operations with lifecycle stages, MQL/SQL definitions, lead scoring, handoff, routing and CRM automation. Use when sales and marketing disagree on leads, not for outreach. |
| [`sales-call-prep-and-recap`](../plugins/sales/skills/sales-call-prep-and-recap/) | Sales Call Prep and Recap | Prepare for a customer or sales call and turn the notes or transcript into decisions, commitments, a follow-up email and next steps. Use before or after a meeting, not cold outreach. |
| [`sales-outreach`](../plugins/sales/skills/sales-outreach/) | Sales Outreach | Build a prospect list, research a lead, write cold or follow-up sales emails and sequences, and answer objections. Use when starting or advancing a sale, not for call prep or general email. |
| [`sales-pipeline-review`](../plugins/sales/skills/sales-pipeline-review/) | Sales Pipeline Review | Review a pipeline or CRM export for stale, stuck and slipping deals, coverage, a commit forecast and win-loss patterns, or set up a spreadsheet CRM. Use for many deals, not one deal. |

## science

`superskills-science` · 3 个 Skill · Reviews of single-cell RNA-seq quality control, scvi-tools model choice and results, and nf-core pipeline runs, from pasted metrics, samplesheets and logs.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`nf-core-run-review`](../plugins/science/skills/nf-core-run-review/) | nf-core Run Review | Review an nf-core pipeline run from pasted samplesheets, logs and QC tables for rnaseq, sarek or atacseq — sheet errors, exit codes, metrics. Use for checking a run, not for running one. |
| [`single-cell-model-guide`](../plugins/science/skills/single-cell-model-guide/) | Single-Cell Model Guide | Choose and sanity-check scvi-tools models such as scVI, scANVI or totalVI and read their training logs, integration metrics and errors. Use for single-cell integration, not QC cutoffs. |
| [`single-cell-qc-review`](../plugins/science/skills/single-cell-qc-review/) | Single-Cell QC Review | Review single-cell RNA-seq quality control from pasted metrics, plots or code, including MAD cutoffs and mitochondrial percent. Use for judging cell filtering, not clustering or models. |

## support

`superskills-support` · 3 个 Skill · Customer support triage, replies and escalations, help-center articles, review replies and win-back.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`customer-support-replies`](../plugins/support/skills/customer-support-replies/) | Customer Support Replies | Triage a customer ticket, inquiry or complaint, draft the reply within policy and write an escalation. Use for support or refund replies, not public reviews or social comments and DMs. |
| [`help-center-article`](../plugins/support/skills/help-center-article/) | Help Center Article | Write a help-center, knowledge-base or FAQ article (how-to, troubleshooting, known-issue notice) customers can find by search. Use for support docs, not in-app microcopy or internal SOPs. |
| [`review-replies-and-winback`](../plugins/support/skills/review-replies-and-winback/) | Review Replies and Win-back | Reply to public reviews, turn reviews and order history into themes, and rank and message customers who have gone quiet. Use for review replies or win-back messages, not a support ticket. |

## writing

`superskills-writing` · 11 个 Skill · Business email, store listing copy, marketing copy, brand voice guides, personal voice, social content, interface microcopy, multilingual documents, truthful resumes, natural Chinese editing, and Chinese novel writing.

| Skill | 标题 | 描述 |
| --- | --- | --- |
| [`app-store-copy`](../plugins/writing/skills/app-store-copy/) | App Store Copy | App Store and Google Play listing copy (title, subtitle, descriptions, promotional text, captions, What's New, keywords) from real features. Use for store wording, not visuals or ASO audits. |
| [`brand-voice-guide`](../plugins/writing/skills/brand-voice-guide/) | Brand Voice Guide | Build a brand voice guide from pasted documents, past posts, emails or call transcripts, and check copy against it. Use for brand voice and tone work, not writing copy or one person's voice. |
| [`business-email`](../plugins/writing/skills/business-email/) | Business Email | Draft or edit a professional email that keeps the user's position and adds no unsupported facts or concessions. Use for work, job or dispute emails, not support tickets or sales prospecting. |
| [`chinese-editing`](../plugins/writing/skills/chinese-editing/) [†](../plugins/writing/skills/chinese-editing/LICENSE.txt) | Chinese Editing | Read before editing or writing Chinese text to publish (润色, 改自然, 顺一下, 去 AI 味, 机翻, 按要点写文章或通知), because edits add facts the author never gave. Not for novels, ads or translation sync. |
| [`chinese-novel-writing`](../plugins/writing/skills/chinese-novel-writing/) [†](../plugins/writing/skills/chinese-novel-writing/LICENSE.txt) | Chinese Novel Writing | Write a Chinese novel (长篇小说, 连载) of 10 to 50 chapters with outline, character and foreshadowing memory, hooks and checks. Use for a novel or its next chapters, not short stories or scripts. |
| [`marketing-copy`](../plugins/writing/skills/marketing-copy/) | Marketing Copy | Write or edit landing page, ad, blog, newsletter or press release copy with proof for every claim and no AI-speak. Use for marketing text, not a page build, store listing or social post. |
| [`multilingual-docs`](../plugins/writing/skills/multilingual-docs/) | Multilingual Docs | Keep docs, articles or site copy in several languages in step with one source language at native quality, with parity checks. Use for maintained translations, not one-off ones or UI strings. |
| [`personal-voice`](../plugins/writing/skills/personal-voice/) | Personal Voice | Write notes, articles or posts as one specific person from their voice guide, quoting them verbatim and marking unsure lines. Use for text in their name, not brand voice or business email. |
| [`resume-writing`](../plugins/writing/skills/resume-writing/) | Resume Writing | Create, tailor, rewrite or audit a resume or CV with evidence-based, ATS-safe bullets and no invented experience or metrics. Use for your own resume, not job search, hiring or profile sync. |
| [`social-content`](../plugins/writing/skills/social-content/) | Social Content | Write social posts, threads, carousels and short-video scripts, repurpose one asset across channels, keep a posting calendar. Use for LinkedIn, X, Instagram or TikTok, not ads or publishing. |
| [`ux-copy`](../plugins/writing/skills/ux-copy/) | UX Copy | Write or review interface microcopy (button labels, error messages, empty states, confirmation dialogs, tooltips, onboarding). Use for in-app wording, not store listings or help articles. |
<!-- END GENERATED: skill index -->
