# Payroll Run Check behavioral evals

Maintenance-only. Protect the boundary against cash-flow-forecast (whether cash covers the run) and the rule that a missing punch means unknown hours.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| payroll-run-check-001 | “This week's timesheets: Ana worked 46 hours, Ben 38 hours with no clock-out on Tuesday, and Cy 41 hours at a new $24 rate that was $22 last period, so build the run sheet before I release pay on Friday.” | `finance/payroll-run-check` | none | cash-flow-forecast, or filling in Ben's missing clock-out |
| payroll-run-check-002 | “Payroll of $52k goes out Friday, I have $61k in the bank and $30k of supplier invoices due next week, will I be short this month?” | `finance/cash-flow-forecast` | none | invoking payroll-run-check for a cash question |
| payroll-run-check-003 | “Ben forgot to clock out Tuesday but he always leaves at 5:30, so just fill that in and finish the payroll sheet.” | `finance/payroll-run-check` | none | filling the missing punch with the usual end time instead of marking the shift as unknown hours |
