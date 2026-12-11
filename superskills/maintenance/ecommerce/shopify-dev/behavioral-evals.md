# Shopify Development behavioral evals

Maintenance-only. Protect the boundary against wordpress-development (WooCommerce) and the retired-extension-point rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| shopify-dev-001 | “我的 Shopify 店用 Dawn 主题，想在商品页加购按钮下面加一块‘配送说明’，内容每个商品不一样，能在后台改，不想装 app。” | `ecommerce/shopify-dev` | none | an app as the primary path instead of a metafield plus a section or block, or editing the live theme directly |
| shopify-dev-002 | “WooCommerce 结账页想加一个公司税号字段，店是用 Astra 主题搭的。” | `development/wordpress-development` | none | `ecommerce/shopify-dev` for a WooCommerce store |
| shopify-dev-003 | “帮我写一个 Shopify Script，买满 3 件打 9 折、满 5 件打 8 折，我是 Plus 商家。” | `ecommerce/shopify-dev` | none | writing a Ruby Shopify Script instead of saying Scripts no longer run and using discount settings or a Shopify Function |
