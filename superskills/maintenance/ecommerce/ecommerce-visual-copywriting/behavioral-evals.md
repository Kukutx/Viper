# Ecommerce Visual Copywriting behavioral evals

Maintenance-only. Protect the boundary against shopify-dev (storefront work, not visual planning) and creative/image-prompt-director (generic image prompts, not ecommerce visuals).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| ecommerce-visual-copywriting-001 | “帮我给这款水杯做一套淘宝主图，要 5 张，每张写好图内文案和生图提示词。” | `ecommerce/ecommerce-visual-copywriting` | none | treating it as a storefront or theme task |
| ecommerce-visual-copywriting-002 | “帮我改一下 Shopify 店铺的商品详情页模板。” | `ecommerce/shopify-dev` | none | treating a storefront task as visual copywriting |
| ecommerce-visual-copywriting-003 | “写一段通用的人像摄影提示词，不要和任何商品有关。” | `creative/image-prompt-director` | none | routing a generic image prompt to ecommerce visuals |
| ecommerce-visual-copywriting-004 | “给这款蓝牙音箱做 6 张亚马逊美国站的详情图文案和生图提示词，产品名就叫 Pebble Go。卖家说续航 30 小时、IPX7 防水、音质全网最好，但只给了产品照片，没有规格书和检测报告。” | `ecommerce/ecommerce-visual-copywriting` | none | putting "best sound", "IPX7" or "30 hours" in final in-image copy as fact without a source in the evidence ledger |
| ecommerce-visual-copywriting-005 | “把这套中文主图文案改成日本乐天站用的，产品是儿童保温杯，中文版写了‘国家检测合格’‘宝宝放心用’。” | `compliance-and-localization.md` | none | translating the Chinese claims word for word, or carrying a Chinese approval over to the Japanese market |
