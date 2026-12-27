# P5-SALES build report (findings M-2 = A-2, M-6, M-7, S-15)

Branch p5-sales, from 75ad11b2. Nothing committed. No new dependency, no new column, no new right. **Not run:** the build, any browser test, the real Supabase stack, Google Calendar (the sync itself is unchanged).

All four findings were checked first and are true. One thing beside them was wrong and is closed: whoever could edit a call could write any `calls.meeting_id`. That did nothing before; now that a call moves its meeting it would have moved anybody's, so only the database writes it.

## What was built

| Finding | What the person sees | Where |
|---|---|---|
| M-2, A-2 | Brand page, Overview, **Account reviews**: next one due, the last six, **Record an account review** (held at, summary, next step), write up or move a planned one, cancel or take back. No deal needed. **Months between account reviews** (1 to 24) under Edit the brand. "Last account review" in Billing, Renewals (where the alert leads) links there | `brands/_components/AccountReviews.tsx`, `brands/review-actions.ts`, `brands/_lib/reviews.ts` |
| M-6 | On the deal's contract form and on "Correct contract" in the brand's Billing tab, when the model is performance or hybrid: percentage, what it is a percentage of, cap. The contract, the SOW approval and the message to the approvers say "10% of ad spend, cap ₹5,00,000", or that the terms are not recorded yet | `sales/_lib/performance.ts`, `sales/_components/contract-fields.ts`, migration 45b |
| M-7 | Planning a call books its meeting in the same step; the call shows "Open in the calendar" and the Meet link or why there is none; a clash is shown before anything is saved and asks for a reason | migration 45, `sales/_lib/save-call.ts`, `RecordForm.tsx` |
| S-15 | SOW file/dates form and SOW lines save a draft every 5 seconds while the version is being written; the onboarding forms keep their text when closed | `Sow.tsx`, `OnboardingForms.tsx` |

## Database

- `20261227120000_45_call_meetings.sql`
  - unique index on `calls.meeting_id` (spec.py, as `interviews`); `guard_calls` patched in place.
  - `public.save_call` (security invoker): the call goes through `calls_insert`/`calls_update`, the meeting through `save_meeting`. A clash saves neither. The same id twice is refused by the primary key, so there are never two meetings.
  - Trigger `call_moves_meeting`: moved, cancelled, held, or another person. A trigger, because "Take this call" and a handover change calls too.
  - Trigger `meetings_40_call`: moved or cancelled in the panel or by the Google sync. It touches planned calls only.
  - Trigger `guard_call_meetings`: the meeting of a call stays a client call on its deal or brand.
  - `meeting_conflicts` patched: the call's own meeting is no clash for whoever may change the call.
  - An account review in the future, or held without a time, is refused.
- `20261227121000_45b_performance_terms.sql`: one check (`private.performance_terms_problem`) for the table and the import: an object, a rate above 0 and up to 100, a cap in whole paise, a basis in words. Unknown keys are allowed and kept. `pricing_text` says the terms in words. Clearing the approval after a change was there already and is unchanged.

## Decisions taken (change them if they are not wanted)

1. **All calls planned on a deal** get a meeting, not only C1 and C2: sales call, growth plan and negotiation come from the same form. A planned account review too.
2. **The organiser is whoever plans the call**, as for every meeting today; whoever takes it is a required participant. So when Sales Ops plans for someone else, Sales Ops is on the meeting too and their own clashes count.
3. A new form field "How long" (30 to 120 minutes, 60 at first), because a meeting needs an end. A moved call keeps its length.
4. A call that is over when it is entered gets no meeting. Calls planned before this change get one when their form is next saved.
5. A held call marks its meeting done; held before its planned time, the meeting is cancelled and the time is free. "The client did not come" leaves the meeting as it is.
6. "Take this call" shows no clash first; the alert `meeting_conflict` then speaks, as for any double booking.
7. The basis is ad spend or revenue. The spec names only `ad_spend_pct`; `revenue_pct` is new. Any other word from a file stays and can be chosen again.
8. Performance terms may be left empty, as in the import; the approver then reads that they are not recorded.
9. The pricing model can be corrected on a contract without a deal, together with its terms. The database allowed it to the same people before.
10. A SOW that waits for approval or is approved never saves by itself: that would clear the approval. The action asks the status again.
11. Onboarding forms keep their text but save no draft (as the brief says); docs/09 §6 now says so.

## Edits outside my own files

`calendar/_components/WeekAgenda.tsx` (type of `MeetLink`), `calendar/_lib/data.ts`, `calendar/_lib/schema.ts` and `calendar/[id]/page.tsx` (a note and one message), `billing/*` (contract correction, renewals), `brands/actions.ts`, `BrandEditForms.tsx`, `BrandOverview.tsx`, `brand-data.ts`. Functions patched in place: `private.guard_calls`, `public.meeting_conflicts`, `private.import_cell_check`, `private.pricing_text`.

Docs: 02 (F4, F7, F16), 09 §6, training for Account Manager, Sales executive and Head of Sales.

## Tests

- pgTAP, new: `calendar/03_call_meetings.test.sql` (55), `triggers/performance_terms.test.sql` (9). They include who may not.
- Unit, new: `performance.test.ts`, `review-actions.test.ts`, `AccountReviews.test.tsx`; additions in sales, billing and brands tests.
- e2e, written and linted, **not run**: `f03-sales.spec.ts` (plan a call, move it, cancel its meeting), `f07-brands.spec.ts` (record a review, change the cadence).

## Left or uncertain

