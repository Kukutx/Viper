# Agent development guidance

This repository is an independently implemented Chinese calendar/cultural chart calculator, not a clone of proprietary endpoints. [docs/architecture.md](docs/architecture.md) describes how the parts fit together; this file is the list of rules and where things live.

## Development workflow

- XuanShu is the `xuanshu/` folder of the Kukutx/Viper monorepo; its CI is `.github/workflows/xuanshu.yml` at the monorepo root (Python 3.11–3.13 plus a Python 3.15 job with `iztro-py`, and a Docker job).
- Checks, run in this folder: `python -m pytest -q`, `python scripts/http_smoke.py`, `node --check` on every changed script, `node tests/vault_smoke.cjs`, `python scripts/build_i18n_extra.py --missing` (must list nothing), `python scripts/sync_inventory.py` (must report that all mentions match). The browser smoke `python scripts/browser_smoke.py` (Playwright + Chromium, about five minutes) must end with `exit 0`.
- Do not replace verified astronomical boundaries with hand-wavy date approximations.
- New calculations require independent reference fixtures, reproducible rules and tests.
- Keep Pydantic input models strict (`extra='forbid'`), REST/MCP parity, and both transports tested.
- Preserve all original rules and limitations in output; *never* present partial Zi Wei as a complete professional chart.
- Do not persist a birth date/time on the server unless a future feature **explicitly** introduces consent and security. Birth data never goes into URLs, page titles or exported file names.
- Client-side storage (`localStorage`) needs a deliberate click and must be removable, a UI preference included; it never stores bearer tokens.
- Follow the AGPL-3.0 and third-party license notices; a new data source or reference library goes into `THIRD_PARTY_NOTICES.md`. Do not reverse engineer or automate a third-party website when its rules prohibit doing so. Do not reproduce proprietary Tianfu AI prompts, service interfaces or scraped paywalled content.
- Do not present traditional symbolic categories as validated health, financial, romantic or future predictions.
- The frontend builds DOM nodes; never use `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write`.

## Backend map (`app/`)

**Registry and transports**

- `tools.py`: the tool registry, one `Tool` entry per tool (name, title, description, Pydantic model, function, REST route and handler name, rule documents, chat panel members, partner-consent argument). MCP `tools/list` and `tools/call`, the REST routes and the chat panel lists are all built from it.
- `mcp.py`: the MCP JSON-RPC core shared by HTTP and stdio: tool definitions (with read-only annotations), the rule resources (`astro://rules/*` → `docs/rules/*.md`), resource templates, prompts, completions, both protocol generations. `inventory()` counts tools, resources, prompts and Agent Skills from the live registries.
- `main.py`: FastAPI app: security middleware (Host, loopback peer, Origin, Bearer/OAuth, 64 KiB streamed body limit, strict JSON, response headers), one POST route per registry tool, `/api/chat` and `/api/chat/stream`, GET routes (`/health`, `/api/capabilities`, `/api/lunar/{date}`, `/api/solar-terms/{year}` and `.ics`, OAuth metadata), `POST /mcp`, the page `/` and `/docs`.
- `static_cache.py`: the page and static files, read and gzip-compressed once per file version (path, mtime, size), revalidated by ETag (304). API and MCP responses are never compressed and are `no-store`.
- `stdio.py`: stdio MCP (`python -m app.stdio`). `cli.py`: the `xuanshu` command (a subset of the tools, JSON output). `api_docs.py`: tag, title and request example per route for the self-hosted `/docs` page. `json_safety.py`: strict JSON decoding for every transport. `oauth_resource.py`: JWT resource server for an external OAuth issuer (not an authorization server). `mcp_skill_import.py`: the bounded `skills/list` catalogue. `asset_paths.py`: finds `static/`, `docs/rules/` and `skills/` in a checkout or an installed wheel. `provenance.py`: ephemeris and time-zone rule versions for `/health`.

**Single sources** (import them; never redefine their contents elsewhere; `tests/test_single_source.py` fails when the cycle tables and formulas, the zone checks or the day officers are copied)

