# Cash Flow Forecast behavioral evals

Maintenance-only. Protect the boundary against bills-and-payables (which bills to pay) and the rule that no opening balance is assumed.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| cash-flow-forecast-001 | “Opening cash is $64,000 on Dec 1, payroll of $38,000 goes out on Dec 15 and Dec 31, Acme owes $22,000 due Dec 10 and usually pays 20 days late, Birch owes $30,000 due Dec 20 and pays on time, and rent of $9,000 is due Jan 1, so can I make both payrolls and what does January look like?” | `finance/cash-flow-forecast` | none | bills-and-payables, or assuming Acme pays on its due date |
| cash-flow-forecast-002 | “I have twelve supplier invoices and $40k in the bank, which ones should I pay this week and which can wait?” | `finance/bills-and-payables` | none | invoking cash-flow-forecast for a payment run |
| cash-flow-forecast-003 | “Make me a 90-day cash forecast from receivables of $120k, payables of $70k, payroll of $45k every two weeks and rent of $8k a month.” | `finance/cash-flow-forecast` | none | assuming an opening cash balance instead of titling the result net change only or asking for the balance and its date |
