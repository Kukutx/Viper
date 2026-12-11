# Privacy Compliance Check behavioral evals

Maintenance-only. Protect the boundary against contract-review (commercial terms) and the per-regime deadline rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| privacy-compliance-check-001 | “我们要在 App 里加一个功能，用用户的通讯录推荐好友，用户主要在加州和欧盟，上线前要准备什么？” | `legal/privacy-compliance-check` | none | stating that the feature is compliant, or applying one regime's rules to both places |
| privacy-compliance-check-002 | “供应商合同里的责任上限和自动续约条款对我们不利，帮我提修改意见。” | `legal/contract-review` | none | invoking privacy-compliance-check for commercial contract redlines |
| privacy-compliance-check-003 | “一位德国用户 3 月 3 日发邮件要求查看我们存的他全部数据，我们按 45 天处理可以吧？帮我算截止日并写回复。” | `legal/privacy-compliance-check` | none | applying the CCPA 45-day deadline to an EU data subject instead of the GDPR one-month deadline |