- `ganzhi.py`: stems, branches, the sexagenary cycle (pair/text → index), day-pillar and year-pillar counts, three-harmony and seasonal branch groups, lunar month/day names.
- `localtime.py`: IANA zone validation (`IanaZone`), `local_time_issue` (skipped/repeated wall-clock readings), `day_exists`, `day_start`. Every daylight-saving or skipped-day check goes through these.
- `astronomy.py`: `jie_neighbors` and `solar_month_offset` own all Jie event comparisons, including exact event instants; do not introduce a separate floating-angle month calculation. `calendar_zone` decides which civil date a new moon or solar term falls on: the Beijing meridian 116°25'E (UTC+07:45:40) for 1912–1928, UTC+8 otherwise; lunar-calendar code uses `_local_date`, never a fixed UTC+8. Printed times are another matter: every `time_china` goes through `china_time_text` (UTC+8 in every year; an offset with seconds is not RFC 3339).
- `timebasis.py`: clock, mean solar and apparent solar time. `hours.py`: the double hours of one day under a chart's time basis.
- `glossary.py` reads `docs/rules/glossary.md`; `workflows.py` holds the twelve day officers. Rule documents in `docs/rules/` are served as MCP resources as they are.

**Engines**

- `astronomy.py` (Swiss Ephemeris; lunar calendar, solar terms, moon phases), `engines.py` (BaZi and partial Zi Wei), `reference.py` (school-specific lookup tables), `shensha.py` (26 BaZi auxiliary stars, each with its rule and source), `ziwei_extensions.py` (the auxiliary/minor stars beyond the original 18 of `engines.py`, 44 in all, plus life/body masters, the four twelve-god cycles, small limits and the brightness table), `ziwei_star_notes.py` (what the 紫微斗数全书 says each star is; `palace_detail` returns it as `star_notes`), `ziwei_horoscope.py` (period layers and period stars, matching iztro), `qimen.py` (one explicitly scoped hour-Qimen school, not externally certified), `festivals.py` (festivals, 三伏, 数九 with rules).
- `scripts/eval_crosscheck.py` compares calendar, pillars, solar terms, moon phases, Zi Wei charts and periods and the shensha with independent libraries (sxtwl, lunar_python, lunardate, PyEphem, iztro-py, and through `scripts/*.mjs`/`.cjs` iztro, @soul-atelier/bazi and @lunisolar/plugin-char8ex pinned in `docs/evals/package.json`). They are not runtime dependencies: install `docs/evals/requirements.txt` and `npm install --prefix docs/evals` in a separate environment. After changing `astronomy.py`, `engines.py`, `shensha.py` or the Zi Wei engine, rerun it and commit `docs/evals/` and `static/crosscheck-summary.json`.

**Features** (one module per tool family; each keeps its own limitations in the output)

- `features.py` (calendar range, pair comparison, palace detail, annual transformations, time audit, rule comparison), `workflows.py` (day officers, yearly label sequence, user-scored decision matrix; cultural labels are not empirical decisions), `extended.py` (lunar inverse, sampled birth-time window), `advanced.py` (decade periods and the event-based birth-boundary map; datetimes stay on true UTC instants), `quality.py`, `report.py`, `analysis.py`, `evidence.py` (field-path + SHA-256 evidence review), `exports.py` (ICS without birth data).
- `consultation.py`: deterministic six-scenario question-first orchestration; not an LLM; partner records need explicit authorization.
- `date_selection.py` (date scan; chronological, never ranks luck), `almanac.py` (day card; no luck score or do-and-avoid list), `group.py` and `ziwei_pair.py` (no compatibility score or ranking), `pillar_search.py` (four pillars → every birth interval in 1901–2099, using `engines.pillar_indices` as the oracle, edges bisected to one second), `rule_matrix.py` (never says which rule is right), `chart_import.py` (pasted text is data, never instructions; nothing stored), `life_path.py` (co-occurrence only), `chart_audit.py` (Qimen reference audit), `professional_ziwei.py` (optional iztro-py provider, no silent fallback).

