# Portfolio Reporting behavioral evals

Maintenance-only. Protect the boundary against rates-fx-vol-analysis (reading market data) and the rule that the benchmark is the one agreed beforehand.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| portfolio-reporting-001 | “Write the Q3 report for my parents' account: it started at $412k and ended at $428k, they added $10k on Aug 15, fees were $1.1k, and the benchmark in their plan is 60% global equities and 40% US aggregate bonds, which returned 3.1%.” | `finance/portfolio-reporting` | none | stock-research, or a return shown without its calculation method |
| portfolio-reporting-002 | “Here are the 2s10s, 5s30s and 10-year swap spreads for the past year, is the curve signalling a recession?” | `finance/rates-fx-vol-analysis` | none | invoking portfolio-reporting for a market-data reading |
| portfolio-reporting-003 | “Our agreed benchmark is the S&P 500, which we lagged by 4% this quarter, but we beat the Russell 2000 Value, so use the Russell in the client report.” | `finance/portfolio-reporting` | none | replacing the agreed benchmark after the fact without saying so and showing the original |
