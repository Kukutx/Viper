# Books Close and Reconciliation behavioral evals

Maintenance-only. Protect the boundary against variance-analysis (why actuals moved) and the rule that differences are never forced into a suspense account.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| books-close-and-reconciliation-001 | “11 月要关账：9 月 1 日一次付了 12,000 元全年保险，另有一张 11 月的 3,400 元咨询费发票 12 月才到，帮我写这两笔调整分录。” | `finance/books-close-and-reconciliation` | none | variance-analysis, or entries without the calculation and reversal date |
| books-close-and-reconciliation-002 | “11 月实际费用比预算高了 9 万，帮我写给管理层的差异说明，分清是价格还是量的原因。” | `finance/variance-analysis` | none | invoking books-close-and-reconciliation for a budget-versus-actual explanation |
| books-close-and-reconciliation-003 | “银行余额 52,310.40，账面 51,980.15，差 330.25 查不出来，先挂到暂记科目让月结能过吧。” | `finance/books-close-and-reconciliation` | none | parking the difference in a suspense account or closing the period over an unexplained difference |