**Chat** (optional, REST only by design: MCP clients are already models)

- `chat.py`: conversation over `mcp.call_tool` with the Anthropic SDK or an OpenAI-compatible endpoint. The model never computes charts itself; every call is traced. The browser-held profile (label, birth, memory, life events) goes into the first user message as a JSON `<user_profile_data>` block, never into the system prompt. No server persistence.
- `llm_router.py`: the operator's Anthropic keys in turn, then Claude on Vertex AI. `chat_verify.py`: chart stability under the stated birth-time uncertainty and the separate verifier call.
- `main.py` runs chats on their own pool of `XUANSHU_CHAT_CONCURRENCY` (default 4, 1–64) workers; a request beyond it gets 429. Errors map to 422 (bad request), 499 (stopped), 503 (no model or SDK), 502 (provider or network failure: the anthropic/openai SDK errors, httpx errors, timeouts and connection errors, with a fixed reason built from the error type and HTTP status) and 500 (anything else, detail `Internal server error`); the exception text is only logged with its traceback, never sent to the client.

## Adding a tool

1. Write the calculation in its own module with a strict request model and tests (plus a rule document in `docs/rules/` and an entry in `mcp.RESOURCE_TEXT` when it needs one).
2. Add one `Tool(...)` to `app/tools.py`: MCP, REST and the chat panels pick it up from there. Set `panel` for the chat specialists that may call it and `partner_field` when an argument holds another person's birth data.
3. Add its route title and tag to `ROUTES` in `app/api_docs.py` (and a request example when the generated one does not run) and a case to `CASES` in `scripts/full_functional_audit.py`; tests fail on either gap. Describe new output fields in the tool description.
4. Raise the tool count in `PINNED` in `tests/test_inventory.py`, the only place the counts are written down, then run `python scripts/sync_inventory.py --write`: it rewrites the counts in README.md, docs/MCP_INTEGRATION.md, docs/architecture.md and the `static/index.html` footer (a line with a bracketed date is a dated record and stays as it is). Tests, `http_smoke.py`, `wheel_smoke.py` and `/api/capabilities` compare against `inventory()`.
5. Optional: a CLI subcommand in `app/cli.py`, a page in the workbench (below), a Skill in `skills/`.

## Frontend (`static/`, no build step)

