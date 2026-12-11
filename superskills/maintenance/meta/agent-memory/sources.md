# Agent Memory sources

Maintenance-only.

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| thedotmack/claude-mem | https://github.com/thedotmack/claude-mem | Session capture: hooks record tool activity, an observer condenses it into observations and a session summary, the next session starts from a compact index (Apache-2.0) | 2026-12 |
| mem0ai/mem0 | https://github.com/mem0ai/mem0 | Extracting memories from conversation. Its 2026 algorithm is add-only (no update or delete), so this Skill's own consolidate and replace rules are not taken from it (Apache-2.0) | 2026-12 |
| getzep/graphiti | https://github.com/getzep/graphiti | Temporal facts: each fact has a validity window and a superseded fact is invalidated, not deleted, which backs the "mark the old line as replaced, with the date" rule (Apache-2.0) | 2026-12 |
| Claude Code memory docs | https://code.claude.com/docs/en/memory | Host memory example: auto memory in `~/.claude/projects/<project>/memory/`, `MEMORY.md` index of which only the first 200 lines or 25 KB load at session start, machine-local and not shared across machines or cloud environments | 2026-12 |
| Author's private skill `owner-workspace` | private notes, not published | Session-ownership map, leaving other sessions' work alone, outbound actions wait for explicit OK, owner-only steps go to the single hand-off place, no temp files/branches/reminders left behind | 2026-11 |
| Author's private inbox note | private notes, not published | Long-horizon handoff pattern: per-handoff state files plus an append-only log | 2026-11 |

The two Notion rows feed only `references/multi-session-coordination.md`, fused and generalized 2026-11-24; the skill's personal references folder was not consulted and none of it entered the pack.

Methodology only: no code was copied from the three repositories and no tool is required or bundled. The 2026-12 review removed the tool names from the runtime Skill (a source inventory does not change behaviour), added the one-store and index-size rules from the Claude Code memory docs, and corrected the mem0 row, which earlier credited it with consolidation.
