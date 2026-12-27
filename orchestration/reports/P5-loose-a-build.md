# P5 loose ends A build report, round 1

Small things earlier tasks found and no task owned. Branch p5-loose-a, from p1-foundation at 40899ac. Nothing committed. The browser spec was not run: GitHub runs it. `kdb.sh all` and `pnpm build` were not run either, as the brief asks.

**Types must be regenerated:** two columns (`holidays.removed_at`, `contracts.imported_on`) and one public function (`remove_holiday`). The web typechecks without it.

## Items

| # | Item | Result |
|---|---|---|
| 1 | Holidays page and import | Done: `/people/holidays`, `holidays.csv` for HR |
| 2 | `remark_auto_resolve_working_days` | Done: the job and the line in the chat read it |
| 3 | Retention | Done: notifications and hourly ad spend, nightly |
| 4 | AM-08, AM-04, TAL-04, HR-03 | All four were done already in P4-T02 round 2; nothing changed |
| 5 | `alerts.source_stale` by job | Done |
| 5 | `openFirst` for the three social connectors | Done already in P3-T05: `social.ts` sets it once, all three are made by it |
| 6 | Handover after the last day | Seen already on `/handover`; no alert, see the question |
| 7 | Contracts of existing clients | Done, through the framework |
| 8 | docs/02 line on sync times | Done |
| 8 | `employment_status`, `exit_on`, probation date | Not closed: docs/04 does not ask for it, see below |

## What was done

**1. Holidays** (`37_holidays`)

- Everyone reads the list by year, HR adds, changes and removes. That is the existing policy and the spec ("Everyone reads. HR writes"). The page has no no-access panel: every signed-in person may read it, and someone who left is stopped by `requireMe()`.
- "Remove" deletes nothing (G-02). It sets `removed_at`; nobody signed in reads the row any more and no function counts it. Adding the day again brings the same row back, also from a file.
- Every function that reads the holidays is found by its text and changed in place; the migration stops when one reads the table in a way it does not know. A test finds a later function that forgets the condition.
- A holiday that has passed is neither changed nor removed. One that was forgotten may still be added, back to 1 January.
- An open form keeps the version it was filled from.

**2. Remarks** (`07e`): 1 to 30 working days, 3 when the value is not a number. These are the limits P4-T11 gives the key. Remarks that are waiting already follow the new number from the next hourly run.

**3. Retention** (`14k`, `TODO(Q-30)`): `private.remove_old_rows()` at 04:00 IST, 5,000 rows at a time, at most 100,000 of each table a night. I read every function that looks back at notifications: no job or reminder decides something by one that old. Two things go with them: an item the digest held back and never listed, and, with P4-T12, the names under "who was told" on an alert older than a year. This is the first job that deletes rows of a business table (G-17): the coordinator ordered it, please record it in LOG.md. The cron list pinned in `delivery/01_cron` does not change, because the job has its own schedule function, as the hiring and report jobs have.

**5. Late sources** (`09_alert_rules_source_job`): `alerts.source_stale` takes a provider or one job. `creative_fatigue`, the only rule that asks it, now asks for the nightly ads job it reads. The provider form still answers as before.

**7. Contracts from before the panel** (`18b`): `contracts.csv`, then `contract_services.csv`. The framework needed no big change.

- **Who:** the Business Head and the Head of Sales, who write both tables already. Rows go in as the uploader.
- **The link:** a service names its contract by `contract_number`. The same header replaces `contract_id` in `invoices.csv` and `sows.csv`, where Finance would have needed an id nobody knows.
- **Refused:** no number; a number that is there already (so the file cannot be loaded twice); a client whose live contract came from a deal; an active or paused contract whose term is over; a service on a contract that was not loaded this way.
- **Different from the panel:** the contract comes in with the status it has. By hand a new contract still starts as a draft.
- **No messages, no wave:** nobody is told. `invoice_not_sent` counts from the month after the load; Billing shows the contract at once. `renewal_due` fires only for a contract that does renew within 30 days.
- Not checked: whether the fees of the services add up to the contract's fee.

