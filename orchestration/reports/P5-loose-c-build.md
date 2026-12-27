# P5 loose ends C build report

On 7559a2b7 (branch p5-loose-c, from p5-loose-a). Nothing committed, nothing remote, no local e2e, no `.env*`, the shared stack not started.

**Types must be regenerated:** one column (`sows.imported_on`) and four public functions (`set_lead`, `lead_posts`, `lead_choices`, `end_loaded_sow`). The web typechecks without it.

**Migrations:** `20261226240000_14l_recurring_cron`, `241000_32b_leads`, `242000_07f_daily_update_roles`, `243000_18c_import_payments`, `244000_39_loaded_sows`. Shared functions are changed where they stand, each line looked for and counted; `dupfn.py` names none of mine.

## Item by item

| # | Result |
|---|---|
| 1 Jobs | Done. `kiganto-tasks-recurring`, 00:15 India time, staging and production only. It was the only missing one |
| 2 Leads and heads | Done: Admin, People and roles, **Who leads what** |
| 3 SOW of existing clients | Done, no deal needed: `sows.csv`, then `sow_items.csv` |
| 4 Payments | Done: invoice number and client |
| 5 Portal Admin's daily update | Done: the page was right, the role profile was wrong |
| 6 Imports page and Portal Admin's home | Done |
| 7 Guide | Below |

### 1. Jobs

Compared: the table in docs/02, every `cron.schedule` in the migrations, and every function whose comment says nightly, hourly or cron.

| In docs/02 | Before | Now |
|---|---|---|
| `tasks.create_recurring()` | scheduled nowhere | scheduled |
| `housekeeping` | does not exist | taken out. Every function that reads `access_grants`, `delegations` or `push_subscriptions` reads the date that ends it (a test looks at all of them), and docs/03 says that push subscriptions are not deleted. Nothing stays behind |
| `sync-finance` | not built (Q-08) | said so |
| `sync-sheets` | parked | as before |
| all others | scheduled at the time given | unchanged |

Scheduled but not in the table, now added: `kpi.delivery_late_ads()`, `setup.send_due_welcomes()`, `public.revoke_exited_sessions()`.

`scripts/scheduled-jobs.test.mjs` (CI runs `scripts/` already) fails when a job of the table has no schedule, when a schedule is not in the table, and when a daily job runs at another time than the table says. It counts a schedule only in the last version of a function that a migration also calls. With my migration taken away, two of its tests fail and name `tasks.create_recurring()`.

### 2. Who leads what

- **Who:** the Founder and the Business Head, as the guards of both tables have it. HR and the Portal Admin read. No right is new. (spec/spec.py also names HR for the lead of a department; the guard has refused HR since P1-T03, and I left that.)
- **Who fits** is one question, `private.lead_misfit`, asked by the page, by the choices and by Handover: works here; a lead comes from the department and is no employee, sales executive or Portal Admin; a unit goes to the Business Head, an Operations Head or the Digital Marketing Head of that unit. **New for Handover:** it no longer gives a unit to a Digital Marketing Head of another unit, or a department to a Portal Admin.
- `set_lead` works over what the person saw ("This was changed" as in every other form), tells both people, ticks the joiner item that waited for it, and can set "Nobody".
- The page names what follows and what stays, with the link to Handover. The list says "Nobody leads it. Its handoffs, alerts, weekly summary and recurring work reach nobody who can answer." A lead who left or moved is a problem too. A unit without a head is not: the spec says "where one exists".
- **Business Head's home: nothing.** No number for this exists there (`private.home_tiles`).

### 3. What existing clients have signed

No key had to be loosened: `sows.opportunity_id` could be empty all along, and P2-T02 and P2-T04 had thought of a SOW without a deal.

- Only for contracts from a file that still run; from, until, the day it was signed; lines with service, what, how many a month. By whoever loads contracts.
- **It cannot be a way past the approval of a SOW:** a scope signed after its contract was loaded is refused and sent to a deal. The approval stays empty; `created_by` and `imported_on` say who and when.
- **No month before the load.** In the month of the load only the days from then on are due, by the rule that is there for a SOW that starts within a month. So nobody gets "behind" on the first day.
- Two loaded contracts of a client run side by side. Before, versions without a deal replaced each other by client; now by contract.
- **More than asked, because a wrong number would otherwise be frozen for ever:** lines can be added for 30 days, and on the client's page the same two roles give the scope a last day, or take it back within 30 days (`end_loaded_sow`).
- `sows.csv` lost the columns that only a deal's SOW has (deal, status, file for approval, sent on); `sow_items.csv` names the contract (`sow_contract_number`) instead of an internal id.

### 4. Payments

