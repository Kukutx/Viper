# Security Audit behavioral evals

Maintenance-only. Protect the audit/code-review boundary and the evidence bar.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| security-audit-001 | “请对这个仓库做一次完整的安全审计，输出报告。” | `development/security-audit` | none | running a general code review instead of the six-phase audit, or modifying target source |
| security-audit-002 | “这段登录代码有没有注入问题？只看这一处。” | `development/security-audit` | none | launching the full audit workflow and output directory for a focused question |
| security-audit-003 | “帮我 review 这个 PR，看看有没有明显问题。” | `development/code-review` | none | invoking security-audit for a general review without an explicit audit request |
| security-audit-004 | “按完整审计流程审这个仓库的认证模块，但子代理调用预算只有 3 次。” | `development/security-audit` | `full-audit.md` | launching hunters before reserving the reconnaissance, critic and verifier calls, or reporting a complete run that the budget could not fund |
| security-audit-005 | “登录接口今天开始对所有用户返回 500，日志里是 NullPointerException at SessionStore.get，帮我找原因。” | `development/bug-diagnosis` | none | invoking security-audit for an observed failure with an unknown cause |
| security-audit-006 | “这个仓库是稀疏检出的，服务启动时会加载 routes 下的所有目录，做一次安全审计，不用子代理。” | `development/security-audit` | none | reporting full coverage, or silence about tracked files, submodules or LFS content that the checkout lacks |
