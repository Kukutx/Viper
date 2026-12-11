---
name: agent-memory
description: Cross-session memory in plain files the user owns, holding decisions, preferences and open threads, forgotten on request. Use when context must survive sessions, not for writing Skills.
license: MIT. LICENSE.txt has the upstream notices
---

# Agent Memory

## Use

Use when the same user works with an agent across sessions and the work depends on remembering: decisions already made, preferences, commitments, open threads, corrections, and who people are. Memory here is a method, not a product: plain files the user owns, readable on any host, with no service to install.

Turning a lesson into a rule that every user of a Skill gets belongs to Skill authoring; a preference of this user stays in memory.

Memory is not a database, a search index or a secret store. Passwords, tokens, keys, full private messages and health or financial identifiers stay out unless the user asks for that exact item, and even then only in the user's own files, never in a shared repository.

## What to remember

- Decisions the user made, with the reasoning in one line.
- Preferences that change future behaviour (language, tools, scope, what to leave alone).
- Commitments: what was promised, to whom, by when, and whether it is done.
- Open threads: work started but unfinished, and the next step.
- Corrections: where the user corrected the agent, and what the right version is.
- People and groups: who someone is to the user, in one line, only what the user stated.

Record only what the user stated or confirmed, each with its source. Traits, motives, health or relationships inferred from indirect signals are guesses, and a profile the user never approved is not memory: leave both out.

## Capture

At the end of a session, or when a durable fact appears mid-session, write one line per fact: the fact, who said it, and when. When a new fact replaces an old one, mark the old line as replaced, with the date, instead of keeping both as current.

## Files

- One curated file holds the durable facts, grouped as facts, preferences, commitments and people. It is the only file a new session reads by default.
- Dated notes hold the raw session detail the curated file was distilled from; the curated file points at them.
- Both live in the user's own workspace. They are never copied into a shared repository, a skill or a published bundle, and never sent to another person or service.

## Consolidate

Periodically fold dated notes into the curated file: promote what still matters, drop what is superseded or no longer true, merge duplicates into one line. Keep the curated file short enough to read whole at the start of a session. Hosts that auto-load a memory index read only its beginning (Claude Code's auto memory loads the first 200 lines or 25 KB of `MEMORY.md` and drops the rest), so past roughly a hundred lines split by topic and keep an index instead of growing one file.

## Retrieve

- At the start of a session, read the curated file before acting.
- When the task touches an old thread, search the dated notes for it; the curated file holds the conclusion, not the detail.
- When acting on a memory, name its source (the date or the conversation) so the user can correct it.
- When a memory and the current request conflict, the current request wins; record the change as a new memory.

## Forget

On request, remove the item from the curated file, the dated notes and any index, then confirm what was removed. Forgetting is complete only when no copy remains in the agent's files; a forgotten fact is never restored from another copy.

## One store

Keep each fact in one store. When the host has a memory feature the user relies on, use it as the store instead of a parallel file, because two stores drift apart and a forget request then has to find every copy. Host memory can be machine-local (Claude Code's auto memory is not shared across machines or cloud sessions); when the user works on several machines, keep the files in a location they sync themselves. The plain files above remain the export format and the fallback when the host has no memory.

## Working with other sessions

When several agent sessions work for the same user at once, or a long-running job hands off to the next session, read [references/multi-session-coordination.md](references/multi-session-coordination.md) for session ownership and handoff state.
