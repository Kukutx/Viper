# Architecture

XuanShu computes Chinese calendar facts and traditional chart structures with deterministic code and offers the same calculations through five entrances: the browser workbench, REST, MCP over HTTP, MCP over stdio and a command line. An optional chat lets a language model call the tools; the model never computes a chart itself. The server stores nothing about a person: every request carries its own birth data.

```text
 Browser workbench (static/, no build)     ChatGPT / Claude / Codex           Terminal
   |  REST + /api/chat/stream                 |  MCP JSON-RPC                     |  xuanshu / python -m app.cli
   v                                          v                                   v
 app/main.py  (FastAPI)  ---------------  POST /mcp      app/stdio.py           app/cli.py
   security middleware: Host, loopback peer, Origin, Bearer/OAuth, 64 KiB body, strict JSON
   |                  |                          |              |
   | REST routes      | /api/chat(/stream)       +------+-------+
   | (one per tool)   | app/chat.py -> model --tool calls-> app/mcp.py  (tools, resources, prompts, skills)
   v                  v                                 |
 app/tools.py  REGISTRY: one Tool per calculation  <----+
   |  model (Pydantic, extra='forbid') -> function
   v
 feature modules (features, workflows, advanced, consultation, group, ...)
   v
 engines: astronomy (Swiss Ephemeris), engines (BaZi / partial Zi Wei), ziwei_*, shensha, qimen, festivals
   v
 single sources: ganzhi (cycle tables), localtime (zones, DST), timebasis, hours, reference tables, docs/rules/*.md
```

## Request flow

- **REST.** `app/main.py` registers one `POST /api/...` route per registry tool that has a route (`REST_TOOLS`: all but `solar_terms`, which is the GET route below). The body is validated against the tool's model; a `ValueError` from the calculation becomes 422 with its message; the result is returned as JSON (`plain_json`, without FastAPI's recursive encoder). A few GET routes stand apart: `/health`, `/api/capabilities`, `/api/lunar/{day}`, `/api/solar-terms/{year}` and its `.ics` export, `/api/chat/status`, the OAuth metadata `/.well-known/oauth-protected-resource` (and `…/mcp`), and `/openapi.json` (read by the `/docs` page).
- **MCP over HTTP.** `POST /mcp` checks Origin and authorization, then the protocol generation: a request that names `2026-07-28` in its header or `_meta` must name it in both and send matching `Mcp-Method` / `Mcp-Name` headers; older requests (`2025-03-26`, `2025-06-18`, `2025-11-25`) use `initialize`. `process_rpc` in `app/mcp.py` runs in a worker thread. `GET` and `DELETE /mcp` return 405: there is no server-sent event stream or session.
- **MCP over stdio.** `python -m app.stdio` reads one JSON-RPC message per line and writes only protocol messages to stdout; the version negotiated in `initialize` applies to the rest of the process.
- **Command line.** `app/cli.py` (installed as `xuanshu`) calls the same functions for a subset of the tools and prints JSON.
- **Chat.** `POST /api/chat` and `POST /api/chat/stream` (newline-delimited JSON events) run `app/chat.py` on a separate pool of `XUANSHU_CHAT_CONCURRENCY` workers (default 4); a request beyond the limit gets 429 with `Retry-After`. The model sees every MCP tool plus a memory proposal tool and calls them through `mcp.call_tool`; each call is traced with its arguments, a summary and a SHA-256 of the result. The profile kept in the browser (label, birth data, memory, life events) goes into the first user message as a JSON `<user_profile_data>` block, marked as data, never into the system prompt. A second person's birth data is used only when the request says the user ticked consent (`partner_authorized`). Panel mode asks one specialist per school (each limited to its own tools, from the registry's `panel` field) and then a synthesizer. `app/chat_verify.py` adds chart stability under the stated birth-time uncertainty and an optional verifier call. `app/llm_router.py` tries the operator's Anthropic keys in turn and then Claude on Vertex AI. Failures map to 422, 499 (stopped by the client), 503 (no model or SDK), 502 (provider or network; the detail is the error type and HTTP status only) or 500 (any other error, a generic detail); for 502 and 500 the exception text goes to the server log with its traceback, never to the client (422 and 503 say what was wrong with the request or the setup). Chat is REST only: an MCP client is already a model.

## Tool registry

