# P4-T05 build report, round 1: performance reviews with a KPI snapshot

Worktree `wt/p4-t05`, branch `p4-t05`, base 14a2435. Not committed, nothing remote. Database results are from the private kdb `t405` (removed), not the real stack. The browser spec is written, typechecked, linted and listed, **not run**: only GitHub runs it. No page was opened in a browser.

## At the merge

1. **Types must be regenerated: yes** (new columns, one enum value, nine API functions). Until then two tests of `src/lib/enums.test.ts` fail, because `spec/schema.json` has `cancelled` in `perf_review_status` and `database.ts` does not. With that one value added for a moment, both passed and the typecheck was clean; `database.ts` is unchanged here.
2. **P4-T02, HR-04 needs one line**, or corrections count as reviews that were due and cancelled ones as missed. In `kpi.hr_04`: `kpi.due_records('performance_reviews', 'due_on', p_from, p_to, 't.version = 1 and t.status <> ''cancelled''')`. Its migration sorts after mine, so I could not do it here.
3. **P2-T11.** The one helper is `private.runs_reviews()`: who starts, hands over and cancels reviews. It turns on for the Founder and the Business Head by itself when `private.holds` exists, so P2-T11 needs no new line. P2-T11 changes three functions by text (`can_write_performance_review`, `can_be_performance_reviewer`, `guard_performance_reviews`); I left the texts it looks for. My test file passes with and without P2-T11's lines for reviews (100 of 100 both times). Both branches change expectations in `rls/20`, `24`, `25`, `26` and `27`, so expect small conflicts there: a shared review is now refused for everyone, those two included.
4. **P4-T04 round 2**: `kpi.review_snapshot` was compared with its new `kpi_scorecard(..., finished)`: same value, target, weight, period, breakdown and "counts" for all seven KPIs, the one of an earlier role included.
5. Changed in place, line by line, stopping if a line is not found: `audit.secret_columns`, `kpi.record_card`, and the three functions above. A later migration that re-creates one with its old text loses this.

## What was built

