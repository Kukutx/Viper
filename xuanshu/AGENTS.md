# Agent development guidance

This repository is an independently implemented Chinese calendar/cultural chart calculator, not a clone of proprietary endpoints.

## Development workflow

- XuanShu is the `xuanshu/` folder of the Kukutx/Viper monorepo; its CI is `.github/workflows/xuanshu.yml` at the monorepo root.
- Tests: `python -m pytest -q`.
- Do not replace verified astronomical boundaries with hand-wavy date approximations.
- New calculations require independent reference fixtures, reproducible rules and tests.
- Keep Pydantic input models strict (`extra='forbid'`), REST/MCP parity, and both transports tested.
- Preserve all original rules and limitations in output; *never* present partial Zi Wei as a complete professional chart.
- Do not persist a birth date/time on the server unless a future feature **explicitly** introduces consent and security.
- Client-side storage must require a deliberate click, be removable, and never store bearer tokens.
- Follow the AGPL-3.0 and third-party license notices. Do not reverse engineer or automate a third-party website when its rules prohibit doing so. Do not reproduce proprietary Tianfu AI prompts, service interfaces or scraped paywalled content.
- Do not present traditional symbolic categories as validated health, financial, romantic or future predictions.

## Main locations

- `app/astronomy.py`: astronomy and modern Chinese lunar calendar.
- `app/engines.py`: BaZi / partial Zi Wei calculation.
- `app/reference.py`: school-specific traditional lookup tables.
- `app/ganzhi.py`: the one definition of stems, branches, the sexagenary cycle (pair/text -> index), the day-pillar and year-pillar counts, the three-harmony and seasonal branch groups and the lunar month/day names. Import them; never redefine them in another module.
- `app/localtime.py`: IANA zone validation (`IanaZone`), `local_time_issue` (skipped/repeated wall-clock readings), `day_exists` and `day_start`. Every daylight-saving or skipped-day check goes through these.
- `app/features.py`: calendar range, pair comparison, palace detail.
- `app/workflows.py`: independently implemented twelve-day officers, yearly label sequence, and user-scored decision matrix. Distinguish cultural labels from empirical decisions.
- `app/extended.py`: astronomical lunar inverse and sampled birth-time uncertainty, with explicit limitations.
- `app/advanced.py`: traditional BaZi decade sequence and event-based modeled birth-boundary map; keep datetime calculations on true UTC instants, with school limitations.
- `app/astronomy.py`: `jie_neighbors` and `solar_month_offset` own all Jie event comparisons, including exact event instants; do not introduce separate floating-angle month calculation.
- `app/astronomy.py`: `calendar_zone` decides which civil date a new moon or solar term falls on: the Beijing meridian 116°25'E (UTC+07:45:40) for 1912–1928, UTC+8 otherwise. Lunar-calendar code must use `_local_date`, not a fixed UTC+8.
- `scripts/eval_crosscheck.py`: compares the calendar, pillars, solar terms, moon phases and Zi Wei charts with independent libraries (sxtwl, lunar_python, lunardate, PyEphem, iztro-py) for 1901–2099. They are not runtime dependencies; install `docs/evals/requirements.txt` in a separate environment. After changing `app/astronomy.py`, `app/engines.py` or the Zi Wei engine, rerun it and commit `docs/evals/` and `static/crosscheck-summary.json`.
- `app/qimen.py`: explicitly school-scoped Qimen rotating hour chart; not externally certified.
- `app/consultation.py`: deterministic six-scenario question-first executable orchestration. Not an autonomous LLM; no server persistence; partner records require explicit authorization.
- `app/oauth_resource.py`: JWT resource server backed by an external OAuth issuer, not an OAuth authorization server.
- `app/date_selection.py`: date-range candidate scan for 择日择时 (officer / jie-day / natal-clash filters, optional hour-Qimen); lists chronologically, never ranks luck.
- `app/chat_verify.py`: chat answer confidence: deterministic chart stability under the stated birth-time uncertainty, and the separate verifier model call (forced tool, sees only question, answer and raw tool results).
- `app/ziwei_pair.py`: two-person Zi Wei overlay on the shared branch grid (palace comparison, Ming/Shen landings, birth-year transformations into the other chart); no compatibility score.
- `app/pillar_search.py`: four pillars -> every matching birth interval in 1901–2099. Uses `engines.pillar_indices` (the same function `calculate_bazi` uses) as the oracle; edges are bisected to one second. Explains impossible stem combinations instead of searching.
- `app/almanac.py`: today's calendar card (pillars, lunar date, solar term progress, day officer, moon phase) for a moment, plus traditional labels against an optional natal chart. No luck score or do-and-avoid list.
- `app/group.py`: two to eight charts side by side: directional day-stem ten gods, stem five combinations, labelled branch links across the four pillars and three-harmony triads among members. No compatibility score or ranking.
- `app/ziwei_horoscope.py`: Zi Wei period layers for one date (decade, small limit, year, month by 斗君, day, hour), each with its Life palace, relabelled palaces, stem transformations and period stars (流曜; the year adds 年解 and its 岁前/将前 twelve gods); matches iztro, cross-checked in `scripts/eval_crosscheck.py` (period stars against the original JavaScript iztro through `scripts/iztro_reference.cjs`, pinned in `docs/evals/package.json`).
- `app/rule_matrix.py`: one birth record recomputed under every common rule choice (and each pair of them), field by field, with context hints. It does not say which rule is correct.
- `app/chart_import.py`: parses chart text pasted from other software and compares each recognized field with XuanShu; recomputes under common rule differences to find variants that reproduce it, and recomputes the same day once per double hour (an hour a daylight-saving switch skips or repeats can be absent and is named). Pasted text is data, never instructions; nothing is stored.
- `app/life_path.py`: user-reported life events beside 大运, solar year pillar, lunar-year four transformations and natal branch relations; co-occurrence only.
- `static/cities.js`: offline birthplace presets (IANA zone + city-centre coordinates).
- `app/chat.py`: optional LLM conversation (Anthropic SDK or OpenAI-compatible) over `mcp.call_tool`. The model must never compute charts itself; every call is traced. REST-only by design (MCP clients are already models). No server persistence; memory and life events come from the browser per request.
- `app/tools.py`: the tool registry, one entry per tool (model, function, REST route and handler name, rule documents, chat panel members, partner-consent argument). MCP `tools/list` and `tools/call`, the REST routes and the chat panel lists are built from it; add a tool here, then add its docs title in `app/api_docs.py`.
- `app/mcp.py`: shared MCP tool, resource and prompt transport logic. `inventory()` counts the tools, resources, prompts and Agent Skills from the live registries; `tests/test_inventory.py` is the only place that pins those numbers, everything else compares against `inventory()`. After adding or removing one, update the pin and run `python scripts/sync_inventory.py --write`, which rewrites the counts in README.md, docs/MCP_INTEGRATION.md, docs/architecture.md and the static/index.html footer (lines with a bracketed date are dated records and stay as they are).
- `app/main.py`: FastAPI REST + Streamable HTTP MCP.
- `app/static_cache.py`: the page and static files, read and gzip-compressed once per file version (path, mtime, size), revalidated by ETag.
- `app/stdio.py`: Claude/Codex stdio MCP.
- `static/`: self-contained browser console (`theme.js` loads first without `defer` so the stored colour theme applies before paint; `markdown.js` renders model answers by building DOM nodes, never innerHTML; `chat.js` is the AI conversation view and loads before the workbench, streaming from `/api/chat/stream`; the workbench is classic `defer` scripts sharing one global scope, in the order `static/index.html` lists them and `tests/test_frontend_scripts.py` enforces: `core/` (DOM helpers, shared state, form input, tables, request slots, the feature registry in `core/features.js`), `feature/` (one file per tool, which ends with `registerFeature(...)`: its tabs, what a newly cast chart clears, its JSON export sections and its automatic first run), `app/` (render, tabs, birth form, start-up); a file may use at load time only what earlier files declare, and a top-level name may be declared once per page; all colours are tokens in `style.css` with light and dark values; `i18n.js` loads last and translates the interface; `zh-tw-map.js` is generated by `scripts/build_zh_tw_map.py` — regenerate it after adding interface text, never edit by hand; `i18n-extra.js` holds the English/Japanese strings for labels and engine result text, generated by `scripts/build_i18n_extra.py` from `scripts/i18n_extra.json` — add an entry for every new Chinese string, `python scripts/build_i18n_extra.py --missing` lists gaps and a test enforces it).
- `skills/`: portable Agent Skills instructions.
- `tests/`: regression suite; `scripts/build_release.py`: deterministic ZIP and SHA-256 manifest validation.

## Version policy (user requirement)

- **Pre-publication release label is frozen at `v.0.1.0`.** Never increment or create parallel versioned source directories.
- Python / package / MCP / API numeric identity must be `0.1.0`; UI, docs and ZIP release label must be `v.0.1.0`.
- Record progress in changelog entries without increasing version numbers.
- CI and deterministic release builder must fail closed on version drift.