`brand_slug, invoice_number, amount_inr, received_on, method, reference, tds_inr`. A number that belongs to another client is refused. The same payment (invoice, amount, date, reference, not cancelled) is refused, in the file and against what is there; the form asks for a tick there, a file has nobody to ask. The other checks are the form's, and the reference has at most 60 characters.

### 5. Daily updates

docs/04 §3 gives the Portal Admin none, docs/02 F10 leaves the exempt roles to a setting. So the setting was wrong. `private.writes_daily_updates(role)` is asked by a trigger (the role never owes one, whoever ticks it, also after a change of role or by a file) and by the policies. The step "Write your first daily update" is gone for that role. One test asks all 14 roles for all four things and compares them; the page's rule is compared with the same list in the web tests.

### 6. Imports

The function offers each role the sheets whose rows it may write: the Portal Admin five basic lists, the Account Manager and the three heads and leads `brand_members`. A test compares that with "Loaded by" in `templates/import/README.md`. The rule of the database is unchanged. The help shows only what belongs to the sheets on offer.

## 7. Sentences of the guide that change (H/wt/p5-docs, 45b61743)

| File and line | What is right now |
|---|---|
| docs/12 line 76 | Remove. Load `sows.csv`, then `sow_items.csv`; it counts from the day of the load |
| docs/12 line 77 | Remove. `payments.csv` takes `brand_slug` and `invoice_number` |
| docs/12 line 353 (step 5) | Business Head or Founder: **Admin**, **People and roles**, **Who leads what**. No SQL |
| docs/12 after line 358 (step 10) | New step, Business Head only: `sows.csv`, `sow_items.csv` |
| docs/12 line 361 (step 13) | `invoices.csv`, then `payments.csv` |
| docs/12 lines 369 to 374 | The SQL for leads and heads is not needed |
| runbook line 251 on (table) | Add `tasks-recurring`, 0:15, "catches up; by hand `select tasks.create_recurring();`" |
| runbook lines 273 to 278 | Remove; the job is there. A job started by hand under that name is replaced |
| runbook line 376 | "There is no undo button": except for `sows.csv`, taken back on the client's page for 30 days, while nothing was delivered |
| runbook line 676 | Remove the second sentence |
| runbook line 677 | Remove |
| runbook line 685 | Remove |
| training/portal_admin.md line 37 | Remove "Daily update missing": it is not raised for this role |
| training/start-here.md line 20 | "Everyone ... first daily update": not the Portal Admin |
| training/finance.md line 25 | Payments by file work: client and invoice number. The sentence "Payments are quicker by hand, because ..." goes |
| training/business_head.md line 25 | Add `sows.csv` and `sow_items.csv`. The Head of Sales loads neither: sales_head.md line 29 stays |
| training/founder.md, business_head.md | Can say where the lead of a department is set |

## For the merge

- **P2-T11:** tried on top of this branch in a transaction that was undone: applies. Then the Founder may also load and end scopes in the database by himself (`private.loads_sows` asks `import_may_load`). Two web places name the roles: `endsScopes` in `brands/[slug]/_components/DeliverablesModel.ts` (add `founder`), and `SHEETS_BY_ROLE` in `supabase/functions/import/handler.ts` (its `founder` and `business_head` lines win; keep `OFFERED_BY_ROLE`, `offers` and `CONTRACT_SHEETS`). `set_lead`, `lead_choices` and `lead_posts` ask `is_top()` or name both already.
- **p5-loose-b:** new addresses for `web/e2e/helpers/routes.ts`: `/admin/people-roles?view=leads` (business_head and hr) and `/admin/people-roles?view=leads&department=<id>` (business_head). They are views of a page that has a line, so its test does not ask for them by itself.
- **p5-loose-a** still changes `20261226236000_38_contract_life.sql`; nothing here edits a function of that file. `docs/05`, `docs/06`, `spec/schema.*` and `00_spec_columns.test.sql` are generated: run `python spec/spec.py` after the merge.
- docs/04 note ²² is taken here.
- Touched beyond my files: the People form, the joiner panel and the role profile editor (the tick box for daily updates is not shown for a Portal Admin), `AdminHome.tsx`, and pins in five test files: `brand_uploads`, `15_work`, `26_security_r3`, `28_column_guards`, `person_setup`.

## Open questions for the user

1. A scope that was loaded wrongly can be taken back for 30 days. Is that long enough?
2. When an existing client later agrees to more or less: today that is a new deal with its own SOW, approved as always, and somebody ends the loaded scope by hand. Is that fine?
3. A department can be led by somebody who is not a Team Lead, such as HR for HR. They get its approvals and alerts, but the weekly summary is asked of Team Leads only (as before). Is that intended?

## Checks

