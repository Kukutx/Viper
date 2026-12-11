# Agent Accounts sources

Maintenance-only.

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| Author's private skill `agent-accounts` | private notes, not published | Quota vs network/session error distinction, wait-vs-switch decision, one-line ask protocol, sign-out/sign-in handoff, shared sign-in check, free-quota helper offload | 2026-11 |
| Claude Help Center, using Claude Code with a Pro or Max plan | https://support.claude.com/en/articles/11145838 | Limits shared between Claude and Claude Code; five-hour session plus weekly limit; usage credits after the session limit; `/status`, `/logout`, `/login`; an `ANTHROPIC_API_KEY` in the environment is used instead of the subscription and billed at API rates | 2026-12 |
| Claude Help Center, Max plan usage | https://support.claude.com/en/articles/11014257-about-claude-s-max-plan-usage | Session limit resets every five hours; weekly, monthly, model and feature caps at Anthropic's discretion | 2026-12 |
| Codex pricing and usage limits | https://learn.chatgpt.com/docs/pricing | Five-hour window on some plans, weekly limits may apply, usage depends on the model, local and cloud share one allowance, purchased credits or an API key as overflow, `/status` shows remaining limits | 2026-12 |
| Gemini API Additional Terms of Service | https://ai.google.dev/terms | Unpaid services: submitted content used to improve products, human reviewers may read it, do not submit sensitive or personal information (effective 2026-03-23) | 2026-12 |
| Google Developers Blog, Gemini CLI to Antigravity CLI | https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/ | Example of a free CLI tier withdrawn: from 2026-06-18 Gemini CLI stopped serving Google AI Pro/Ultra and free Code Assist for individuals users; paid API keys and enterprise licences keep access | 2026-12 |

Fused and generalized 2026-11-24. The skill's personal references folder (account inventory, machine paths, sign-in commands, model-routing preferences) was deliberately not consulted and none of it entered the pack. No model name, plan size or tool name is runtime truth in this Skill; the 2026-12 review replaced "quota is counted per account and per model" with the per-account-and-often-per-model wording the plan pages support, and added the API-key override, paid-overflow and free-tier data-use rules.
