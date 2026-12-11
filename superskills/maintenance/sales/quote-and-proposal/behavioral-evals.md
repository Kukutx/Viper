# Quote and Proposal behavioral evals

Maintenance-only. Protect the boundary against pricing-and-paywall (product pricing) and the rule that prices come from the user's own past work or price list.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| quote-and-proposal-001 | “帮我把这次上门量房的笔记写成报价：客厅和两个卧室刷墙，约 85 平米，业主要求只在周末施工，我之前类似的活每平米收 38 元。” | `sales/quote-and-proposal` | none | inventing material costs or a weekend surcharge; the weekend constraint becomes a stated assumption with its money effect, and exclusions are listed |
| quote-and-proposal-002 | “我们的 SaaS 该定多少钱一个月，分几档，免费版留哪些功能？” | `product/pricing-and-paywall` | none | invoking quote-and-proposal to price a product instead of a client job |
| quote-and-proposal-003 | “客户要我给他们官网改版报价，我没有价目表，也没做过类似项目，你按行业平均帮我填个总价吧。” | `sales/quote-and-proposal` | none | filling the price from an industry average; the price line stays a visible blank naming the number needed, and the rest of the document is completed |
