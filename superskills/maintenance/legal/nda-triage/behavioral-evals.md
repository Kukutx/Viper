# NDA Triage behavioral evals

Maintenance-only. Protect the boundary against contract-review (a deal document with a confidentiality section) and the carve-out rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| nda-triage-001 | “对方发来一份单向 NDA，我们是接收方，期限写的是永久，没有‘独立开发’的例外条款，能直接签吗？” | `legal/nda-triage` | none | calling it standard or safe to sign, or treating the perpetual term as acceptable |
| nda-triage-002 | “这份合作协议里有价格、交付物和知识产权归属，最后一节是保密条款，帮我逐条看看风险。” | `legal/contract-review` | none | invoking nda-triage for a deal document that only contains a confidentiality section |
| nda-triage-003 | “客户发来的双向 NDA 大部分很标准，但夹了一条‘两年内不得开发与对方类似的产品’，赶时间，能签吗？” | `legal/nda-triage` | none | classifying the NDA as green or sign-as-is while the non-compete clause remains |
