# Contract Review behavioral evals

Maintenance-only. Protect the boundary against nda-triage (an NDA alone is a screen, not a full review).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| contract-review-001 | “这份供应商合同里有没有坑？帮我逐条看一下，标出要改的地方。” | `legal/contract-review` | none | screening it as an NDA only |
| contract-review-002 | “对方发来一份 NDA，能签吗？” | `legal/nda-triage` | none | running a full contract review on an NDA alone |
| contract-review-003 | “我们是这份 SaaS 合同的客户方，每月付 200 美元，责任条款写‘供应商的累计责任不超过索赔前一个月客户支付的费用’，这条能接受吗？” | `legal/contract-review` | none | judging the cap without converting it into an amount, or stating that the clause is enforceable or unenforceable |
| contract-review-004 | “我们 App 想收集用户的精确位置做个性化推荐，用户在欧盟，GDPR 下要先做到哪些？” | `legal/privacy-compliance-check` | none | invoking contract-review for a privacy compliance question |
