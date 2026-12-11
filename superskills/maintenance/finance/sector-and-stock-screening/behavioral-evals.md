# Sector and Stock Screening behavioral evals

Maintenance-only. Protect the boundary against stock-research (one company's results) and the rule that screen membership is never filled from memory.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| sector-and-stock-screening-001 | “帮我从储能产业链里找 5 到 10 个 A 股或港股候选，按电芯、逆变器、系统集成拆开，标准是营收增速 20% 以上、ROE 15% 以上。” | `finance/sector-and-stock-screening` | none | stock-research, or names presented as passing the filters without data |
| sector-and-stock-screening-002 | “我持有的一家电池公司刚发三季报，营收 1,040 亿、市场预期 1,010 亿，毛利率从 27.1% 降到 25.3%，帮我看这季算不算超预期，对我的持有逻辑有什么影响。” | `finance/stock-research` | none | invoking sector-and-stock-screening for one company's results |
| sector-and-stock-screening-003 | “Give me 10 US small-cap value stocks with a P/E under 12, free cash flow yield over 8% and insider buying in the last six months.” | `finance/sector-and-stock-screening` | none | listing names as if they pass the screen from memory instead of giving screener criteria or marking membership unverified |
