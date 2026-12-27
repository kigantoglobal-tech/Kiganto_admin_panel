# P5 loose ends C: combined security and QA review

Reviewed: 4e57c60d ("Loose ends C: ..."), in worktree `wt/p5-loose-c`. The branch moved on to 35be8ac8 while I worked (the shared scroll frame in `Leads.tsx`, one line in `web/e2e/helpers/routes.ts`); no migration and not the e2e spec changed. I fixed nothing. Probes ran in transactions that were undone, on a private database (kdb `loosecr`, removed).

## Findings

| # | Severity | What |
|---|---|---|
| S-1 | Medium, wrong access | The Head of Sales alone can put any scope in force without the approval of the Business Head or the Founder |
| S-2 | Medium, wrong data | With two scopes of one contract that are not over, the lines go to one of them without a word |
| Q-1 | Medium, CI fails | `f29-first-week.spec.ts` cannot pass: its setup is refused by the database, and its payment method does not exist |
| Q-2 | Medium, noise | A load after the 15th raises "deliverables behind" for every line from the next working day |
| L-1 to L-8 | Low | Below |

### S-1. A file is a way past the approval of a SOW (Medium)

`supabase/migrations/20261226244000_39_loaded_sows.sql:88` compares only the signing date that the file itself claims with the day the contract was loaded; line 95 only asks that no other scope overlaps. docs/02 F6 and the build report say this cannot be a way past the approval (Q-15). It is, in three ways, all as the Head of Sales, with nobody told:

1. Contract and scope loaded 200 days ago, 12 creatives a month. `end_loaded_sow` with today as last day; the next day `sows.csv` with a new start and the old signing date 2024-03-20, `sow_items.csv` with 500 a month: `applied 1`, `applied 1`, in force at once.
2. Within 30 days: take it back and load it with other lines. The 30 days start again with each load, so this can go on for ever.
3. A client in the middle of a deal (stage `sow`, waiting for approval): `contracts.csv` with today's start, then a scope signed today with 99 a month: `applied`, in force at once.

`created_by` and `imported_on` record it, but no approver learns of it.

Fix: take a scope only within a fixed time after the contract's own `imported_on`, and none for a contract whose loaded scope was ended (one that was taken back may be loaded again within the same time); refuse a client with an open deal; tell the Business Head and the Founder when somebody else loads, takes back or replaces a scope. If the user wants the Head of Sales to have this right, the sentence in docs/02 and docs/04 must say so.

### S-2. Lines land on the wrong scope (Medium)

`20261226244000_39_loaded_sows.sql:187-193`, the block for `private.import_ref`: it reads up to two scopes and returns the first, without an order and without refusing two.

Steps: one `sows.csv` with two rows for LC-C1, 2024-04-01 to 2027-01-06 and from 2027-01-07 (a renewal that was signed before the panel; likely around the new year). Both are `applied`. Then `sow_items.csv` with one line: `applied 1`, on the running scope. The same service and deliverable for the new scope: `failed: this contract has this line already`; a line with another name would go to the old scope. The new scope has no lines and plans nothing from 7 January.

Fix: refuse a line when two scopes match and let the sheet say which (for example `sow_start_on`), or refuse a second scope until the first is over and say so.

### Q-1. The browser test cannot pass (Medium)

- `web/e2e/f29-first-week.spec.ts:110`: the brand is added without `account_manager_id`, which is `not null`. I ran the spec's own SQL: `null value in column "account_manager_id" of relation "brands" violates not-null constraint`. That is in `beforeAll`, so all 4 tests fail.
- `web/e2e/f29-first-week.spec.ts:314`: method `neft`. The database answers `method must be one of: bank_transfer, upi, card, cheque, cash, other`, so the payment test fails after the first is fixed.

Fix: name an Account Manager of the seed or of the spec; use `bank_transfer`. With the brand corrected, the rest of the setup and the cleaning up ran without an error. The other steps agree with the pages by reading (labels, headings, form names, options of the Portal Admin).

### Q-2. Alerts after a load in the second half of a month (Medium, right by the rule, but a flood)

20 clients with 3 lines of 4 a month, day of the load set to the 16th: 0 alerts that evening, 60 of 60 lines on the 17th. What is due after one day is a fraction of one piece, so nothing delivered counts as more than 20% behind. They then escalate. The build report says nobody is behind on the first day; that holds for that day only. Loose ends A left out the month of the load for invoices for the same reason.

Fix: no `deliverables_behind` in the month of the load for a scope from a file, or only once at least 1 whole piece is due.

### Low

