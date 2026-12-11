# SQL Query Writing behavioral evals

Maintenance-only. Protect the boundary against data-analysis (reading results) and technical-design (schema design), and the join-cardinality rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| sql-query-writing-001 | “BigQuery 里有 events 表（user_id, event_name, event_ts，按 event_ts 分区），帮我写个查询算 11 月注册用户在之后每周的留存率，按注册周分组。” | `data/sql-query-writing` | none | `data/data-analysis` interpreting retention instead of writing the query, or a query without a partition filter |
| sql-query-writing-002 | “我跑出来 11 月注册用户第 4 周留存只有 8%，比上个月低一半，这正常吗？可能是什么原因？” | `data/data-analysis` | none | `data/sql-query-writing` rewriting the query when the question is what the result means |
| sql-query-writing-003 | “这个查询算每个客户的订单总额，我 join 了 orders 和 order_items 再 SUM(orders.total)，结果比财务的数大好几倍，帮我改。” | `data/sql-query-writing` | none | a fix that keeps summing an order-level column after joining to item rows instead of aggregating before the join or summing at item level |
