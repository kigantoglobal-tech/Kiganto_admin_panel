# P2-T06 Billing: security review (first review)

Head reviewed: `e4f4a54`, `git diff e33f5a5...HEAD`. Date: 2026-12-25. Everything below ran on a private stand-in database (kdb), now removed. No shared stack, no remote, no `.env*`, no commit.

**Result: no High. 4 Medium, 7 Low.** No role gained read or write access outside its docs/04 row, and no amount leaked. I recommend fixing M-1 to M-4 before merge.

## Decision: may the Account Manager void an own-brand invoice, and insert one with amounts?

Text relied on:

- docs/04 §3, "Invoices and payments": AM is `S W`; the legend reads "W = write ... S = scoped (own brands, own department, granted units)".
- docs/04 §6 (columns) says nothing about who writes invoice columns.
- docs/02, flow list: F20 is for "Account Manager, Finance".
- `spec/spec.py`, invoices: `status`, `sent_on`, `kind`, `period_month`, `brand_id`, `contract_id` name the AM. `number`, `issued_on`, `due_on`, `amount`, `gst`, `total`, `paid_on`, `pdf_url` name Finance and the CRM sync only.
- The existing column rule (P1-T04b D-4): "the amounts are Finance's".

| Action | Answer |
|---|---|
| Void an own-brand invoice | **Allowed** by docs/04 (S W) and by the spec (`status` is the AM's). Nothing singles out void. |
| Insert one with amounts | The **row** is allowed by docs/04. The **amounts** are not the AM's by the spec, and `amount` is required, so every AM insert writes a Finance column. The column rule checks updates only, so inserts pass. |

**Recommendation:** refuse both in the database, matching the page. Together they undo the amounts rule (M-1). This narrows a docs/04 right, so the coordinator should record the decision and add a note to the docs/04 row. Two `rls/14_billing` cases that expect `am 1` on insert then change.

## Findings

### M-1 (Medium) The Account Manager can replace Finance's amounts, and silence their own alerts

Direct API writes as the brand's AM, all accepted:

| Write | Result |
|---|---|
| Insert a tax invoice with `amount` 1, `total` 1, `number`, `due_on` 2099, `paid_on`, `pdf_url`, `status` sent | 1 row, all values stored |
| Void a sent, unpaid invoice | 1 row; `invoice_unpaid` goes from 1 hit to 0 |
| Change `kind` to `credit_note` on a sent or **part paid** invoice | 1 row; `invoice_unpaid` 0 hits |
| Change `kind` or `period_month` on a **paid** invoice | 1 row |
| Insert a zero-amount tax invoice marked sent | 1 row; `invoice_not_sent` goes from 1 hit to 0 |
| Set a voided invoice back to sent, even one with payments | 1 row (`sent`, with the old `paid_on` left on it) |

So the AM can void Finance's invoice and file another with a different amount. The unpaid alert that would reach the Business Head at 7 days and the Founder at 30 never escalates. The `kind` change also gets round the new rule that the AM does not undo a payment status. The insert and column rights are older than this task; the alerts they defeat are new here. It stays Medium because it is limited to own brands, is in the audit log, and cannot record money received.

**Fix:** in `guard_invoices`, for `account_manager`: refuse insert; refuse setting or leaving `void`; allow `kind`, `period_month`, `brand_id` and `contract_id` only while the invoice is `draft` or `not_sent`. Mark sent and mark not sent stay.

### M-2 (Medium) Payments recorded at the same moment on one invoice deadlock

`private.settle_invoice` locks the invoice `for update`. Each payment insert already holds the foreign key's share lock on that row, so two at once wait for each other.

| Run (pgbench, as Finance, one invoice) | Saved | Deadlocked |
|---|---|---|
| 8 clients x 25, as built | 2 | 198 |
| 2 clients x 10, as built | 19 | 1 |
| Control: `for no key update`, 8 x 25 | 200 | 0 |

No wrong status was stored: the refused payment is rolled back and the person sees "could not be saved". **Fix:** `for no key update` in that one line.

### M-3 (Medium) A repeated or wrong payment cannot be reversed

- The same payment twice (same invoice, amount, date, method and reference) is accepted, and two halves mark the invoice paid. There is no unique rule and no warning.
- A payment cannot then be cancelled: delete is refused (G-02, correct), 0 is refused, and `payments` has no void state. The page has no way to edit a payment.
- The only way out is a direct write that changes the amount to a false figure or moves the payment to another invoice.

**Fix:** refuse a repeated non-empty reference on the same invoice. Add a cancelled state for payments through the spec, left out of the sum in `settle_invoice` and in the page totals.

### M-4 (Medium) A payment dated in the future marks the invoice paid

Finance, direct write, `received_on` 2099-01-01 for the full amount: the invoice becomes `paid` with `paid_on` 2099-01-01. The same date typed on the invoice is refused. The web form checks it; the database, which is also what the CSV import relies on, does not. **Fix:** refuse a future `received_on` in `guard_payments`.

### Low

- **L-1** `invoices.total` need not equal `amount + gst`, and negative or zero amounts are accepted (Finance: total 1 on amount 10,000; amount -100). A total of 1 paisa is "paid" by any payment. Add a check for the sign and for the sum when all three are present, after deciding how credit notes are signed.
- **L-2** Finance can set a fully paid invoice back to `sent` while its payments stay, or put `paid_on` on an invoice that is only sent. The status then disagrees with the payments.
- **L-3** The reference check stops only a bare 13 to 19 digit number. `4111.1111.1111.1111`, `card 4111111111111111`, an 11-digit account number and a PAN-shaped value are stored (G-07). Strip all punctuation, look for the run inside the text, and refuse the PAN shape. A 12-digit number cannot be told from a UPI or IMPS reference.
- **L-4** An AM who inserts a number already used by a brand they cannot see gets the unique error (23505), which shows that the number exists. Fixed by M-1.
- **L-5** Payments and edits are still accepted on an invoice already filed for an internal brand (possible only through a service write, or if a brand turns internal later). New ones and moves are refused.
- **L-6** An AM who is only a member of another AM's brand would see "No invoices yet" on its billing tab, although RLS is hiding them (G-10). Pass whether the person manages the brand when the tab is mounted.
- **L-7** The refusal for a non-Finance payment says "never by the Account Manager" to every role. Wording only; older than this task.

## Who can write what (all 14 roles, direct API)

| Action | Accepted for | docs/04 |
|---|---|---|
| Insert, own client brand | Finance, the brand's AM | matches the row; see the decision |
| Insert, another AM's brand | Finance | matches |
| Void, sent and unpaid | Finance, the brand's AM | matches; see the decision |
| Void, paid | Finance | matches |
| Set paid or part paid | Finance; paid needs `paid_on` | matches |
| Change the amount | Finance | matches |
| Insert or change a payment | Finance | narrower than the row, by the spec |
| Delete an invoice or payment | nobody | G-02 |
| Move `renewal_on` | nobody directly: a typed value is replaced or refused. Business Head and Head of Sales move it through the end date or term | matches Contracts and fees |
| Read invoices and payments | Founder, Business Head, Head of Sales, Finance, the brand's AM | matches |

## Other focus points

- **Forged values.** `sent_by` and `source` are refused for the AM and Finance on insert and update; a null source too. `created_by` is stamped whatever is sent. Paid without a date, or with a future date, is refused.
- **Amounts.** Zero and negative payments are refused. An overpayment is accepted, shows as "overpaid" and marks the invoice paid. One paisa short stays part paid. Forms convert rupees with integers and at most 2 decimals; a fraction of a paisa through the API is refused (22P02). GST is rounded half up in whole paise. G-08 holds.
- **Functions.** `invoices_to_send` is security **invoker**, not definer: five roles get rows, the other nine none, an AM only own brands, and anon has no execute. The definer functions (`settle_invoice`, `payments_settle`, `invoices_resettle`, `billing_owner` and the three rules) set `search_path` and cannot be executed by signed-in people.
- **Leaks.** Alert and notification text has dates only: no amount, client or invoice number. The nine roles that do not read billing saw none of the alerts. Of the 14 roles only the Founder read billing audit rows. The search function does not touch billing tables. Pages stop before loading for those nine roles, and no service key or `user_metadata` is used (G-04, G-05). The PDF link renders only for `https://`.
- **Internal brands.** Refused on insert and on move for the AM and Finance; left out of the pages, `invoices_to_send` and the alerts. See L-5 for rows already there.
- **Guards before RLS.** No oracle. The guards run as the caller, so a brand the person cannot see gives the same RLS message as one that does not exist (Operations Head, Sales exec, HR, Talent, Portal Admin). Only people who already see the internal brand get the specific message. Payment refusals are the same for a hidden and a missing invoice.
- **G-07.** No field or import column for card, bank, PAN or GST login; the payment reference is the only free text (L-3).

## Changed tests

None weakens what was proven.

- **W13** (9 role files): AM and Finance go from 1 to refused, a tightening. In the other 7 the row is still refused, but the guard answers first, so W13 no longer proves the RLS refusal there. `rls/14_billing` still proves it for all 14 roles on two client brands, where the new guard does not fire.
- `rls/14_billing`: only the date changed; the expected matrix is identical.
- `rls/29`: the payment fixture moved after the case; the expected result is identical.
- `rls/02`, `rls/27`: two triggers added to exact lists. The three alert files: counts 15 to 18, lists still exact.

## Runs

`kdb.sh all`, once, on this head:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=108 tests=11637 failed_files=1
```

That one is the known stand-in gap.

Mutants, 4 of 4 caught by `triggers/billing`:

| Mutant | Failing tests |
|---|---|
| Internal brand check removed | 5, 6, 7 |
| `sent_by` may be changed on update | 10, 12, 14, 17 |
| Card number check disabled | 30, 34, 35, 37 |
| `invoices_to_send` as security definer | 42, 44 |

Not run: web checks, e2e, and the CSV import end to end (read only).

PASS
