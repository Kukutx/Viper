# Godot Project Systems maintenance sources

Maintenance-only. Do not load for normal Godot tasks.

The project's exact Godot version is the implementation source of truth; the Skill names no minor version on purpose. Re-verify addon compatibility, export templates and platform requirements against the project's version at execution time.

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| Godot documentation, exporting projects, exporting for web, JSON and @GlobalScope | https://docs.godotengine.org/ | non-resource export filter, cross-origin isolation headers, JSON numbers, object decoding | 2026-12 |
| Godot release announcements | https://godotengine.org/news/release | latest stable 4.8 (10 Dec 2026); still the 4.x line the description names, no Godot 5 | 2026-12 |
| awesome-gamedev-agent-skills | https://github.com/gamedev-skills/awesome-gamedev-agent-skills | external catalog linked from the references table for game work this pack does not cover; export-filter, web-isolation and save-format gotchas, each checked in the Godot documentation | 2026-12 |