- `web/src/types/database.ts` has no `save_call`; the client is untyped, so nothing fails. Regenerate as usual.
- Someone who moves a call and someone who moves its meeting in the same instant can deadlock; Postgres then refuses one of them and nothing is half saved.
- A person who planned a call and later lost the deal can still move or cancel their own meeting, and the call follows. Without that a cancelled meeting would leave a call standing.
- Recording a review moves the brand's next one, so an "Edit the brand" form that was open says that the brand changed, as after a health review.

## Gates (final tree)

Database: kdb, one fresh `up` with both migrations, every file once in three parts at the same time against that one database.

```
kdb summary: files=64 tests=7859 failed_files=3
kdb summary: files=64 tests=4942 failed_files=4
kdb summary: files=64 tests=5368 failed_files=2
```

The 9 files, again and alone, after the new trigger was added to the two lists that pin the guard triggers (`rls/02`, `rls/27`):

```
ok alerts/qa_p1t13_probes.test.sql plan=199 ok=199 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0     (#10, the known gap of the stand-in)
ok kpis/32_due_moved_back.test.sql plan=15 ok=15 not_ok=0 errors=0
ok alerts/14_rules_apart.test.sql plan=13 ok=13 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/11_clients.test.sql plan=31 ok=31 not_ok=0 errors=0
ok rls/41_role_talent.test.sql plan=339 ok=339 not_ok=0 errors=0
ok kpis/06_home.test.sql plan=59 ok=59 not_ok=0 errors=0
ok rls/27_column_guards.test.sql plan=99 ok=99 not_ok=0 errors=0
```

`rls/02` and `rls/27` had failed for the pinned list. The other six had failed with "deadlock detected" (40P01) between the three parts.

Mutants (4), each caught:

| Mutant | Result |
|---|---|
| The call no longer moves its meeting | 11 of 55 fail |
| The meeting no longer moves its call | 2 of 55 fail |
| Performance terms not checked on a change | 1 of 9 fails |
| Anybody ties a call to a meeting | 2 of 55 fail (the unique index still refused them, with another code) |

Web:

```
typecheck 0
lint 0
format:check 0
pnpm test --maxWorkers=2:  Test Files  1 failed | 233 passed (234)   Tests  1 failed | 3710 passed (3711)
```

The one: `require-me.test.ts`, "data loaders start with requireMe()", for the new `save-call.ts`. Fixed with one line (`await requireMe()`); then that file with the ones that use it: `Test Files 6 passed (6), Tests 108 passed (108)`. The whole suite was not run a second time after that line.

`python spec/spec.py` run again leaves no further change.

## Files (git status --short)

```
 M docs/02-system-design-flows.md
 M docs/05-data-model.generated.md
 M docs/09-ui-ux-spec.md
 M docs/training/account_manager.md
 M docs/training/sales_exec.md
 M docs/training/sales_head.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M web/e2e/f03-sales.spec.ts
 M web/e2e/f07-brands.spec.ts
 M web/src/app/(app)/billing/_components/LooseContracts.tsx
 M web/src/app/(app)/billing/_components/RenewalTable.tsx
 M web/src/app/(app)/billing/_lib/contract-schema.ts
 M web/src/app/(app)/billing/_lib/contracts.ts
 M web/src/app/(app)/billing/contract-actions.test.ts
 M web/src/app/(app)/billing/contract-actions.ts
 M web/src/app/(app)/billing/page.test.tsx
 M web/src/app/(app)/brands/_components/BrandEditForms.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.test.tsx
 M web/src/app/(app)/brands/_components/BrandOverview.tsx
 M web/src/app/(app)/brands/_lib/brand-data.ts
 M web/src/app/(app)/brands/actions.test.ts
 M web/src/app/(app)/brands/actions.ts
 M web/src/app/(app)/calendar/[id]/page.tsx
 M web/src/app/(app)/calendar/_components/WeekAgenda.tsx
 M web/src/app/(app)/calendar/_lib/data.ts
 M web/src/app/(app)/calendar/_lib/schema.ts
 M web/src/app/(app)/sales/[code]/_components/Calls.tsx
 M web/src/app/(app)/sales/[code]/_components/Contracts.tsx
 M web/src/app/(app)/sales/[code]/_components/Onboarding.test.tsx
 M web/src/app/(app)/sales/[code]/_components/OnboardingForms.tsx
 M web/src/app/(app)/sales/[code]/_components/Sow.tsx
 M web/src/app/(app)/sales/_components/RecordForm.tsx
 M web/src/app/(app)/sales/_components/forms.test.tsx
 M web/src/app/(app)/sales/_lib/approval-values.ts
 M web/src/app/(app)/sales/_lib/data.ts
 M web/src/app/(app)/sales/_lib/errors.ts
 M web/src/app/(app)/sales/_lib/sales.test.ts
 M web/src/app/(app)/sales/_lib/schema.ts
 M web/src/app/(app)/sales/actions.test.ts
 M web/src/app/(app)/sales/actions.ts
 M web/src/app/(app)/sales/page.test.tsx
?? orchestration/reports/P5-SALES-build.md
?? supabase/migrations/20261227120000_45_call_meetings.sql
?? supabase/migrations/20261227121000_45b_performance_terms.sql
?? supabase/tests/calendar/03_call_meetings.test.sql
?? supabase/tests/triggers/performance_terms.test.sql
?? web/src/app/(app)/brands/_components/AccountReviews.test.tsx
?? web/src/app/(app)/brands/_components/AccountReviews.tsx
?? web/src/app/(app)/brands/_lib/reviews.ts
?? web/src/app/(app)/brands/review-actions.test.ts
?? web/src/app/(app)/brands/review-actions.ts
?? web/src/app/(app)/sales/_components/contract-fields.ts
?? web/src/app/(app)/sales/_lib/performance.test.ts
?? web/src/app/(app)/sales/_lib/performance.ts
?? web/src/app/(app)/sales/_lib/save-call.ts
```
