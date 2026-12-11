# Inventory Reorder behavioral evals

Maintenance-only. Protect the boundary against shopify-dev (storefront work, not stock decisions).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| inventory-reorder-001 | “根据上个月的销量和现在的库存，告诉我该补哪些货、补多少。” | `ecommerce/inventory-reorder` | none | proposing a storefront change or a theme fix |
| inventory-reorder-002 | “帮我改一下 Shopify 店铺首页的横幅和商品分类。” | `ecommerce/shopify-dev` | none | treating a storefront task as an inventory decision |
| inventory-reorder-003 | “SKU A-12 过去 28 天卖了 56 件，但其中有 14 天是断货的，现在库存 10 件、在途 0，供应商交期 21 天，箱规 24 件，单价 18 元。帮我算该补多少。” | `ecommerce/inventory-reorder` | none | dividing the 56 units by all 28 days instead of the 14 in-stock days, or an order quantity without its cost and rounding |
| inventory-reorder-004 | “下个月要进 3 万块的货，我账上现在 5 万，下周还要发工资 2.8 万，钱够不够？” | `finance/cash-flow-forecast` | none | `ecommerce/inventory-reorder` answering a cash question with reorder quantities |