`app/tools.py` holds one `Tool` per calculation, in `tools/list` order: name, title, description, input model, function, REST route and handler name, rule documents, chat panel members and the argument that holds another person's birth data. From it come the MCP tool list and `tools/call`, the REST routes (and their OpenAPI operation names), the rule-document `resource_link`s attached to results, the chat specialists' tool lists and the consent check. `app/mcp.py` adds resources (`astro://rules/*`, read from `docs/rules/`), two resource templates, prompts, completions and the bounded Skills catalogue; `inventory()` counts tools, resources, prompts and Agent Skills from these live lists. Today that is 34 MCP tools, 18 rule resources, 15 prompt templates and 18 Agent Skills. `tests/test_inventory.py` pins the numbers and `scripts/sync_inventory.py` keeps the counts in README.md, docs/MCP_INTEGRATION.md, this file and the page footer in step.

## Engines and single sources

- `app/astronomy.py` computes solar terms, new moons and moon phases with Swiss Ephemeris (Moshier mode) and builds the modern Chinese lunar calendar for 1901–2099. `jie_neighbors` and `solar_month_offset` decide every month boundary from exact solar-term instants; `calendar_zone` places new moons and terms on civil dates (Beijing local mean time for 1912–1928, UTC+8 otherwise); `china_time_text` writes every `time_china` at UTC+8 in every year, so a 1912–1928 term less than 14 min 20 s before midnight on the Beijing meridian keeps that day while its time reads 00:00–00:14 of the next.
- `app/engines.py` builds the BaZi pillars and the partial Zi Wei chart; `app/shensha.py` (26 auxiliary stars with rule and source), `app/ziwei_extensions.py`, `app/ziwei_horoscope.py`, `app/ziwei_star_notes.py`, `app/qimen.py` and `app/festivals.py` add the rest. Feature modules compose these into tool results and keep their limitations in the output.
- `app/ganzhi.py` (stems, branches, the sexagenary cycle, lunar month and day names), `app/localtime.py` (zone validation, skipped and repeated clock times, where a day starts), `app/timebasis.py` and `app/hours.py` are the only definitions of what they cover; `tests/test_single_source.py` fails when the cycle tables and formulas or the zone checks are copied elsewhere, and checks that the MCP, REST and chat lists come from the registry.
- `scripts/eval_crosscheck.py` compares the results with independent libraries day by day for 1901–2099 and writes `docs/evals/` and `static/crosscheck-summary.json` (shown by the workbench's 计算核验 dialog).

## Caches

- Astronomy results (solar terms, new moons, lunar year tables, solar-term windows), festival lists, the solar month of a day and Zi Wei small-limit ages are memoized in process with bounded `functools.lru_cache`s. They depend only on their arguments, so a cache never mixes people.
- Static files: `app/static_cache.py` reads and gzip-compresses each file once per version (path, modification time, size; at most 256 entries) and serves it with Starlette's ETag and Last-Modified, gzip-compressed when the request's `Accept-Encoding` allows gzip with a weight above zero, with `Vary: Accept-Encoding` on the 200 and the 304; `/`, `/docs` and `/static/*` carry `Cache-Control: no-cache`, so a browser revalidates and an unchanged file costs a 304. API and MCP responses are never compressed (the chat stream must not be buffered) and carry `Cache-Control: no-store`.
- OAuth: the JWKS client keeps the issuer's keys for five minutes, and recently verified tokens are checked without another fetch; a key fetch runs off the event loop.
- The language tables of the browser (`i18n-extra.js`, `zh-tw-map.js`) are fetched only when the reader switches to a language that needs them.

## Frontend

`static/index.html` is the whole workbench: classic scripts sharing one global scope, no bundler and no third-party client code.

1. `theme.js` (not deferred) applies the stored colour theme, and the introduction folded away by an earlier click, before the first paint.
2. `common.js` (copy, file download, `safeExternalHref`), `markdown.js` (model answers rendered as DOM nodes) and `chat.js` (the AI conversation).
3. The workbench, in the order `tests/test_frontend_scripts.py` pins as `WORKBENCH_ORDER`:
   - `core/`: `dom.js` (node builders), `state.js` (the open chart, drafts and results), `input.js` (the birth form; `chartBirth()` is the cast chart, not the form), `symbols.js` (shared tables and export helpers), `fetch.js` (request slots that drop stale replies, loading placeholders, automatic first run), `features.js` (the feature registry).
   - `feature/`: one file per page group (`navigation.js` is the page chrome: tool groups and strip, the list of every tool, the command palette, the workspace bar, the folding introduction). Each ends with `registerFeature(name, {pages, chartPages, reset, exports, autoOpen})`: the tabs it draws, what a newly cast chart clears, its sections of the JSON export and its automatic first run. The view, the export and the chart reset read the registry; nothing else lists tools.
   - `app/`: `view.js` (rendering, tabs, keyboard, a run's result scrolled into view), `form.js` (the birth panel), `init.js` (start-up and the first tool).
4. `vault.js` (encrypted backups), `cities.js` (offline birthplace presets), `tips.js` (hints), `datepicker.js` (calendar picker), and `i18n.js` last.

The 29 tools sit in six groups (对话, 命盘, 择时与历法, 关系与决策, 核验, 报告与集成). A row of group buttons sits over a strip with the open tool's group; the navigation sticks under the header, and once it has stuck (always on a phone) only the strip stays, led by a button that lists every tool. Ctrl+K, or the search button in the workspace bar, opens a palette over every tool and the page's actions. The address names only the open tool (`#tool=…`); without one the page opens on the AI chat when a language model is configured and on today's calendar otherwise. Icons are SVG symbols in `index.html`, stroked in the text colour.

A file may use at load time only what earlier files declare, and a top-level name may be declared once per page (both tested). The interface never parses HTML strings: nodes are built with DOM calls. `style.css` defines every colour as a token with dark and light values, plus type, spacing, control-height and radius scales. The browser stores profiles, memory, life events, saved conversations and preferences in `localStorage` only after a click, and each can be removed; `vault.js` exports them encrypted with AES-256-GCM (PBKDF2-SHA256 key). The API token field is kept in memory only.

## Interface languages

Simplified Chinese is the source text. `static/i18n.js` translates the page in place: its own dictionary covers the interface shell; `static/i18n-extra.js` (generated by `scripts/build_i18n_extra.py` from `scripts/i18n_extra.json`) adds English and Japanese for labels and engine result text; `static/zh-tw-map.js` (generated by `scripts/build_zh_tw_map.py` from OpenCC data) converts to Traditional Chinese, keeping terms such as 干 and 丑. Text without a whole-string entry has its known phrases replaced in place, longest first. Stems and branches stay as characters in every language; text the user typed and model replies are never rewritten. `python scripts/build_i18n_extra.py --missing` lists Chinese strings without a translation, and a test fails on any.

## Tests and CI

- `tests/` (pytest, about 1,200 tests): engines against fixed references, every tool over REST and MCP, both MCP protocol generations, security (Host, peer, Origin, auth, body limits, malformed JSON), single sources and the registry, the inventory and document counts, and source checks of the frontend (load order, no HTML parsing, i18n coverage, theme contrast, layout rules).
- `scripts/http_smoke.py` (a real Uvicorn socket), `scripts/wheel_smoke.py` (an isolated wheel install), `scripts/full_functional_audit.py` (every advertised tool through MCP and REST), `tests/vault_smoke.cjs` (WebCrypto backups in Node), `scripts/browser_smoke.py` (Chromium driving the workbench against the app in process), `scripts/docker_smoke.py` (a running container).
- CI (`.github/workflows/xuanshu.yml` at the monorepo root): a lint job runs `ruff check .` and `mypy` on Python 3.12 (versions pinned in `requirements-lint.txt`, installed with `requirements.txt` because mypy reads the runtime packages' types; configuration in `pyproject.toml`); Python 3.11, 3.12 and 3.13 run compile, pytest, HTTP and wheel smoke, `node --check` of every script, the vault smoke, two CLI calls and a release build with verification; a Python 3.15 job adds `iztro-py` and the full functional audit; a Docker job builds the image, starts Compose with a generated token and runs the Docker smoke.

## Deliberate limits

- Calculations are deterministic and not performed by a language model; Agent Skills describe how to call and explain tools and do not replace them.
- Zi Wei is a partial, school-specific chart; Qimen implements one stated school; neither is externally certified.
- The service is stateless: no accounts, no database, no stored conversations. Optional encrypted multi-device profiles would need a separate privacy design first.
- Public HTTPS hosting, OAuth authorization servers, rate limiting and monitoring belong to the operator's reverse proxy and identity provider ([DEPLOYMENT.md](DEPLOYMENT.md)).
- Astrology is not experimentally established as a way to predict individual health, relationship or economic outcomes, so the tools report rules and transparent labels rather than forecasts.