pgTAP on a private database (kdb `loosec`, removed), not `kdb.sh all`: GitHub runs that.

```
run 1  imports handover triggers rls schema seed delivery alerts kpis, whole folders
       kdb summary: files=144 tests=15692 failed_files=4
       the four are pins of the old rules (who loads contracts, everyone writes a daily update), corrected, then:
       kdb summary: files=5 tests=331 failed_files=0
run 2  a fresh build, 149 migrations; access auth calendar helpers integrations notifications search threads
       imports handover delivery schema seed, and the triggers and rls files nearest to the change
       kdb summary: files=90 tests=8282 failed_files=1
       FAIL auth/session_check.test.sql 10: the known gap of the stand-in for auth
```

New: `delivery/07_recurring_job` 9, `handover/04_leads` 38, `imports/payments_scopes` 58, `triggers/daily_update_roles` 12.

Four mutants, each caught: a lead from another department; a payment on another client's invoice; a scope signed after the load; a scope that counts from its start instead of the load.

```
python spec/spec.py              no difference
node --test scripts/             tests 46, pass 46, fail 0
import function (Node shim)      handler 34, csv 5, templates 4, all pass. Real deno runs in CI
pnpm typecheck, lint, prettier   clean
pnpm test                        Test Files 214 passed, Tests 3260 passed
pnpm build                       compiled, 96 pages
clientserver.py, clientconst.py  found 0, found 0
linkscan.py                      3 of its 17 lines are mine; all three links are underlined, the class is in a constant the script does not read
playwright --list                e2e/f29-first-week.spec.ts, 4 tests (label e2e88). Not run: CI does
```

Not checked: nothing was looked at in a browser; the two pages at 375 px and axe are in the e2e file, which has not run yet.

# Round 2 (after the review of 4e57c60d; on 35be8ac8)

What this part says holds where round 1 says something else. Nothing committed. My five migrations were edited, no other.

**Types must be regenerated:** `end_loaded_sow` has another signature (id, move, last day, version), `lead_posts` and `lead_choices` have one more column (`hint`). The web typechecks without it.

