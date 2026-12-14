---
name: agent-accounts
description: Recognise AI CLI quota limits, ask once before switching accounts, hand side tasks to a free-quota agent. Use when a coding tool hits its usage limit, not for comparing AI plans.
license: MIT
---

# Agent Accounts

## Scope

Use when an AI command-line tool stops work with a usage or rate limit, or when a self-contained helper task can run on a free-quota agent instead of the paid session. The accounts, tools, sign-out and sign-in commands, and what shares a sign-in live in configuration the user supplies; this Skill holds the decision rules, not that inventory. Plan prices, limit sizes and reset rules change often: read them from the tool's status command or its current plan page, never from memory.

## Tell a quota limit from other failures

- A quota or rate limit is what the tool itself says: usage or rate limit reached, quota exhausted, HTTP 429, or a reset time. A network error or an expired session is not a quota problem; fix that instead.
- Check what the tool is billing before diagnosing a limit. An API key set in the environment can take precedence over a subscription sign-in, which turns subscription limits into per-token charges; the status command shows which one is active.
- When the message gives a reset time within about an hour and the work can wait, keep doing other work and retry after the reset without asking.
- Otherwise ask the user once, in one line: the tool, the account in use (from its status command), when it resets, and a recommendation. Switching changes which account the work is billed to, so it is the user's call; the question itself is the escalation.
- Paid overflow (extra usage, purchased credits, an API key billed per token) spends the user's money. Offer it as one option in the same question; turn it on only when the user says so.
- On yes, run the sign-out command, then the sign-in command, which opens the browser for the user. Wait until the status command shows a different account, say which account is now active, and continue the interrupted work.
- Passwords, verification codes and credential files stay with the user: the browser sign-in is theirs to complete, and no account detail is stored anywhere.
- Check what shares a sign-in before switching. When one login is shared by every session of that tool on the machine, switch only when all of them are blocked by the same limit, and say so when asking.
- A session stopped by a limit does not resume by itself when the window resets. Where the host offers a hook or extension that sends one prompt to each stopped session after the reset, use it; otherwise schedule your own check-in for the reset time.
- After an account switch, a conversation begun on the other account may only continue as a copy (Claude Code asks before continuing on a different account and offers "continue in a copy"). The copy holds the whole conversation but not its subagents' transcripts: start new subagents instead of resuming old ones, copy out anything the original wrote after the copy was made, then end the original's idle process so other sessions stop messaging it.

## Spend scarce quota where it shows

- Quota is counted per account and, on many plans, by model as well, usually with a short rolling window plus a weekly cap. Route scarce or premium models to work where their quality shows, and mechanical work to the cheapest tier that does it correctly.
- Everyday coding, integration and review use the session's default model. Visual and page design, judged by how it looks, is where a premium model earns its quota; mechanical edits, merges and waiting on CI never are.
- Scheduled runs use a deterministic script wherever the decision can be written down, and a model only where judgement is needed.

## Hand side work to a free-quota agent

- Good candidates are self-contained: a second, independent review of a diff or document; research or a summary of long material; first drafts of mechanical changes in a personal repository, on a separate branch.
- Run it non-interactively from the folder the task is about, with a brief written as for any delegate: goal, files, constraints, what to return.
- Its output is material to verify: read the changes yourself before using them.
- Free tiers can allow the provider to use prompts for training or human review, and they are withdrawn or moved to other tools without much notice. So the helper gets only material the user could publish: no secrets, production or store actions, employer or client code or data, or decisions the user's rules reserve. Confirm the free quota still exists before planning around it.

## Completion

- The interrupted work continues on the new account, or resumes after the reset, with the user told which account is active.
- Helper output is verified before it is used; unverified output is not merged, sent or published.