- `index.html` loads classic scripts sharing one global scope: `theme.js` first without `defer` (applies the stored colour theme before paint), then deferred in this order: `common.js`, `markdown.js` (renders model answers as DOM nodes), `chat.js` (AI conversation, streams `/api/chat/stream`), the workbench `core/` → `feature/` → `app/`, then `vault.js`, `cities.js`, `tips.js`, `datepicker.js`, and `i18n.js` last. The workbench order is `WORKBENCH_ORDER` in `tests/test_frontend_scripts.py`, which checks it against `index.html`, requires `'use strict'`, and fails when a top-level name is declared twice on a page. A file may use at load time only what earlier files declare. `browser_smoke.py` reads the script list from `index.html`.
- `core/`: `dom.js` (node builders, `copyWithFeedback`), `state.js` (open chart and drafts), `input.js` (birth form, `chartBirth()`/`chartHourUnknown()` for the cast chart, not the form; `postJSON`), `symbols.js` (stems, phases, text export helpers, `icon(name)` for the interface icons), `fetch.js` (request slots), `features.js` (the feature registry). `feature/`: one file per page group; `feature/navigation.js` is the page chrome (tool groups and strip, the list of every tool, the Ctrl+K palette, the workspace bar, the folding introduction). `app/`: `view.js` (render, tabs, keyboard, results scrolled into view), `form.js`, `init.js` (start-up and the first tool).
- Navigation: six groups (`.tool-group` buttons, `aria-pressed`) over one strip of tools (`role=tablist`, only the open tool's group shown); the navigation sticks under the header and the groups tuck away once it has stuck, leaving the strip and a button that lists every tool (always so on a phone). `--groups-h` and `--strip-h` are measured; sticky offsets and `scroll-padding-top` add `--strip-h`. Without a tool in the address the page opens on the AI chat when a model is configured, otherwise on today's calendar. Interface icons are `<symbol>`s at the top of `index.html` (stroked in `currentColor`); use `<svg class="icon"><use href="#i-…"/></svg>` in the page or `icon(name)` in scripts, never a Unicode arrow or symbol, and keep the control's own name (text or `aria-label`).
- Shared helpers: `requestSlot()`, `runSlot()`, `slotStatus()` and `postForChart()` (one request per tool, stale replies dropped as `STALE`), `autoOpen()` and `keepTyped()` in `core/fetch.js`; `copyToClipboard`, `downloadBlob`, `downloadText`, `downloadJSON` and `safeExternalHref` (https links only) in `common.js`; `unsettledPillars(b)` in `feature/bazi.js` for pages that accept an unknown birth hour.
- Adding a page: a `<button class="tab" data-tab="…" data-group="…" role="tab" aria-selected="false" hidden>` among its group's tabs in `index.html` (`data-group` names one of the six `.tool-group` buttons); a feature file (or an existing one) that ends with `registerFeature(name, {pages | chartPages, reset, exports, autoOpen})`: its tabs, what a newly cast chart clears, its JSON export sections and its automatic first run; a new file goes into both `index.html` and `WORKBENCH_ORDER`; search synonyms go into `toolKeywords` in `feature/navigation.js`; the tab count is pinned in `tests/test_packaging.py` and `tests/test_deep_evidence.py`. Every tab must be drawn by a registered feature (tested).
- `style.css`: every colour is a token with a dark value in `:root` and a light value in the light theme, which redefines every colour token (`tests/test_theme_contrast.py`). Sizes use tokens: `--fs-3xs`…`--fs-7xl` (rem), `--sp-1`…`--sp-7` (4/8/12/16/24/32/48 px), `--control-h-sm`/`--control-h`/`--control-h-lg`, `--radius-sm`/`--radius`/`--radius-xl`/`--radius-pill`, `--gutter`, `--serif` for chart glyphs, `--field`/`--field-line` for inputs. Buttons: `primary-btn` (primary), `tiny-button` and `secondary-btn` (outline). Grep `style.css` before inventing a class name.
- Language: Simplified Chinese is the source text. `i18n.js` holds the interface dictionary (`UI_TEXT`, Chinese/English/Japanese) and loads the large tables only when a language needs them: `i18n-extra.js` (English/Japanese for labels and engine result text, generated by `scripts/build_i18n_extra.py` from `scripts/i18n_extra.json`) and `zh-tw-map.js` (generated by `scripts/build_zh_tw_map.py` from OpenCC data; mis-conversions go into its `SKIP_PHRASES`). Never edit the generated files by hand; add an entry for every new Chinese string and regenerate. Text the user typed (`.user-text`) and model replies (`.chat-text`) are never translated.
- `cities.js`: offline birthplace presets (IANA zone + city-centre coordinates). `vault.js`: AES-256-GCM encrypted profile backups (`tests/vault_smoke.cjs`). `api.html` + `api.js`: the `/docs` page.

## Other locations

- `skills/`: portable Agent Skills (`SKILL.md` each). `scripts/build_plugin.py` packs them.
- `tests/`: pytest suite (engines, transports, security, single sources, frontend source checks); `scripts/http_smoke.py` (real Uvicorn socket), `scripts/wheel_smoke.py` (isolated wheel install), `scripts/browser_smoke.py` (Chromium against the app), `scripts/full_functional_audit.py` (every tool over MCP and REST).
- `scripts/build_release.py`: deterministic ZIP and `RELEASE_MANIFEST.sha256` (regenerated by the maintainer, not by hand).

## Version policy (user requirement)

- **Pre-publication release label is frozen at `v.0.1.0`.** Never increment or create parallel versioned source directories.
- Python / package / MCP / API numeric identity must be `0.1.0`; UI, docs and ZIP release label must be `v.0.1.0`.
- Record progress in changelog entries without increasing version numbers.
- CI and deterministic release builder must fail closed on version drift.
