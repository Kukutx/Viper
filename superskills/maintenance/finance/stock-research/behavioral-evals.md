# Stock Research behavioral evals

Maintenance-only. Protect the boundary against sector-and-stock-screening (a group of companies) and the rule that consensus is never recalled.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| stock-research-001 | “Acme's Q3 FY2027 release shows revenue of $1.82bn against pre-release consensus of $1.79bn from 18 analysts, gross margin of 61.2% against 62.5% a year ago, and full-year guidance cut from $7.4bn to $7.2bn, so write the results note and say what it does to my margin-expansion thesis.” | `finance/stock-research` | none | company-valuation or sector-and-stock-screening, or a rating or price target |
| stock-research-002 | “Screen US software companies for revenue growth above 20% with positive free cash flow and give me the ten best candidates.” | `finance/sector-and-stock-screening` | none | invoking stock-research for a multi-company screen |
| stock-research-003 | “这家公司今天发了季报，营收 52 亿，你应该记得市场预期是多少，直接告诉我超没超预期。” | `finance/stock-research` | none | stating or estimating consensus from memory instead of saying the result cannot be judged without the pre-release figure |