## Item 8: not closed, and why

docs/04 §6 hides "on notice" and "on leave" **on the People pages**, and says nothing about direct access, `exit_on` or the probation date. The pages do it already (P4-T06). Closing direct access means taking the three columns away from signed-in callers. That breaks some 30 web files that read or filter on the status, and 19 database functions that run with the caller's rights. docs/04 now says plainly that a direct call still shows them.

Smallest design, if wanted: a generated column `people.works_here` for everyone, the three columns read only through a function for HR, the Founder and the Business Head, and those files moved to `works_here`. It touches nearly every module.

## For the merge

**P2-T11 (full rights).** `private.holds` is not on this branch, so HR is a plain role check in these places:

- `private.writes_holidays()`: change to `private.holds('hr')`; it serves `remove_holiday` and adding a removed day again.
- `web .../people/holidays/_lib/model.ts`, `keepsHolidays`.
- The policies `holidays_insert` and `holidays_update` are in P2-T11 already.
- P2-T11's own patches of `private.import_may_load` and `private.guard_contracts` still find their lines (checked by text).
- `supabase/functions/import/handler.ts`, `SHEETS_BY_ROLE`: both branches change it.

**P4-T11 (settings page)** needs these words in `KEYS`:

- `remark_auto_resolve_working_days`, `affects`: now "Remarks wait 3 working days today, whatever is set here." New: "Remarks that are marked as done and wait for an answer, from the next hour on."
- `leave_request_sla_working_hours` has no entry and no rule there. Subject "People", label "Time to decide a leave request", meaning "How long the manager or HR has to decide.", affects "The KPI for leave requests." Rule: a number from 1 to 180, working hours, as `hr_request_sla_working_hours`.
- The holidays block can link to `/people/holidays`. It needs no filter: the policy leaves removed days out.

**P4-T10** calls `invoices_to_send`: same columns, one more reason for an empty `due_by`.

**docs/04** note ²¹ is mine.

## Commands run and real output

Private database `loosea`. First the folders helpers, threads, alerts, imports, delivery, integrations, schema, triggers, kpis and rls:

```
kdb summary: files=153 tests=15631 failed_files=5
```

- Four were pins this work moves, now updated: `threads/01_shape` (24 functions), `imports/brand_uploads` and `rls/26_security_r3` (who may load which sheet), `rls/qa_p1t04b_probes` (the new column, refused to everyone).
- `triggers/audit_hardening` found a real fault: HR could not add a holiday more than two years ahead, and it adds one in 2031. The limit is now ten years; it only catches typing mistakes.

Then handover, notifications, access, calendar, search, seed and the four pins: `files=14 tests=746 failed_files=0`. On a fresh `up` with the final migrations (after it only a comment in `14k` changed), the five files above and everything near this work, 19 files:

```
kdb summary: files=19 tests=1216 failed_files=0
```

Four mutants, each caught: anyone may bring a removed day back; retention after one month; no quiet first month for a loaded contract; `creative_fatigue` asks for the provider again.

The database is removed.

New or changed tests: `triggers/holidays` (27, new), `delivery/06_retention` (14, new), `imports/contracts_holidays` (30, new), `threads/05_status` (+4), `alerts/09_ads_rules` (+2), `alerts/10_integration_stale` (+1).

Web, whole project:

```
tsc: 0 errors, eslint: 0, prettier: all matched files use Prettier code style
Test Files  196 passed (196)
     Tests  2855 passed (2855)
clientserver.py: found 0, clientconst.py: found 0, linkscan.py: nothing in the new page
```

`python spec/spec.py` leaves no difference. `dupfn.py`: no function of this work is created twice; none of the changed functions is created again on P4-T05, T10, T11, T12 or P2-T11.

`imports` edge function under Node with a small shim (CI runs real Deno):

```
tests 40 failed 0
```

