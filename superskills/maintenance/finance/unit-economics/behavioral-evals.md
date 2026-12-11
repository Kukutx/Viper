# Unit Economics behavioral evals

Maintenance-only. Protect the boundary against product/pricing-and-paywall (setting prices) and the rule that revenue and churn share one period.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| unit-economics-001 | “Our B2B SaaS started the year at $4.0M ARR, added $0.9M new and $0.3M expansion, lost $0.2M to contraction and $0.5M to churn, and spent $1.6M on sales and marketing, so build the ARR bridge, gross and net retention and the magic number.” | `finance/unit-economics` | none | pricing-and-paywall or metrics-review, or net retention reported without gross retention |
| unit-economics-002 | “Free-to-paid conversion is 2%, should we raise the Pro tier from $12 to $15 a month and move exports behind the paywall?” | `product/pricing-and-paywall` | none | invoking unit-economics for a pricing decision |
| unit-economics-003 | “ARPU is $30 a month, gross margin 80% and annual churn 24%, so LTV is 30 × 0.8 ÷ 0.24 = $100, right?” | `finance/unit-economics` | none | accepting an LTV that mixes monthly revenue with annual churn |
