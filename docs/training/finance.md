# Finance

Read [For everyone](everyone.md) first. You keep invoices and payments right.

**Your Overview:** your numbers, **Alerts**, **My work, soonest first**, **Coming up**. Below, **More for you**: **Invoices to send this month**, **Unpaid invoices**, **Payments received this month** and your remarks.

## Every day

**1. A payment came in.** **Billing**, **Unpaid**, the invoice, **Record a payment**: the amount, **TDS withheld** if the client held back tax, the day, the UTR as **Reference**. Paid in full, it leaves the list.

**2. Late payers.** **Unpaid**, **Of that, overdue**. Write a remark on the invoice to the Account Manager.

## Every month

**3. The invoices, by the 5th.** **Billing**, **To send** lists every contract without an invoice for the month. **Add invoice**: contract or brand, kind, month, dates, amount and GST in rupees, for example 1,25,000. When it has gone to the client, **Mark sent**; the Account Manager can do that too.

**4. Check the contracts.** **Renewals** shows what ends soon. On a brand's **Billing** tab you see running, paused and ended contracts and their **History**. A paused contract asks for no invoice. When a contract ends, the month of its last day is still invoiced, also when the client has left: **To send** keeps it in the list until it is sent. **Brands**, **Cross-sell matrix** shows what each brand buys and pays a month, and what is under the minimum.

## When it comes

**5. A mistake.** Payment: **Correct the payment**, or **Cancel payment** with a reason. Invoice: **Edit**, or **Void**; it stays in the list. A credit note is an invoice of its own kind.

**6. A contract from before the panel** has a wrong GST rate or payment terms: on the brand's **Billing** tab, **Contracts without a deal**, you correct number, GST and days to pay.

**7. Many invoices at once.** **Imports**, `invoices.csv`: the contract is named by its number. **Check file** first; nothing is written until every row is right. **In a file amounts have no commas:** 125000, not 1,25,000. **Give each invoice the day it was issued:** then it counts as sent on that day and is followed up when it is overdue. Leave the day empty only for one the client does not have yet. Then `payments.csv`: the client and the invoice's number, the UTR as text. A payment that is there already is refused. When the check asks something, such as "more than is due", look before **Apply**. Also `people_costs.csv`. You have 12 checks in 10 minutes. How to save a sheet, and what the check says: [docs/12](../12-production-setup.md), part 10.

**Never enter** card numbers, bank account numbers or PAN. A UTR is fine.

## What you cannot do, and who can

|                                                      | Ask                                |
| ---------------------------------------------------- | ---------------------------------- |
| Change fees or dates of a contract; end or pause one | Head of Sales or the Business Head |
| Delete an invoice or a payment                       | nobody: void or cancel it          |
| See tasks, content, ads                              | nobody needs to                    |

## Alerts

Only the ones everyone gets. "Invoice not sent" and "Invoice unpaid" go to the Account Manager. If a day or an amount is wrong, correct it: the alert then goes by itself.