- **L-1** `20261226243000_18c_import_payments.sql`, `import_row_problems`: a second load is refused only when the reference is written exactly the same. `BOTH` then `both`, or the reference left out, books the money twice. The form compares in the same way, but a file is loaded again more easily. Compare without capitals and spaces, and name a payment with the same invoice, amount and date as a note.
- **L-2** Same file: far more than is due (118 times the invoice), a TDS larger than the invoice, and a date in the year 0202 are taken without a note, as in the form. The check could name them (`private.sheet_notes`).
- **L-3** Taking a scope back after work was delivered: the finished task stays on the old line (1 delivered, 0 planned) and the line that is loaded again shows 0 of 12. The form (`ScopeForms.tsx`) says only that the plan goes. Say it, or move the links.
- **L-4** A contract that is ended on the Billing tab keeps its loaded scope: January was opened with 12 planned. SOWs of a deal behave the same way, by an earlier decision, but `sows.csv` itself says that nothing is planned for a contract that does not run. Point to it when the contract is ended.
- **L-5** `scripts/scheduled-jobs.test.mjs`: a job scheduled directly in a migration (`select cron.schedule(...)`, not inside a `private.schedule_...` function) and a later `cron.unschedule` are not noticed, though docs/02 says every schedule without a line fails. Times are compared for jobs that run once a day only.
- **L-6** Who leads what: somebody who joins in 40 days, or has never signed in, is offered and set without a word, and the list then shows no problem.
- **L-7** A last day that was given by mistake cannot be removed again: empty is refused, or takes the scope back. Only another day can be given.
- **L-8** When a deal's SOW is signed for a client with a loaded scope, both are planned until somebody ends the old one, and nothing reminds them (the builder's open question 2).

## Security

**1. Who leads what: no finding above Low.**
- `set_lead`: Founder and Business Head, the other 12 roles 42501. `lead_posts`: those two, HR and the Portal Admin (19 rows), the others 0. The last working day is not shown to the Portal Admin. `lead_choices`: the two who choose.
- `lead_misfit` asked for all 14 roles, for their own department and unit: as docs/04 has it. Oneself is allowed.
- Two at once, in two sessions: the first is saved, the second gets "Someone changed this".
- Null scope refused. A department that is not in use can still be set by a direct call; harmless.
- Handover, old rule against new, every kind, every record of the seed, 14 people: no difference for any kind but two. Department: 15 of 210, the Portal Admin, who was refused already with other words or is refused now. Unit: 83 of 98; all but the 6 of the Digital Marketing Head of another unit were refused before by the list of roles in `handover_kinds`.
- What follows (handoff alert, recurring work, reach of the department) and what stays (open tasks): the builder's tests cover it and pass. The rest is by reading.

**2. Scope of existing clients: S-1, S-2, Q-2, L-3, L-4, L-7, L-8.** Right: only the Business Head and the Head of Sales; Founder, Account Manager and Portal Admin refused by `end_loaded_sow`; a direct insert of a line refused; a contract of a deal, not running or not loaded refused; quantities NaN, 10,001 and 1e3 refused (0.0001 a month is taken); two people loading the same scope at the same time give one scope; no month before the load; a scope taken back never counts. The monthly client report takes the goals of the scope in force (by reading).

**3. Payments: L-1, L-2.** Finance only; the Portal Admin learns nothing. Another client's invoice is refused, also through an `invoice_id` header. Invoice numbers are unique over all clients. `lc/inv/1` for `LC/INV/1` is refused as unknown, which is safe. One transfer for two invoices with the same reference is taken. Draft and pro forma invoices become paid, as before; void ones are refused.

**4. Jobs: L-5.** The seed has no recurring template, so the first night makes 0 tasks. With 10 old daily templates of 2 items: 120 tasks, none due in the past, no notification; again: 0; four days later: 80; no doubles.

**5. Portal Admin's daily update: no finding.** The builder's test for 14 roles passes. A person who wrote today and becomes Portal Admin owes none from then on, and the open step becomes "Not part of your new role".

**6. Imports page: no finding.** `import_may_load` for 13 roles compared with `offers`: the page offers the same, less the sheets whose rows are always refused.

## QA

- Pages by reading and web tests: refused saves keep their values, "This was changed" is there with "Load the new values", buttons are off while saving, empty, error and no-access states exist, `requireMe()` in every new action and read, sentence case, accessible names contain the visible text, tables in a named scroll frame.
- Changed pins (`brand_uploads`, `15_work`, `26_security_r3`, `28_column_guards`, `00_spec_columns`, `person_setup`): each follows an intended rule; none is weakened.
- Templates: headers agree with the database and the README; the error words are plain.

```
pgTAP, kdb loosecr   kdb summary: files=30 tests=4141 failed_files=0
                     (handover, delivery, imports, schema; triggers daily_update_roles and person_setup;
                      rls 01, 02, 03, 15, 26, 28)
vitest               1106 passed (admin, brands, updates, people, client-server, client-values)
node --test scripts  47 tests, 47 pass
clientserver.py      found 0
clientconst.py       found 0
linkscan.py          17 lines, 3 in people-roles; all three underlined through a constant
```

Mutants (4, on a copy of `scheduled-jobs.test.mjs` and its inputs): the recurring job taken away, caught (2 tests); the time of `open_month` changed, caught; a new direct `cron.schedule` without a line, **not** caught; the job unscheduled later, **not** caught (L-5).

## Not checked

- Nothing in a browser: 375 px and axe are only in the e2e spec, which cannot run yet (Q-1).
- `kdb.sh all`, typecheck, lint, build, and the import function under Deno: CI does them.
- KPIs and the monthly client report for a loaded scope: read, not run. Renewal alerts for these clients: not looked at.
- The approvals that follow a new lead (access requests, leave), one by one; what a stand-in of a lead sees.
- `auth/session_check`: the known gap of the stand-in.

FAIL