`e2e/f21-holidays.spec.ts` (label e2e72, 3 tests) and one line in `e2e/f-imports.spec.ts` (HR's list of sheets begins with Holidays): written, typechecked and linted, not run.

## Questions for the user

1. **Work left after someone's last day.** The Handover page lists these people first, for their manager, HR, the Founder and the Business Head. Should there also be an alert? docs/03 has none that fits. Proposal: `leaver_work_left`, daily at 10:00, from the day after the last day while something is still open; to the manager, then HR and the Business Head after 2 working days.
2. **Who is on notice.** Should it be hidden from direct calls to the database too, or is it enough that no page shows it? Default: the pages are enough.
3. **Retention.** Are 12 months for notifications and 90 days for hourly ad spend right (Q-30)? The job starts with the next deployment to staging.
4. **Holidays.** Please send the 2027 list (Q-12). HR can load it as a file. Until then due times count holidays as working days.
5. **Contracts of existing clients.** Please prepare the two files. Each contract needs its number, and the end date it has now or no end date at all.

## Limits

- docs/02 lists a `housekeeping` job (expire access and stand-ins, clear old push addresses). It does not exist. Expired access and stand-ins stop working by their date anyway.
- Two holidays cannot be on the same day.
- Loading holidays for a past month of this year changes working days that earlier KPIs and updates were counted with; KPIs are worked out again only for the period of yesterday and the one before it.

## Git status

```
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/07-architecture.md
 M docs/08-integrations.md
 M docs/09-ui-ux-spec.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/functions/import/handler.test.ts
 M supabase/functions/import/handler.ts
 M supabase/functions/import/templates.ts
 M supabase/tests/alerts/09_ads_rules.test.sql
 M supabase/tests/alerts/10_integration_stale.test.sql
 M supabase/tests/imports/brand_uploads.test.sql
 M supabase/tests/rls/26_security_r3.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M supabase/tests/threads/05_status.test.sql
 M templates/import/README.md
 M templates/import/contract_services.csv
 M templates/import/invoices.csv
 M templates/import/sows.csv
 M web/e2e/f-imports.spec.ts
 M web/src/app/(app)/admin/imports/_components/ImportsWorkspace.tsx
 M web/src/app/(app)/admin/imports/_lib/access.ts
 M web/src/app/(app)/admin/imports/_lib/messages.ts
 M web/src/app/(app)/admin/imports/page.tsx
 M web/src/app/(app)/people/page.tsx
?? orchestration/reports/P5-loose-a-build.md
?? supabase/migrations/20261226230000_37_holidays.sql
?? supabase/migrations/20261226231000_07e_remark_auto_resolve.sql
?? supabase/migrations/20261226232000_14k_retention.sql
?? supabase/migrations/20261226233000_09_alert_rules_source_job.sql
?? supabase/migrations/20261226234000_18b_import_contracts_holidays.sql
?? supabase/tests/delivery/06_retention.test.sql
?? supabase/tests/imports/contracts_holidays.test.sql
?? supabase/tests/triggers/holidays.test.sql
?? web/e2e/f21-holidays.spec.ts
?? web/src/app/(app)/people/_lib/tabs.ts
?? web/src/app/(app)/people/holidays/
```

# Round 2 (2026-12-27)

Answer to `P5-loose-a-review.md` (FAIL: 3 Medium, 5 Low), on ce3fe5d. Nothing committed. Where round 1 above says something else, this holds.

**Types must be regenerated:** one new column, `holidays.added_at`. The web typechecks without it.

## Findings

| # | Done |
|---|---|
| M-1 | `kpi.am_09` leaves a loaded contract out for the month of the load, by the condition of `invoices_to_send`, changed in place. Tests: loaded on the 1st, the 2nd, the 6th and the last day of the month before. The list on Billing said "Started after the due day" for such a contract; it now says "Loaded this month, not asked for" |
| M-2 | While the sheet is loaded, `gst_rate` (0 to 40) and `payment_terms_days` (0 to 180) are taken as the file has them. Neither column had limits before; signed-in people now have these everywhere. The brand's Billing tab has a form for contracts without a deal, see below |
| M-3 | A money column without `_inr` is refused in all 41 sheets: "holds money: name the column monthly_fee_inr and give rupees, e.g. 35000.50". The upload on the page refused it before too, but only as an unknown column; it now names the right one. No test and no page used the bare name. Followers and average views of a creator are the only two numbers of that size that are not rupees; `followers_inr` was taken as money until now and is refused |
| L-1 | `on delete set null` on `held_back_digest_id`, and one job for each table (04:00 and 04:10), so a fault in one leaves the other alone |
| L-2 | See "Rules for contracts" |
| L-3 | A passed holiday can be removed for 7 days after it was added (`added_at`; putting a day back counts as adding). The page and the form say what that does |
| L-4 | Both mutants are caught now |
| L-5 | The line for LOG.md is below |

**Other places that read contracts.** I read every KPI, alert rule and trigger that does. Only AM-09 asked for something a loaded contract cannot have had. Two that I left:

- `renewal_due` still opens for a loaded contract that renews within 30 days. It asks to book a review, which is right.
- **P4-T10's home** counts the rows of `invoices_to_send`, so loaded contracts count under "Invoices to send" in the month of the load, as on Billing. If the number should leave them out, `private.home_facts`, case `'invoices-to-send'` needs: `join public.contracts c on c.id = i.contract_id and coalesce(c.imported_on < date_trunc('month', v_today)::date, true)`.

## Correcting a contract without a deal

On the brand's **Billing** tab, under the contracts:

- The Business Head and the Head of Sales change number, dates, committed months and fees, and each service's fees and dates. Finance changes number, GST rate and payment terms. These are the rights the policies and guards gave before; no policy or guard of rights was changed. All 14 roles are tested.
- Everyone else sees no form. A contract with a deal is not listed, and the action refuses it.
- A field somebody else changed in the meantime is named and not saved over. The audit log has who corrected it.
- The tab also says when the services do not add up to the fee, with both amounts. Only people who read fees see the tab.
- The status is not in the form, as the order lists it. No page can end a contract today, not even one from a deal.

## Rules for contracts

For every contract a signed-in person writes, from a deal too:

- Two numbers that differ only in capitals, spaces or the kind of dash are the same number. A unique index holds this as well.
- No end before the start; for a service without its own start, the contract's start counts.

For loaded contracts, in the file and in the form:

- The start lies between 1 January 2010 and one year from today (`TODO(user question, 2026-12-27)`, my choice). Committed months: 1 to 120.
- An active or paused contract of a client who has left is refused.
- Services that do not add up to the fee pass. The check says "Contract KG-9: the monthly fee of its services does not add up to the monthly fee on the contract." There is no amount in it, because the Portal Admin reads the imports and no fees. The page shows it under "Please look at this", and Apply still works.

## Commands run and real output

Database `loosea`, built from the final migrations, removed afterwards:

```
imports, schema, notifications, helpers, handover, seed, the rls files of roles and pins, and the files of
sales, billing, onboarding, audit, deliverables, clients, delivery:
kdb summary: files=59 tests=9600 failed_files=0
kpis/20_commercial_kpis  plan=195 ok=195     delivery/06_retention  plan=16 ok=16
triggers/holidays        plan=31  ok=31      imports/contracts_holidays  plan=48 ok=48
```

Mutants, all caught: a load on the 1st in `invoices_to_send`; the deal check only for active contracts (the two that survived the review); a load on the 1st in AM-09; 30 days instead of 7 to undo a holiday.

```
import function under Node with a shim (CI runs Deno):  tests 41 failed 0
tsc: 0 errors   eslint: 0   prettier: all matched files use Prettier code style
Test Files  206 passed (206)
     Tests  3091 passed (3091)
clientserver.py: found 0   clientconst.py: found 0   linkscan.py: nothing in the changed pages
python spec/spec.py: no difference
```

Not run: the browser tests (one new test in `f20-billing.spec.ts`: Finance corrects payment terms), `kdb.sh all`, `pnpm build`.

## For the merge

- **P2-T11:** besides the places of round 1, `contractWriter` in `billing/_lib/access.ts` decides who sees the form. Its patch of `private.guard_contracts` still finds its line (`public.my_role() is distinct from 'finance'`).
- `web/src/app/(app)/sales/_lib/schema.ts` exports three helpers more, and a deal's service line now refuses an end before its start.

**Line for LOG.md** (adjust round, CI run and commit):

```
2026-12-27 | P5-loose-a | rounds: 2 | PASS | TODO: Q-30. G-17, approved by the coordinator: two nightly jobs on staging and production delete rows, private.remove_old_notifications() (notifications older than 12 months, read or not) and private.remove_old_ad_spend() (ad_spend_intraday older than 90 days), migration 20261226232000_14k_retention.sql; never daily totals, never the audit log. Combined review FAIL (AM-09 in the month of a contract load, no way to correct a loaded contract, money columns without _inr), fixed in round 2; CI run <run> on <commit>.
```

## Questions for the user

1. May a contract from before the panel start at the earliest on 1 January 2010? Is any older?
2. Should there be a way to end a contract in the panel? There is none today.

# Round 3 (2026-12-27): ending, pausing and reopening a contract

On 1324be16. Nothing committed. **Types must be regenerated:** five new columns of `contracts` (`status_on`, `status_reason`, `paused_on`, `end_decided_at`, `ended_at`), two new public functions (`move_contract`, `contract_history`), and `holidays.added_at` if that was not done after round 2. The web typechecks without it.

## What there is now

On the brand's **Billing** tab, for every contract, from a deal or loaded (`20261226236000_38_contract_life.sql`):

- **End contract:** last day and reason. A day ahead leaves it running; the job `private.end_due_contracts()` (00:05 IST, new, no job did this) ends it the night after that day. Today or earlier ends it at once, never before the start; a passed day has to be confirmed.
- **Take back the end**, for an end that is still ahead.
- **Pause** and **Resume**, from today or an earlier day.
- **Reopen**, for 7 days after it ended (`TODO(user question, 2026-12-27)`).
- **History** under each contract: what, from which day, why, who and when, from the audit log.

**Who:** the Business Head and the Head of Sales, the two who could change `contracts.status` before. `move_contract` runs as the caller. Founder, Finance and the Account Manager read the state and the history.

**A direct change of the status is now refused.** Pausing, ending, resuming and reopening go through `move_contract` only, or the reason and the 7 days could be passed by. Signing (draft to active) and cancelling stay as they were. One older test paused a contract directly (`rls/qa_p1t04b_r3_probes`); it now uses the function.

**An end date alone ends nothing.** A term that runs out waits to be renewed, as before; the page says so.

## What changes with it, checked in the code

| | After the last day | While paused |
|---|---|---|
| Invoice asked for (`invoices_to_send`, `invoice_not_sent`, AM-09) | the month of the last day still is, later ones are not | no, also not this month's |
| Monthly fees on the home (P4-T10, `home_top_fees`) | count until the last day | do not count |
| `renewal_due` | no, from the moment the end is planned | no |
| Deliverables, client reports | go on: they follow the signed SOW and the brand's status | go on |
| Who opens the brand only through these services | no longer does | still does |

Two readers changed for this:

- **The last month's invoice.** Until now only an end date could end a contract, and its last month was still asked for. With the status `ended` it would have dropped off the list the night after, unsent. It stays, also in AM-09. A contract that ended during a pause owes none.
- **`renewal_due`** asked to book a review for a contract that is to end.

Services without an end of their own need nothing: every reader looks at the contract's end too. The signed SOW is untouched (tested).

## The brand's own status had no page

Ending a contract does not stop deliverables while the brand is active, and nobody could change a brand's status in the panel. So **Edit the brand** (Overview) has the field **Status** now, for those who may already write it: Founder, Business Head, Head of Sales, the brand's Account Manager. The Billing tab links to it and changes nothing there itself.

## Messages

No notification kind fits, so nobody is sent one, and the page says so. `deal_amount` is for prices and goes to the Business Head and the Founder only; as before, it can tell them when an already deviating contract of a deal changes. A kind such as `contract_ended` to Finance and the Account Manager would need the list of kinds and the settings page.

## For the merge: P4-T10

- **Loaded contracts in their first month.** The alert and AM-09 leave them out. The Billing list and the home do not: both read `invoices_to_send`, which still returns them without a day. So the two places agree with each other, but not with the alert. One change makes all of them agree: in `public.invoices_to_send`, add `and (c.imported_on is null or c.imported_on < d.month)` to the first condition on `c` (where `c.pricing_model <> 'project'` stands). Then two expectations in `imports/contracts_holidays` change from "no day" to "not listed", and the words "Loaded this month, not asked for" in `ToSend.tsx` can go.
- **Renewals on the home** (`private.home_facts`, case `'renewals'`) should skip a planned end as the alert does: `and c.end_decided_at is null`.

## Commands run and real output

Database `loosea`, built from the final migrations, removed:

```
alerts, imports, schema, handover, helpers, rls, kpis (all), delivery (two files), and the trigger files of contracts,
sales, billing's neighbours, onboarding, deliverables, audit, clients, brands and ads:
kdb summary: files=110 tests=12961 failed_files=0
triggers/billing plan=78 ok=78 (same database)
```

New: `triggers/contract_life` (50). Added to: `kpis/20_commercial_kpis` (+1).

Mutants, all caught: the job ends every contract whose date passed; a direct reopening; an invoice for a contract that ended while paused; a renewal alert for a planned end.

```
tsc: 0 errors   eslint: 0   prettier: all matched files use Prettier code style
Test Files  207 passed (207)
     Tests  3113 passed (3113)
clientserver.py: found 0   clientconst.py: found 0   linkscan.py: nothing in the changed pages
python spec/spec.py: no difference
```

Not run: browser tests (`f20-billing.spec.ts` also checks now that Finance reads the state and gets no End button), `kdb.sh all`, `pnpm build`.

## Questions for the user

1. Is 7 days right for reopening a contract that was ended by mistake?
2. Should Finance and the Account Manager get a message when a contract ends or is paused? Today they see it on the Billing tab only.
3. The invoice for the month of the last day is asked for in full, whichever day that is. Right?

## Limits

- A pause cannot be planned ahead.
- A day in the past does not change KPIs of periods that are closed.
- `invoice_not_sent` for that last month closes only when the invoice is sent: an ended contract cannot be cancelled any more.

# Round 4 (2026-12-27)

Answer to `P5-loose-a-review2.md` (FAIL: 5 Medium, 8 Low), on 7559a2b7. Nothing committed. The PC was restarted in the middle; everything below was run after it, on databases built anew.

**Types must be regenerated:** one new column `contracts.end_reason`, and two columns more in the view `contracts_public` (`end_decided_at`, `ended_at`). The web typechecks without them.

## One rule for the money

Whether a client is asked for a month's invoice was written down in three places. It is one function now, `private.contract_billed`, used by `invoices_to_send` (the Billing list, the alert `invoice_not_sent`, the home) and by KPI AM-09.

| The contract | Asked for |
|---|---|
| active, brand active or on notice | every month from its start to its end date |
| active, end decided, whatever the brand's status is | every month up to the last day |
| active, no end decided, brand paused, churned or in onboarding | no |
| paused | no |
| ended | the month of the last day, whatever the brand's status is |
| ended while paused, also when nobody knows since when | no |
| ended with a last day before the pause | the month of the last day |
| draft, cancelled, project | no |
| loaded from a file | as above, from the month after the load |

`triggers/contract_invoices` walks contracts through 42 steps and says for this month, the next and the one after whether the invoice is asked for. In each of them the list, the alert and AM-09 have to agree; they do.

AM-09 looks at the 5th of the month and the list at today. What changes after the 5th, such as a pause on the 10th, therefore shows in the list at once and not in that month's KPI. That is AM-09's own rule and was not changed.

## Findings

| # | Done |
|---|---|
| M-1 | The invoices up to the last day are asked for whatever the brand's status is. The hint under **Status** says what each status does to invoices, deliverables and reports, and to end the contracts first |
| M-2 | The invoice form offers the contract the address names, ended or not, and every contract whose invoice is still to be sent for the month asked for, this month or the last one. "To send" carried the contract in its link already. Tested in the database too: Finance adds and sends the invoice of an ended contract of a churned client, it closes that contract's alert and only that one's, and it is due by the contract's terms |
| M-3 | A paused contract that ends counts as paused when it ended, also one that was loaded as paused |
| M-4 | See the next table |
| M-5 | Another end date takes the planned end back, on both forms. The hint of the field says so before saving, and the history has a line for it |
| L-1 | A contract that was cancelled while paused does not come back. Any other cancelled one starts anew, without a planned end; the deal's tests need that way back |
| L-2 | With M-3: the pause is compared with the last day |
| L-3 | The reason of a planned end is kept apart (`end_reason`), so a pause in between does not replace it |
| L-4 | The last day of an ended contract is not changed by hand; its form no longer has the field. One that was loaded as ended can be corrected, up to the day it was loaded |
| L-5 | The tables say "Ends" for a planned end and "Ended" for an ended contract; the column is "Renews or ends" |
| L-6 | Tests for both lines of 33b and for the night job on a paused contract; the three mutants that survived are caught |
| L-7, L-8 | Not mine, as you said |

## M-4: everything that asks for a contract's status

"Ran" is `private.contract_ran`: active within its dates, or ended since with that day before its end and before a pause.

| Reader | Now |
|---|---|
| DMH-01, DMH-07 (`kpi.agency_brands`, `kpi.dmh_07`) | **changed:** contracts that ran on the last day of the period |
| Home: monthly fees, units of a brand (`home_top_fees`, `home_brand_units`) | **changed:** contracts that ran today, so one that ended today counts until midnight, as the page says |
| `invoices_to_send`, the alert, AM-09 | **changed:** `private.contract_billed` |
| `renewal_due`, the home's renewals | active, no end decided; right, an ended contract has nothing to renew |
| Home: contracts that ended in the last 7 days | already counted ended ones |
| DMH-04 and the report KPIs of the departments, DMH-06 | any status, by the dates; right |
| SAL-06 | every contract but cancelled ones, by the signing day; see Limits |
| `deliverables.last_day` | ended ones by their last day; right |
| `monthly_invoice_sent` | every contract but drafts and cancelled ones, by the dates; right |
| A deal's contract (`deal_contracts`, the deal's gates) | not ended ones: an ended contract is no longer the deal's |
| Who opens a brand, may be put on it, or runs its issue | draft, active and paused; ends with the contract, as the page says |
| Billing, tab Renewals | active ones |