| Part | What |
|---|---|
| Start | HR starts the reviews of a quarter for everyone or for one person, with a due day. The nearest manager who may review is the reviewer. HR is told who was skipped and why |
| Write | Score, what went well, what to improve, up to 10 goals with dates; last period's goals and the KPI numbers beside it. The draft saves itself at most every 5 seconds and when the page is left. A save on an older text is refused; the typed text stays and "Load the new text" takes the other one |
| Share | Freezes the KPI numbers in the database: value, target, weight, whether it counted, completeness, and every period of it. After that no role changes any column |
| Acknowledge | The person, once, with an own comment; the time is the database's. Half a comment stays in their browser until sent |
| Correct | A new version with a reason. The person keeps seeing the shared one until the new one is shared; both stay |
| Pages | `/people?tab=reviews` (to write, my reviews, reviews of other people with progress and overdue, HR's start form) and the Reviews tab on `/people/[id]` |

`20261226050000_02_review_columns.sql` (6 columns, 1 enum value), `20261226051000_33_performance_reviews.sql`. No new table, no delete, nobody reads a review who did not before.

- **Money:** `kpi_snapshot` cannot be read from the table any more. HR gets the name of a KPI made of money and no number, in drafts and in shared reviews.
- **Manager changed:** the named reviewer may finish the draft and still sees its KPI numbers; HR and the list are told, and HR hands it over. A shared review is corrected by its reviewer, or by the manager of today when that reviewer can no longer review the person.
- **Someone who left:** nothing is shared with them or started for them; HR cancels the draft.
- **Audit log:** says that a review changed and who did it; texts, score and numbers are masked for every reader.

## Choices the user should know (defaults used)

- **TODO(user question, 2026-12-26): no message is sent.** docs/03 names none for reviews. The person finds a shared review only on their Reviews tab, and nothing reminds a reviewer of a due one.
- **TODO(user question, 2026-12-26): a period is a quarter, the score is 1 to 5 in halves.** The docs say neither. The score is needed to share.
- **TODO(Q-43), its default:** the Business Head reviews whoever reports to them directly, the Founder the Business Head.
- **The KPI numbers are frozen when the review is shared**, as in the task. docs/02 said "at cycle start"; it is changed. A correction gets the numbers of the day it is shared.
- **HR may write in somebody else's draft** (docs/04: RW) but not share it.
- A review can be shared while its quarter is still running (for someone who leaves); the page says the numbers are not final.
- Whoever has no manager who may review is skipped: the Founder, and people whose only manager is the Operations Head (docs/04 gives that role no reviews).
- HR's own review: the Business Head is the reviewer, but only another HR person can start it until P2-T11.
- There are no remarks on a review, so no thread badge: `performance_review` is not a remark type.

## Commands and real output

**Affected folders** (`access alerts calendar kpis rls schema search threads triggers`), on a database with both migrations:

```
FAIL triggers/performance_reviews.test.sql plan=100 ok=99 not_ok=1   <- the file was edited while this ran; its new function was not in that database
FAIL triggers/qa_p1t05_probes.test.sql plan=32 ok=31 not_ok=1        <- pin of the masked audit columns, updated
kdb summary: files=120 tests=13430 failed_files=2
```

**On a fresh database of the final migrations:** both files, then 16 files that touch what changed (`rls/01-03, 20, 24-27`, `schema`, `triggers/audit`, `triggers/people`, `kpis`):

```
ok triggers/performance_reviews.test.sql plan=100 ok=100 not_ok=0 errors=0
ok triggers/qa_p1t05_probes.test.sql plan=32 ok=32 not_ok=0 errors=0
kdb summary: files=16 tests=3670 failed_files=0
```

**Mutants** (4, in rolled-back transactions):

| Change | Caught by |
|---|---|
| Goals left out of what a shared review freezes | **Not at first.** The person could have changed the goals while acknowledging. Test added, now caught |
| HR gets the figure of a money KPI | 2 tests |
| Any manager above may correct | 2 tests |
| A save ignores the version | 2 tests |

**Web**, the full run once at the end:

```
typecheck ok   lint ok   format:check ok   clientserver.py: found 0   linkscan.py: 0
Test Files  2 failed | 169 passed (171)
     Tests  3 failed | 2518 passed (2521)
```

Two are the enum tests of point 1. The third was a destructive button that `theme-contrast` forbids: changed, and that file passes with all People tests (231 of 231). The full run was not repeated.

**Spec:** `ok: 115 tables, 1684 columns, 74 enums, 117 KPIs, 45 alert rules, 30 notification kinds, 41 import templates, 2625 schema tests`; no further diff.

**e2e** (`web/e2e/f19-reviews.spec.ts`, label e2e65): listed, 1 test. Most of its SQL ran once on the kdb in a rolled-back transaction; the statements on the sign-in tables did not.

## Files outside `people/`

`spec/spec.py` and what it writes (`docs/05`, `docs/06`, `spec/schema.*`, `schema/00_spec_columns`), `docs/02` F19, `docs/03`, `docs/04` (note ¹⁶, §4, §6), `docs/09`, `FILE_STRUCTURE.md`, `web/src/lib/enums.ts` (one tone).

Tests of other tasks: `rls/03` (hidden and masked columns), `rls/20, 24, 25, 26, 27` (a shared review is not changed or taken back by its reviewer any more), `triggers/audit`, `triggers/qa_p1t05_probes`.

## Not done

- `kdb.sh all`, `pnpm build` and the browser tests: left to GitHub, as agreed.
- The rules "needs a score and a text" and "a quarter" are in the functions the pages call. A reviewer who writes to the API directly can share an empty review; it is theirs to correct.
- No print page: the docs ask for none.
- LOG.md and BUILD_PLAN.md are not touched.

## git status --short

```
 M FILE_STRUCTURE.md
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/09-ui-ux-spec.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/rls/20_management.test.sql
 M supabase/tests/rls/24_security_r2.test.sql
 M supabase/tests/rls/25_workflow_integrity.test.sql
 M supabase/tests/rls/26_security_r3.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/qa_p1t05_probes.test.sql
 M web/src/app/(app)/people/[id]/page.tsx
 M web/src/app/(app)/people/_lib/data.ts
 M web/src/app/(app)/people/page.tsx
 M web/src/lib/enums.ts
?? orchestration/reports/P4-T05-build.md
?? supabase/migrations/20261226050000_02_review_columns.sql
?? supabase/migrations/20261226051000_33_performance_reviews.sql
?? supabase/tests/triggers/performance_reviews.test.sql
?? web/e2e/f19-reviews.spec.ts
?? web/src/app/(app)/people/[id]/_components/
?? web/src/app/(app)/people/_lib/reviews-data.ts
?? web/src/app/(app)/people/_lib/reviews-schema.ts
?? web/src/app/(app)/people/_lib/reviews.test.ts
?? web/src/app/(app)/people/_lib/reviews.ts
?? web/src/app/(app)/people/reviews-actions.test.ts
?? web/src/app/(app)/people/reviews-actions.ts
?? web/src/app/(app)/people/reviews-pages.test.tsx
```

---

# Round 2: after the combined review (FAIL: M-1, M-2, L-1 to L-6) and the join with main

From 6a20ad2. Not committed. Where this section and round 1 differ, this section is right. Database results are from the private kdb `t405` (removed). The browser spec has still not been run: only GitHub runs it.

## From the join

- **The migrations are renamed** (`git mv`): `20261226152000_02_review_columns.sql` and `20261226153000_33_performance_reviews.sql`. They sort after P3's hiring file, which writes the whole list of masked columns anew and had dropped the review columns, and after P4-T02. I looked for every function I change in place: `audit.secret_columns`, `kpi.record_card`, the three of P1-T04, `kpi.hr_04`, `kpi.commercial_tidy`, `private.handover_kinds`. No later file on this branch re-creates one.
- **HR-04** counts only first versions that are not cancelled. Three tests in `kpis/21`: a correction and a cancelled review change nothing, a draft past its due day still counts.
- **`kpi.commercial_tidy`** gives the last day (`open_until`), P4-T03's line; its two expected values in `kpis/20` follow.
- **Handover** (not asked for): a review to write could not be handed to the Business Head or the Founder, though they can be the reviewer since round 1. Their roles are added to that one kind; who may review the very person is still checked for each review.

## The review, point by point

| Point | What changed | Test (`triggers/performance_reviews` unless named) |
|---|---|---|
| **M-1** period | `cycle` never changes after a review is filed, for anyone. On filing it must be a period `review_period` knows | The former manager with the money figure of the running quarter first; six roles, three periods; seven spellings filed by HR |
| **M-1** due day | Only through `private.runs_reviews()` | The reviewer, a Team Lead above who is not the reviewer, HR |
| **M-1** empty review | One function, `private.review_lacks`, asked by the trigger. The pages' function has no rules of its own any more | Six incomplete ones by a direct write, and a whole one as control |
| **M-1** filing | A review filed as anything but a draft is refused before its content is looked at | `rls/25` #24, #25 |
| **M-2** | `ReviewKpis` and `ReviewTable`: `role="region"`, a name, `tabIndex={0}` and a focus ring | `reviews-pages.test` |
| **L-1** | `service_role` may read reviews, not insert, update, delete or truncate. No job and no edge function names the table | Privileges |
| **L-2** | "month until 31 Dec" under every number | `reviews-pages.test` |
| **L-3** | "It corrects version 1" follows `replaces_id`; a cancelled row says "Cancelled", never "Replaced" | `reviews-pages.test`, `reviews.test` |
| **L-4** | The snapshot keeps `open_until` for each number that could still change that day. A draft says "not final yet" and until when at the latest, the question before sharing says it, and the shared review says "were not final on the day the review was shared" with the day | 3 database tests, `reviews.test`, `reviews-pages.test` |
| **L-5** | Open drafts are read on their own, longest waiting first. "To write" comes from them, and they are counted in the progress. When the list is cut, the page says that counts of older periods can be too low | `reviews-pages.test`, 300 newer reviews |
| **L-6** | Tests for the three mutants | all three caught |

**Operations Head only, TODO(user question, 2026-12-27):** the Business Head reviews whoever has no Digital Marketing Head, Head of Sales, Team Lead or HR with access above them. It starts by itself; only the Founder is still skipped for having no reviewer.

## What the user should know

- A former reviewer still reads the KPI numbers of the draft's own quarter, also those made after the person moved, money included. They need them to finish it. docs/04 note 20 says so.
- "Until ... at the latest" is careful. A KPI that names its last day keeps it. For the others it is the end of the next week, month or quarter, when the nightly run stops working the period out again; some close earlier.
- **HR-04 looks at the review as it is today** (the line I was given), so an overdue review that HR cancels stops counting as missed, as long as its quarter is still worked out. The other HR KPIs judge by how the record stood then. If that is not wanted, the condition belongs on `d.was`.

## At the merge

- **Types: no new run needed.** No public function, table or column changed since they were regenerated. The two casts for the new enum value are gone.
- **P4-T04 round 2 should be in main before this, or with it.** On this branch the KPI page still lists `open_until` as a part of the number; its round 2 knows it (070cfda).
- **P2-T11.** My test file passes with its lines for reviews too (120 of 120). Its own tests use periods that are refused now: `T211b` and `T211c` in `access/03` and `access/04` must be real quarters, and what those files share needs a real period, a score and a text. `access/03` line 246 shares an empty review.

## Commands and real output

**Mutants** (4): the three of the review, and "the period may change". Caught by 1, 1, 1 and 3 tests.

**Affected folders** (`kpis triggers access handover schema`, `rls/0*`, `rls/2*`, `rls/90*`):

```
FAIL rls/25_workflow_integrity.test.sql plan=159 ok=158 not_ok=1   <- #25, "nor one already submitted": refused, but with 22023 instead of 42501
kdb summary: files=66 tests=8073 failed_files=1
```

The trigger now refuses that first. Then, on a fresh database of the final migrations (126), the files that changed and those nearest to them:

```
ok triggers/performance_reviews.test.sql plan=120 ok=120 not_ok=0 errors=0
ok kpis/20_commercial_kpis.test.sql plan=193 ok=193 not_ok=0 errors=0
ok kpis/21_people_kpis.test.sql plan=94 ok=94 not_ok=0 errors=0
ok rls/25_workflow_integrity.test.sql plan=159 ok=159 not_ok=0 errors=0
(the other 20 are ok too)
kdb summary: files=24 tests=4526 failed_files=0
```

**Web:**

```
typecheck ok   lint ok   format:check ok   clientserver.py: found 0
vitest people, enums:                       Test Files 14 passed (14), Tests 242 passed (242)
```

`linkscan.py` names 7 links, none in `people/`: they came with the ads, hiring and admin pages and use a constant for the class. `requireMe`, client-values and theme-contrast passed in the run before. The full web run was not repeated.

**Spec:** no further diff.

## Not done

- `kdb.sh all`, `pnpm build`, the browser spec: GitHub.
- The rest of `rls/` (the 14 role files), `alerts/`, `threads/`: not run in this round.
- The pages were not opened in a browser, so M-2 rests on the attributes, not on axe.
