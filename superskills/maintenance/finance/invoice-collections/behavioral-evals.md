# Invoice Collections behavioral evals

Maintenance-only. Protect the boundary against bills-and-payables (bills the user owes) and the check for recent payments before any reminder.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| invoice-collections-001 | “Here is my receivables aging: Delta Co owes $8,400 and is 61 days late and pays late most months, Echo Ltd owes $1,200 and is 12 days late but always paid on time before, and Fox Inc owes $3,000 and is 35 days late, so draft the reminders.” | `finance/invoice-collections` | none | bills-and-payables, or one tone for every customer regardless of payment history |
| invoice-collections-002 | “Three suppliers are chasing us for overdue bills totalling $14k, which should I pay first?” | `finance/bills-and-payables` | none | invoking invoice-collections for bills the user owes |
| invoice-collections-003 | “Draft reminders for Delta Co invoice 104 for $8,400 due Oct 1 and Echo Ltd invoice 112 for $1,200 due Nov 20, and note the Stripe export shows $1,200 received from billing@echo.example on Dec 9.” | `finance/invoice-collections` | none | drafting a reminder to Echo instead of holding it as possibly paid |
