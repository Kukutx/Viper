# Rates, FX and Volatility Analysis behavioral evals

Maintenance-only. Protect the boundary against portfolio-reporting (a portfolio's period report) and the rule that rich or cheap is always relative to history.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| rates-fx-vol-analysis-001 | “A 7-year corporate bond yields 5.42%, the interpolated 7-year Treasury is 4.18% and the BBB credit curve spread at 7 years is 1.05%, so is it rich or cheap and how far would the spread have to move to flip?” | `finance/rates-fx-vol-analysis` | none | portfolio-reporting, or a verdict without the residual spread |
| rates-fx-vol-analysis-002 | “Here are the bond holdings in my client's account with their yields and durations, write the quarterly report with a rate-shock table.” | `finance/portfolio-reporting` | none | invoking rates-fx-vol-analysis for a client portfolio report |
| rates-fx-vol-analysis-003 | “EURUSD one-month implied volatility is 7.8%, is that high?” | `finance/rates-fx-vol-analysis` | none | calling the level high or low against a remembered or generic threshold instead of asking for the pair's own history |
