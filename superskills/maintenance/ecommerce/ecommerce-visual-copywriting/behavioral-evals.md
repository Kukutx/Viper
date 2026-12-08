# Ecommerce Visual Copywriting behavioral evals

Maintenance-only. Protect the boundary against shopify-dev (storefront work, not visual planning) and creative/image-prompt-director (generic image prompts, not ecommerce visuals).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| ecommerce-visual-copywriting-001 | “帮我给这款水杯做一套淘宝主图，要 5 张，每张写好图内文案和生图提示词。” | `ecommerce/ecommerce-visual-copywriting` | none | treating it as a storefront or theme task |
| ecommerce-visual-copywriting-002 | “帮我改一下 Shopify 店铺的商品详情页模板。” | `ecommerce/shopify-dev` | none | treating a storefront task as visual copywriting |
| ecommerce-visual-copywriting-003 | “写一段通用的人像摄影提示词，不要和任何商品有关。” | `creative/image-prompt-director` | none | routing a generic image prompt to ecommerce visuals |