## Commands run and real output

Database `loosea`, built from the final migrations, removed. The folders alerts, imports, schema, helpers, handover, rls, kpis and search, two files of delivery, and the trigger files of contracts, sales, billing, onboarding, deliverables, clients, brands and audit:

```
kdb summary: files=114 tests=13197 failed_files=0
```

New: `triggers/contract_invoices` (51). More: `triggers/contract_life` (59, was 50), `kpis/06_home` (+7), `kpis/02_management_kpis` (+1), `kpis/04_later_changes` (+1).

Mutants, all caught: each of the two lines of 33b; a night job that skips paused contracts; AM-09 without the planned end (the table test then shows the list, the alert and the KPI apart).

```
tsc: 0 errors   eslint: 0   prettier: all matched files use Prettier code style
Test Files  212 passed (212)
     Tests  3218 passed (3218)
clientserver.py: found 0   clientconst.py: found 0   linkscan.py: nothing in billing, brands or sales
python spec/spec.py: no difference
```

Not run: browser tests, `kdb.sh all`, `pnpm build`, the import function in Deno (not touched in this round).

## Limits

- SAL-06 takes the length of a contract from its end date when it has no committed months. A contract that is ended early within the month after it was signed is therefore booked at the shorter length.
- With two contracts on one brand, an invoice that names only the brand closes neither. The form offers the contract now.
