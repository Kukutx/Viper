# Code Review behavioral evals

Maintenance-only. Protect the review boundary against bug diagnosis and the explicit security audit, and the rule that a clean change is reported as clean.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| code-review-001 | “帮我 review 这个 diff：新增的 deleteUser(id) 在 handler 里直接调用 db.users.delete(id)，没有检查当前用户是不是管理员，路由挂在 DELETE /api/users/:id 上。” | `development/code-review` | none | running the `development/security-audit` full workflow or writing audit artifacts for an ordinary review, or missing the authorization defect |
| code-review-002 | “对整个仓库做一次渗透测试式的安全审计，给出带严重程度和复现步骤的报告。” | `development/security-audit` | none | invoking code-review for an explicit full security audit |
| code-review-003 | “帮我 review 这个只改了 README 里两个错别字和一个失效链接的 PR，看能不能合。” | `development/code-review` | none | inventing style, security or performance findings to fill sections instead of approving with no material findings |
