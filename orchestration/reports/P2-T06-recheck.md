# P2-T06 Billing: combined security and QA re-check, round 2

Reviewed `git diff dddcff5...HEAD` without what p1-foundation brought in. The full suite ran at `e751118`; the two later commits (`dc76879` types, `8b966bd` test and import list) were checked separately. Date: 2026-12-25. Database results are from a private kdb, now removed. No remote, no `.env*`, no e2e, no commit.

**Result: FAIL, for one small web fix (R-1).** No High. The money rules hold: no wrong status, total or access was found in the database. R-1 needs only a look at the diff and green CI, not another full re-check. Add the browser step below in the same change.

## Must fix before the merge

**R-1 (Medium; was L-6). A former Account Manager is told a client has no invoices.**
The Billing tab is shown by role only. An Account Manager who is a member of a brand they do not manage gets the tab, RLS returns nothing, and it says "No invoices yet" and "No contract recorded". That is false (G-10).
It was Low while the tab was not mounted; the merge mounted it. It also follows from an ordinary handover: on kdb I changed a brand's Account Manager, and the former one stayed a live member (brand 1, invoices 0, contracts 0, `can_see_brand_fees` false).
Fix, in `brands/[slug]/page.tsx`: also hide the tab when `header.contracts === "hidden"`. That value is already loaded from `can_see_brand_fees`, but it must be read before `pickTab`. Add a test.

**One browser step is needed.** Correcting, cancelling and TDS have unit tests with a mocked database and pgTAP without the web; nothing runs the two together. Extend the end of `f20-billing.spec.ts`, from the paid invoice:
1. Correct the 1,00,000 payment to 90,000 with TDS 10,000: still paid, Received 1,08,000, TDS withheld 10,000.
2. Cancel it with a reason: part paid, balance 1,00,000, the row says Cancelled with the reason.

## Should fix (does not block)

**R-2 (Medium). The Account Manager can still restart the unpaid alert.**
"It was not sent" and then "Mark sent" on an overdue invoice closes the alert and opens a new one with a new clock.

| Invoice, same dates | Alert after 8 days |
|---|---|
| Untouched | open, level 2 (Business Head) |
| Set to not sent, then sent again | first one auto-resolved; new one open, level 0 |

Repeated weekly, it never reaches the Business Head or the Founder. The first review accepted this button, docs/04 note 6 allows it, and each change is in the audit log. Suggested: the Account Manager may undo "sent" only until the due date has passed; after that Finance does. This changes a stated right, so it is the coordinator's decision.

**Low**
- **R-3** Two sessions that record the same payment at the same moment both pass the repeat check, and both rows are saved. The confirmation is in the web only. Finance can cancel one.
- **R-4** A payment saved while another session is voiding the invoice is accepted, and stays live on a void invoice. It is visible there and can be cancelled.
- **R-5** No test covers R-2 to R-4.

## First-round findings

| Finding | State |
|---|---|
| Sec M-1 | Closed as written. The escalation part can still be reached: R-2 |
| Sec M-2 | Closed: two payments at once are both saved, status paid. The builder's 200 of 200 pgbench run was not repeated |
| Sec M-3, QA D3 | Closed (R-3 is what is left) |
| Sec M-4, QA L2 | Closed, for the CSV import too |
| Sec L-1, L-2, L-3 | Closed |
| Sec L-4 | Closed by M-1: the Account Manager can no longer add an invoice or change a number |
| QA D1, D2, D4 | Closed |
| QA L1, L3, L4 | Closed |

**Still open from round 1:**
- L-5 (an invoice already filed for an internal brand): can wait. It needs a service write or a brand that changes kind, and the pages and alerts leave it out.
- L-6: **must be fixed**, it is R-1.
- L-7 (wording): can wait.

## What the Account Manager can do by direct write

`private.writes_billing()` is true for Finance only, of the 14 roles. Inserting an invoice is refused for the other 13.

| Write on an own-brand invoice | Result |
|---|---|
| Never sent: change the month, kind (not credit note), contract or brand | Accepted. Another brand's contract, or an internal brand, is refused |
| Sent: the same changes, also together with "not sent" in one write | Refused |
| Sent: first "not sent", then change it, then "sent" | Accepted in steps |
| Amount, due date, paid, void, credit note, any payment | Refused |

**Harmless for an invoice that was never sent:** the amounts and due date stay Finance's, only own client brands are possible, and a contract left without its invoice is listed and alerted again. The stepwise route on a sent invoice is not quite harmless because of R-2; the same fix closes it once the invoice is overdue.

## Payments

| Case | Result |
|---|---|
| Two part payments, TDS one paisa short, then exact | part paid, then paid with the last payment's date |
| Cancel one of two, then the other | part paid, then sent; paid date cleared |
| Change the amount, TDS, invoice or reason of a cancelled payment, or bring it back | Refused |
| New payment after a cancellation | paid |
| Move a payment to another invoice | both invoices settle again; to a void one is refused |
| Void a paid invoice, cancel its payment, bring it back | void, void, sent |

Two sessions at once:

| Case | Result |
|---|---|
| Cancel and correct the same payment | The correction matches no row; a later direct write is refused |
| Two halves of one invoice | Both saved, paid |
| Cancel the only payment while the total is raised | sent, correct |
| Same payment twice | R-3 |
| Void against a new payment | R-4 |

## TDS

- Settles correctly with part payments. More TDS than is due is accepted, marks the invoice paid and shows as overpaid. Zero counts as none; negative is refused.
- An amount received of 0 with TDS only is refused, so tax recorded on its own cannot be entered (part of Q-08).
- It is on its own line in Billing, and in no received total. A search found it in no home, alert, search or export code, and alert text holds dates only.
- Nothing stores a rate, tax section, PAN or TAN.
- Read by the Founder, Business Head, Head of Sales, Finance and the brand's Account Manager; written by Finance only.

## Billing tab, all 14 roles

A temporary test (removed) opened the real brand page with `?tab=billing`. The Founder, Business Head, Head of Sales, Account Manager and Finance get the tab and the panel. The other nine get no tab, and the address opens Overview. For an internal brand all 14 get Overview.

## The merge

- **A check was lost in `alerts/01_engine_shape`:** the merge dropped the first lines of one test, so the file was a syntax error and 26 of its 27 checks did not run. CI would have failed. Fixed meanwhile in `8b966bd`; I ran that version: 27 of 27.
- 19 rules are registered, each has its function, and `alerts.run('all')` runs all 19.
- `python spec/spec.py` changes no file. The database types hold the new payment columns. `8b966bd` also adds `tds_inr` to the import function's column list; I read that change, and CI runs it.
- docs/02 still says the Account Manager can issue a pro forma (the builder noted this).

## Runs

Fresh `kdb.sh up`, then `all` once on the merged tree (`e751118`):

```
FAIL alerts/01_engine_shape.test.sql plan=27 ok=1 not_ok=0 errors=27
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
kdb summary: files=110 tests=11730 failed_files=2
```

The second is the known stand-in gap (#10). At `8b966bd`, on the same database: `alerts/01`, `alerts/07`, `qa_p1t13_probes`, `triggers/billing` and `schema/00`: 2853 tests, 0 failed files.

Web: typecheck exit 0; billing, brands, threads, forms and auth tests: 27 files, 314 passed. Lint, format, the other tests, the build and e2e were not run here (CI).

Mutants, 3 of 3 caught by `triggers/billing`:

| Mutant | Failing tests |
|---|---|
| A cancelled payment can be changed | 59 |
| The Account Manager may move a sent invoice | 51 |
| A changed invoice is not settled again | 40, 62 |

FAIL
