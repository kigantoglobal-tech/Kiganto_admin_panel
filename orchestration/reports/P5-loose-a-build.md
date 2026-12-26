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
