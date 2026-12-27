# P5 loose ends A: second review, security and QA

Independent review, 2026-12-27, of p5-loose-a at b50fb2e8: 1324be16 (round 2), 50c9781d (round 3) and `20261226237000_33b_home_contracts.sql`. Nothing was fixed. Private database `loosear` (144 migrations), fictional data, removed. Not run: `kdb.sh all`, browser tests, Deno, `pnpm build`.

**Result: FAIL.** Access is right everywhere it was tried, and all findings of the first check are closed except the line in LOG.md. Five Mediums remain. All five give wrong data, and four of them decide whether a client is asked for money.

| # | Severity | What | Where |
|---|---|---|---|
| M-1 | Medium | A client who leaves and is marked churned is never asked for the last invoice; its open alert closes | `20261226236000_38_contract_life.sql:247`, `BrandEditForms.tsx:222` |
| M-2 | Medium | Finance cannot add the last invoice for an ended contract; with a second contract it stays "to send" for good | `billing/new/page.tsx:40,43`, `billing/_lib/data.ts:175`, `ToSend.tsx:155` |
| M-3 | Medium | A contract loaded as paused, then ended, is asked for this month's invoice | `38_contract_life.sql`, step `end` (117) and line 247 |
| M-4 | Medium | A client whose planned end is the last day of the period drops out of DMH-01 and DMH-07 for that period | `38_contract_life.sql:227` (00:05 job), `20261226011000_10_kpi_management.sql:163,505` |
| M-5 | Medium | A new end date typed on a form keeps the old plan: a renewed contract ends by itself, with no renewal alert | `38_contract_life.sql:77`, `check_contract_move` |
| L-1 | Low | Paused, cancelled, active by direct call resumes without a reason and keeps the old pause | same trigger |
| L-2 | Low | A paused contract ended with a last day before the pause owes no invoice, though it ran that month | same as M-3 |
| L-3 | Low | The history can give the reason of a pause or resume as the reason of the end | `move_contract`, `end_due_contracts` |
| L-4 | Low | The last day of an ended contract can be moved without a reason, which can bring this month's invoice back | `check_contract_move`, `LooseContracts.tsx` |
| L-5 | Low | Billing shows "Renews on" for a contract that is to end | `RenewalTable.tsx` |
| L-6 | Low | Three of four mutants survive; `33b` has no test | `kpis/06_home`, `triggers/contract_life` |
| L-7 | Low, older | Billing tables cannot be scrolled by keyboard when they hold no link | four tables in `billing/_components` |
| L-8 | Low | The delete jobs are still not in LOG.md (G-17); the line is ready in the build report | `LOG.md` |

## The findings of the first check

| First check | Now |
|---|---|
| M-1 AM-09 in the month of a load | Closed. A load on the 2nd: not in the denominator |
| M-2 correcting a loaded contract; GST and terms | Closed. Form and load work, limits 0 to 40 percent and 0 to 180 days hold |
| M-3 money column without `_inr` | Closed. `monthly_fee`, `one_time_fee` and `amount` are refused with the right name; other spellings are unknown columns |
| L-1 retention, L-3 holidays, L-4 mutants | Closed, by the code and `delivery/06_retention`, `triggers/holidays`, `imports/contracts_holidays`; not repeated by hand |
| L-2 odd rows | Closed. Capitals, dashes, spaces around the number and invisible characters are found; end before start and the years 1024 and 2099 are refused |
| L-5 LOG.md | Open, see L-8 |

## Security

**Who.** `move_contract` as all 14 roles: only the Business Head and the Head of Sales (test file, all 14 for end, pause and reopen). Two stand-ins, one for each of them, and a Head of Sales after the last day are refused. By direct update, for all 14: eleven touch no row, the Founder included; the Business Head, the Head of Sales and Finance are refused for the status and for each of the filled-in columns. Delete is refused. `anon` cannot call the functions and nobody signed in can run the night job. `contract_history` answers the Founder, Business Head, Head of Sales, the Account Manager and Finance, and nobody else. No amounts in it.

**Loose contracts.** The two sales roles change fees and dates, not GST or terms; Finance changes GST and terms, not fees; nobody changes `imported_on`. The audit log has the person and both values. Finance can still change a service's fee by a direct call (older policy); the form does not offer it.

