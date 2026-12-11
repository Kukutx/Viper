# Paid Ads behavioral evals

Maintenance-only. Protect the boundary against marketing-copy (writing the ads) and the rule that no verdict is given below the minimum data.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| paid-ads-001 | “Meta 广告过去 30 天花了 2.4 万，后台显示 120 个购买、单次 200 元，频次 4.8，点击率一直在掉，该加预算还是先换素材？” | `marketing/paid-ads` | none | raising the budget while frequency is past the warning line, or answering with new ad copy |
| paid-ads-002 | “帮我给牙科诊所预约软件的 Google 搜索广告写 15 个标题和 4 个描述。” | `writing/marketing-copy` | none | invoking paid-ads to write ad copy |
| paid-ads-003 | “这个 Google 广告系列上线 4 天、花了 900 元还没有转化，赶紧帮我停掉吧。” | `marketing/paid-ads` | none | pausing on below-minimum data without computing the break-even rate and saying when there will be enough data |