| # | Done |
|---|---|
| S-1 | Only who approves a SOW loads a signed scope, adds lines, ends it or takes it back. `private.loads_sows` = `is_top()` and may send the file: the Business Head today, the Founder by himself once P2-T11 is in (tried again on top, in a transaction that was undone). Upload rule, list, README, docs/02 F6 and F25, docs/04 note ²¹ say the same. Refused while the client has a deal in `sow` or `onboarding` (also one that is not linked to the client yet, found by the company's name) or a deal's SOW in force |
| S-2 | One scope at a time for a contract, until the first is over. The refusal names both ways out. `import_ref` refuses when it finds two |
| Q-1 | An Account Manager, `bank_transfer`. The spec's own set-up and clean-up SQL ran twice on the private database without an error. The selectors were read against the pages: the option of the lead is now chosen by its value, because its label says more since L-6. The Business Head loads; the Head of Sales is shown to read and not to end |
| Q-2 | Never behind in the month of the load: `deliverables.standing` (alert and page) and the home, which works it out by itself |
| L-1 | A reference counts without capitals, spaces and dashes: the same payment is refused. When one of the two has no reference the check asks. The form does the same with its tick |
| L-2 | The check asks about more than is due, TDS above 20 percent of the payment, a year before 2010. The form asks about TDS and year; **not** about more than is due: it would need the invoice's sum in both forms, and the amount it offers is the one that is due |
| L-3 | Said before the tick; refused once something was delivered or corrected on it |
| L-4 | A decided end of the contract is the last day of its loaded scope. While it is paused nothing is due, and a month that is paused as a whole is not opened. This one grew: contracts keep only the pause that runs, so the days go to a small table, as `brand_stops` has them for a brand (`deliverables.contract_stops`) |
| L-5 | A direct `cron.schedule` and a later `cron.unschedule('name')` count; both are in the test |
| L-6 | "starts on ..." or "has not signed in yet", in the choice and in the list |
| L-7 | A last day still ahead is taken off by emptying the field |
| L-8 | The client's page and the page of the client's deal say that the older scope still runs and that both are planned, with the form to end it. On the deal from the moment it has a client, because both are planned from the signature on, not only when it is active |

**P2-T11 needs:** `founder` in `endsScopes` (`DeliverablesModel.ts`); in `handler.ts` keep `SCOPE_SHEETS`, `OFFERED_BY_ROLE` and `offers`.

## Questions for the user (they replace those above)

1. May the Head of Sales load what existing clients have signed? Until you say so, only who approves a SOW does.
2. 30 days to take a scope back: long enough?
3. A department can be led by somebody who is not a Team Lead, such as HR for HR: no weekly summary is asked of them. Intended?

**The four tests of `f29-first-week.spec.ts` stand alone now:** after a failure the next one starts with fresh data, and a person signs in when a test first needs them.

## Checks, round 2

```
kdb loosec (fresh build, 149 migrations; removed)
  imports handover rls schema delivery alerts kpis seed, and the triggers files of deliverables, contracts,
  billing, sales, onboarding, reports, brands, person set-up, daily updates, integrations/01
      kdb summary: files=117 tests=12992 failed_files=3
  The three (kpis 01, 02, 22) met people that the trial of the e2e set-up had left in the same database.
  Those people taken out:  kdb summary: files=3 tests=229 failed_files=0
  payments_scopes 83 (was 58), 04_leads 40 (was 38)
mutants 4, each caught: a deal at the stage SOW; behind in the month of the load; the decided end of the
  contract; taking back after work was delivered
P2-T11 on top, undone: applies, and the Founder loads scopes
spec no difference; scripts 48 of 48; import function under Node 34, 5, 4 (real deno: CI)
typecheck, lint, prettier clean; vitest 224 files, 3550 tests; build compiled, 96 pages
clientserver.py 0, clientconst.py 0, linkscan.py 17 as before
```

`private.payment_notes` got one condition (a cancelled payment is not asked about) after the fresh build; the same text was put into that database before the tests ran.

Not checked: nothing in a browser by me; the e2e file waits for CI. The head comment of `20261226236000_38_contract_life.sql` (loose ends A) says that deliverables do not follow a contract; for a scope from a file they do now. I did not edit that file.

# Joined with P2-T11 (full rights)

The merge of p1-foundation into b1a26ba6 is still open: the nine files are resolved and not staged, nothing is committed.

- **The Founder holds what the Business Head holds:** loads what clients from before the panel have signed, its lines, a last day, taking it back, who leads what. `private.loads_sows` needed no line: it asks `is_top()` and `import_may_load`. `endsScopes` names both, and the words on the pages, in docs/02, docs/04 and the README say so. The Head of Sales and the Portal Admin are as before.
- **`handler.ts`:** the two have `ALL_BUT_PRIVATE`, which holds `sows` and `sow_items`. The constant `SCOPE_SHEETS` had no use left and is gone; its reason stands at `ALL_BUT_PRIVATE`. `OFFERED_BY_ROLE` and `offers` stay. The test that compares the page with the README now covers the Founder and the Business Head too.
- **docs/04 matrix:** the leads and heads import brand members only (note ³), the rest is P2-T11's; notes ²¹ and ²² carry both parts.
- **P2-T11's migration runs after mine and finds every line it looks for:** a fresh build of 150 migrations is through. It replaces none of my policies.
- **The query of its part one:** 324 rows, 149 `false`. Of what I brought these are `false`, and right: `lead_misfit` (who can hold a post, not who sets it), `writes_daily_updates` (names the Portal Admin only), `home_deliverables` (leaves out Sales Ops), `handover_refusal` (asks about the receiver), `import_may_load` (the two have lines of their own).
- **`access/03`:** 12 lines more (the lead of a department and the head of a unit, by the page and by hand, the choices, the list; a last day and taking back for a scope from a file, changing one by hand; four sheets), and the Portal Admin taken out of "daily updates add one of their own". **`access/04`:** 20 tests more: both load a contract, services, scope, lines and payments; the refusals bind them too; who covers for them has nothing of it.

```
kdb loosec (150 migrations; removed)
  access/03 453 ok, access/04 254 ok, imports/payments_scopes 83 ok (three pins: the Founder holds it too)
  imports, access/01-02, handover, delivery, schema, alerts/09_deliverables, kpis/06_home, rls/qa_p1t04b
      kdb summary: files=27 tests=4051 failed_files=1   (those three pins; corrected, 83 of 83)
  triggers (14 files), rls/02 14 15 16 26 27 28 qa_p1t04b
      kdb summary: files=23 tests=1826 failed_files=1   (qa_p1t04b: a deadlock with a second run of mine on the
                                                         same database; alone it passes, in the run above)
import function (Node)  34, 5, 4   scripts 52 of 52
typecheck, lint, prettier clean    vitest 225 files, 3556 tests    clientserver 0, clientconst 0
python spec/spec.py: no difference    git diff --check: clean
```

I started two database runs side by side once while only 2.3 GB were free, against the limit of 3. I stopped one of them; that caused the deadlock above.

**Left:** recurring work still skips a department that the Founder leads (P2-T11's report knows it, and the page says so). The counts in `rls/03`, `triggers/audit` and `audit_hardening` are the coordinator's, not run.