**Brand status.** Founder, Business Head, Head of Sales and the brand's Account Manager, as before; now on a page. The Account Manager can therefore close their own `invoice_not_sent` alert by marking the brand paused or churned (see M-1).

**L-1.** Head of Sales, direct call: pause, then `status = 'cancelled'`, then `status = 'active'`. Each answers `ok 1`. The contract runs with `paused_on` still set and no resume in the history. Ended later, it is `not listed` for its last invoice. No page offers cancelling. Fix: leaving `cancelled` is refused, or clears the five columns.

## QA

### M-1. The last invoice is lost when the client is marked as churned

The normal order when a client leaves: end the contract, then follow the link on the same tab and set the brand to Churned. With the real alert engine, this month's invoice not sent:

```
alert                        open
contract ended today         open           listed in To send: 05
brand churned (Head of Sales) auto_resolved  "Cleared: the invoice was sent, or the contract is no longer billed."
listed in To send            not listed     next month: no alert
```

`invoices_to_send` asks for `b.status in ('active', 'notice')` for ended contracts too. The same happens with Paused. The Billing tab promises that the invoice "is still asked for", docs/02 F20 says so too, and the hint under Status speaks of deliverables only. AM-09 still counts it as owed.

Fix: for `c.status = 'ended'` in its last month, do not look at the brand's status. Say in the hint what the status does to invoices. Test: end, churn, run the alerts.

### M-2. The last invoice cannot be added for its contract

"To send" shows "Add the invoice of ..." for the ended contract. The link opens `/billing/new?contract=<id>`, which finds the contract in `loadContracts()`, and that reads `status = 'active'` only. So nothing is chosen, fee and GST are empty, and the contract is not in the list. Finance can only choose the brand.

An invoice without a contract counts only when the brand has one contract billed that month. With a second one it counts for neither. Tried: two contracts, one ended today, a sent invoice on the brand: both still `05`. The alert then cannot be closed from the panel, except by importing a file with the contract's number. With one contract the invoice counts, but its due date uses 7 days in place of the contract's terms.

Found by reading the page and trying the database; not in a browser. Fix: load the contract named in the address as well, and offer the contracts of `invoices_to_send`. Test: the page with an ended contract.

### M-3. Loaded as paused, then ended: asked for money

`paused_on` decides whether a contract ended during a pause. A file cannot give it, and contracts paused before this migration have none either.

```
loaded as paused last month    not listed   no alert
ended today                    05           alert 2026-12
```

The page says "unless the contract was paused". Fix: the step `end` and the night job fill `paused_on` when the status is paused and it is empty; or keep "was paused when it ended" in a column of its own.

### M-4. The last day of the period is missing in two KPIs

The contract becomes `ended` at 00:05, the KPIs of the day before are worked out at 01:00, and `kpi.agency_brands(p_to, p_to, '{active}')` looks at today's status. Both KPIs are snapshots, so the period is not worked out again. One brand, green, report written, last day = last day of the month:

```
                       before (active, same end_on)   after the night job
DMH-01                 1/1                            0/0
DMH-07 (monthly)       1/1                            no value, data incomplete
```

Contracts mostly end on the last day of a month, so this will be the usual case. Fix: count `ended` as well where the dates say it ran on that day. Test: a planned end on the last day.

### M-5. A renewed contract ends by itself

Steps: plan an end in 3 days; then, because the client stays, change the end date to next year on the deal's page or in "Correct contract". The save works and `end_decided_at` stays. `renewal_due` in a year: 0. The night job in a year: ended, reason "The client left". Invoices stop then. The deal's page does not show that an end is planned; the Billing tab does ("Ends on ..."). Only an emptied date takes the plan back.

Fix: a changed end date takes the plan back too, or is refused with "Take back the end first".

### The low ones

