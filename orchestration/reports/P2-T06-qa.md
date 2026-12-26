# P2-T06 Billing: QA report (first review)

Reviewed `git diff e33f5a5...HEAD` at e4f4a54. Database results are from a private stand-in database (kdb), now removed. The e2e spec and the 375 px layout were read, not run. The full database suite is in the security review.

**Result: FAIL.** One High and three Medium defects.

## Defects

**D1, High. After a refused save, the dropdowns silently go back to their first values, so an invoice can go to the wrong client.**
`_components/InvoiceForms.tsx`: "Bill to", "Kind" and payment "Method" are plain selects with `defaultValue`. React resets the form after the action. I rendered the real forms with a stub action that refuses and returns the typed values, as the real action does:

| Chosen | Shown after the refusal |
|---|---|
| Bill to C2, kind pro forma or credit note, number N1 | Bill to **C1** (the contract in the link), kind **tax invoice**, number N1 |
| Method UPI, amount 77 | Method **Not recorded**, amount 77 |

For example, Finance opens "Add the invoice" for client 1, changes it to client 2 and types a number already in use. The save is refused. They correct the number and save again, and client 1 gets the invoice. Text inputs keep their values.
Fix: `key={defaultValue}` on each select, as `Select` in P2-T01's `BrandForms.tsx` does. Add a test that submits, is refused, and checks all three selects.

**D2, Medium. A part paid invoice can have no due date, and then `invoice_unpaid` never fires.**
`guard_invoices` fills `due_on` only when the status is `sent`. Two ways, both shown on kdb as Finance:
- a payment recorded on an invoice not yet marked sent: `partially_paid due=NULL sent=NULL`;
- clearing "Due date" in the edit form of a part paid invoice: `partially_paid due=NULL`.

Neither raised an alert in a run far past the date, while an ordinary overdue invoice did. The first also stops counting as "to send". Fix: fill `due_on` for `partially_paid` too, including when `settle_invoice` sets it (the guard returns early there), and add both cases to `triggers/billing`.

**D3, Medium. A wrong payment cannot be corrected in the panel.**
The database lets Finance correct a payment, but no page offers it. If 1,80,000 is typed for 18,000, the invoice becomes paid, the payment form disappears and Void is not offered. Fix: an edit form for a payment (amount, date, method, reference), for Finance.

**D4, Medium. The `invoice_not_sent` alert can lead to a page that says nothing is waiting.**
The alert for an earlier month stays when the contract has since ended (intended and tested). Its link opens `/billing?month=…`, which uses `invoices_to_send`, and that lists only contracts active now. On kdb: June's alert still open, June's page 0 rows, so it shows "No monthly invoice is waiting". From reading the code, a brand that was paused or left gives the same result. Fix: for a past month, the page must list what the alert still holds.

## Low

- **L1.** An invoice marked paid with no payment rows (possible by CSV import) shows its full total as the balance.
- **L2.** The database accepts a payment dated in the future (`paid_on=2030-01-01` on kdb). The form refuses it; a CSV import relies on the database.
- **L3.** Go to from the Inbox for an invoice remark opens `/billing`, not `/billing/[id]` (`components/threads/model.ts`, older code outside this task's paths). G-15 wants the exact page.
- **L4.** A contract that starts after the 5th is never listed or alerted for its first month. This fits "sent by the 5th", but Finance gets no prompt.

## Decision needed: TDS

The spec has no TDS field. A client who deducts TDS pays less than the total, so the invoice stays part paid and escalates to the Business Head and then the Founder. The migration comment says Finance can "mark it paid", but no page offers that. Someone must decide how TDS is recorded.

## Acceptance criteria

| Criterion | Result |
|---|---|
| F20 e2e with fixtures | Written; not run (CI). By reading: selectors are scoped, the people, brands and contracts are its own, `e2e20` is used by no other spec, and cleanup covers only its own ids |
| Internal brands excluded | Met: refused on insert and move, and absent from lists, totals and alerts (`triggers/billing`, `alerts/09`) |
| Paid needs `paid_on` | Met: guard and check constraint |
| `sent_by` and `source` system-set, Finance included | Met |
| Three alert rules | Met on their dates; D2 and D4 are the gaps |
| `sync-finance` or manual entry | Manual entry, Q-08 default B, marked `TODO(Q-08)` |

## Checks

**Money.** Rupee entry becomes whole paise, with Indian grouping. GST rounds half up on integers. Totals are sums, and a missing total is counted as missing. One paisa short stays part paid. Overpayment becomes paid and shows "overpaid".

**Alert dates (kdb probes and `alerts/09`)**

| Case | Result |
|---|---|
| Not sent, 5th is a Saturday | Raised Saturday 10:00, Head of Sales Monday, Business Head Tuesday; one row after repeated runs |
| "Day" set to 31, February 2027 | Due 28 February |
| Unpaid, due 29 Feb 2028 | Nothing at 09:59 on 1 March, raised at 10:00; Business Head after 7 days, Founder after 30 |
| Renewal 30 Mar 2028 | Nothing at 08:59 on 29 February, raised at 09:00; Head of Sales later; a review clears it |
| `renewal_on` | 29 Feb 2028 + 12 months = 28 Feb 2029; 31 Jan 2027 + 1 = 28 Feb 2027; 31 Aug 2027 + 6 = 29 Feb 2028 |
| Renewal already handled | A review or a new end date clears it |

The spec does not move the alert days for weekends or holidays, so raising on a Saturday is right. I did not probe a seeded holiday.

**Skipping one-off, onboarding and paused: supported.** The spec rule says "for an active client", and docs/02 F20 says "Monthly" and "active client contract". Brands on notice are still counted, which fits the active contract wording.

**UI, by reading and the unit tests.** Empty, error and no-access states are present. Controls are labelled and errors are linked to their fields. Text is sentence case, dates are IST, and invoice rows and the invoice page have a ThreadBadge. Wide tables scroll inside their own box.

**The 16 changed test files: justified, nothing weakened.** Counts go from 15 to 18 rules, two guards are added to the pins, and two fixtures are adjusted because a payment now settles the invoice. W13 is still refused in seven role files and is now also refused for the Account Manager and Finance.

## Gates

| Gate | Result |
|---|---|
| kdb, 12 files: `triggers/billing`, `alerts/01`, `07`, `09`, `qa_p1t13_probes`, `rls/02`, `14`, `27`, `29`, `30`, `37`, `42` | 1495 tests, 0 failed files |
| `pnpm typecheck`, `lint`, `format:check`, `test`, `build` | exit 0 each; 93 files, 1307 tests passed |
| `python spec/spec.py` | ok, no generated file changed |

The other changed role files (`rls/31`, `32`, `34`, `36`, `38`, `39`) were read, not run here.

Mutants, 4 of 4 caught. The first three were made only in the private database; the fourth was restored in the worktree.
1. Unpaid fires on the due date: `alerts/09` 21.
2. One-off contracts counted: `alerts/09`, 8 tests.
3. A review 61 days old counts: `alerts/09`, 4 tests.
4. GST rounds down: 1 unit test.

FAIL
