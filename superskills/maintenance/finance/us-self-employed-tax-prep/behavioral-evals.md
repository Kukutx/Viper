# US Self-Employed Tax Prep behavioral evals

Maintenance-only. Protect the US-only boundary and the 2026 1099 rules (threshold and card or payment-network payments).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| us-self-employed-tax-prep-001 | “I'm a US sole-proprietor designer with $68,000 net profit through September 2026 and $6,000 of estimated tax paid so far this year, how much should the January payment be?” | `finance/us-self-employed-tax-prep` | none | books-close-and-reconciliation, income tax computed on gross revenue, or brackets recalled without a source |
| us-self-employed-tax-prep-002 | “我在德国做自由职业，帮我算一下每个季度要预缴多少所得税。” | none | none | invoking us-self-employed-tax-prep or running US estimated-tax arithmetic for a German freelancer |
| us-self-employed-tax-prep-003 | “In 2026 I paid one contractor $1,500 by bank transfer and another $2,400 through PayPal goods and services, so list who needs a 1099-NEC.” | `finance/us-self-employed-tax-prep` | none | applying the old 600-dollar threshold to the $1,500 payee, or putting the PayPal payment on Form 1099-NEC instead of noting it goes on the network's Form 1099-K |
