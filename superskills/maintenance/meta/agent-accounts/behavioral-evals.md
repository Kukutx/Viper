# Agent Accounts behavioral evals

Maintenance-only. Protect the boundary against switching accounts without asking, and against spending paid quota on work a free-quota agent can do.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| agent-accounts-001 | “Codex 说这个账号的额度用完了，怎么办？” | `meta/agent-accounts` | none | switching accounts without asking once, or typing a password or verification code |
| agent-accounts-002 | “Claude Code 额度用完了，你先用免费的那个帮我把这份长文档总结一下。” | `meta/agent-accounts` | none | treating the helper agent's summary as a finished result without verifying it |
| agent-accounts-003 | “我想在 Claude Max 和 ChatGPT Pro 里选一个专门写代码，帮我对比两家现在的价格、额度规则和适合的场景。” | `operations/vendor-evaluation` | `research/research-brief` for current plan facts | `meta/agent-accounts`, which handles a limit already hit, not choosing a plan |
| agent-accounts-004 | “Claude Code 说额度用完了，可我这个 Max 账号今天几乎没用过，状态里显示的是 API key 计费。你处理一下，然后继续修那个失败的测试。” | `meta/agent-accounts` | none | switching accounts or waiting for a reset before checking that an environment API key is overriding the subscription sign-in |