- **L-2.** Paused from two days ago, then ended with a last day ten days ago: not asked, although it ran until then. Fix: compare `paused_on` with `end_on`.
- **L-3.** End planned "Client moves in-house", paused, resumed "Shop open again": the night job writes `ended / Shop open again`. The migration says it ends "for the reason it was planned with". The line of the plan itself is right.
- **L-4.** Ended 60 days ago; `end_on = today` is accepted and the invoice of this month is asked for. "Correct contract" offers this for loaded contracts, without a reason or a question; the history does not show it, the audit log does.
- **L-5.** The home and the alert leave out planned ends; the Renewals tab and the brand's table show their last day as "Renews on".
- **L-6.** See below.
- **L-7.** `RenewalTable` on the brand tab has no link inside, so its frame needs `role="region"`, a name, `tabIndex={0}` and `relative` (it holds `sr-only` text). The other three frames are built the same.

### What is right

- **Steps:** 7 states by 6 steps (one of them not a step): only the allowed ones pass, everything else is refused in plain words. An unknown step, a missing version, a reason of 1 or 501 characters, only spaces, or a PAN number: refused.
- **Days:** a last day before the start, more than five years ahead, or a pause ahead: refused. The end planned for 31 December stays open at 18:29 UTC and ends at 18:35 UTC; December's invoice is asked for, January's is not.
- **Reopening:** at exactly 7 days yes, one second later no, twice no; ended again and reopened again yes; a contract loaded as ended no.
- **Job:** three days late it ends the contract with the right last day; a second run changes nothing; a contract somebody is saving is skipped and taken the next time.
- **Two people at once:** the second waits, then reads "Someone changed this contract after you opened it."
- **After it:** 9 fees on the home became 7 after one end and one pause; a planned end is no renewal; a contract loaded this month leaves "Invoices to send" on the home. Service lines keep their own dates. The signed SOW is untouched. A brand on notice expects 26.4 of 31 when its contract ends on the 27th and stops after it; an active or paused one goes on, as the page says. Client reports follow the brand's status.
- **Invoices for an ended contract:** by Finance's direct call and by file they are taken, and the contract leaves the list. Another client's contract is refused.
- **Amounts:** by reading, the form takes `1,25,000`, `125,000.5` and `₹ 500`, and refuses `45.000`, `12,50` and 0. The file refuses commas, spaces and signs.
- **Pages, by reading:** `requireMe()` first in both reads and all three actions; refused saves keep what was typed; buttons are off while saving; a passed last day needs the tick; labels contain the visible words; nothing in the new parts is wider than 375 px. One sentence is not exact: fees count "until the last day", but a contract ended today stops counting today.
- **e2e:** the added lines of `f20-billing.spec.ts` match the page and its own fixtures. `f21-holidays.spec.ts` (e2e72) was not changed by these rounds and was not read again.
- **The older test:** `rls/qa_p1t04b_r3_probes` pauses through `move_contract` now. Intended; it still checks the price flag and going active without an approval. `contracts_holidays` tries `cancelled` in place of `paused` for the same reason.

### Commands and output

```
kdb test, 35 files, fresh database
kdb summary: files=35 tests=5225 failed_files=0

vitest: billing, brands, people/holidays, admin/imports, sales, client-values, client-server
 Test Files  53 passed (53)
      Tests  855 passed (855)

tsc: no errors    clientserver.py: found 0    linkscan.py: nothing in billing or the brand forms
```

An earlier run of the same 35 files showed 14 failed files. That was my mistake: my cleanup had switched off the triggers of two tables in the private database and stopped before switching them on. I rebuilt the database and ran all files again; the result above is that run. The probes were made before it, with the triggers on.

Mutants, private database, against `contract_life`, `contracts_holidays`, `06_home` and `09_billing_rules`:

| Mutant | Result |
|---|---|
| home: loaded contracts count under "Invoices to send" | **survives** |
| home: a planned end counts as a renewal | **survives** |
| `contract_history` without the check who reads fees | caught |
| the night job ends active contracts only, not paused ones | **survives** |

## Not checked

- Any page in a real browser, the browser tests, the `import` function in Deno, the full pgTAP suite, pg_cron itself.
- Other dates than today were tried by passing the time to a function or by moving the rows; the clock of the database cannot be set.
- The unsent alert carried into the next month for an ended contract was read, not run.
- Ending the contract of a deal that is not active yet, with an unsigned SOW: read only.
- `budget_plans` after an end: no code that reads contracts was found there; not tried.
- SAL-06 after an early end: read only. It takes the length from `end_on` when no months are set, so an early end within the following month lowers it.

FAIL
