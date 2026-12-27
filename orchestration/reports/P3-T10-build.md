# P3-T10 build report, round 1 (competitors, weekly snapshots, recommendations, budget plans)

## What was done
Two new tabs on the brand page, **Competitors** and **Budget plan**, and one SQL job.

- **Competitors:** add, edit, archive and bring back, with the Meta page id and Google advertiser id (the address of the library page can be pasted). Each has links to the Meta Ad Library and the Google Ads Transparency Center, this week's counts and notes, and the 12 newest earlier weeks.
- **Weekly job** (Monday 06:00 IST): opens an empty snapshot for each competitor that is not archived, of brands that are not `churned`. It reads "Not counted yet", never 0. Running it twice adds nothing.
- **Recommendations:** open, accepted, done, rejected. Done and rejected ones move to a list of their own.
- **Budget plans:** one per brand and month. Shares make exactly 100%, each with a reason. Draft, then approval; any change makes the plan a draft again.

### Database (`20261226030000_31_competitors_budget.sql`)
No policy is added, changed or dropped. `private.column_guard_rules`, `private.schedule_kiganto_jobs` and the alert functions are not redefined. `private.archive_columns` (P2-T10) is re-created with a more general message only.

| Part | Rule |
|---|---|
| Columns and keys (spec first) | `competitors.archived_at`, `archived_by`; `budget_plans.approved_at`; one active competitor per name and brand; one snapshot per competitor and week |
| `set_competitor_archived` | The only way to archive or bring back (`can_edit_insight`). An archived competitor is not edited or counted |
| `save_competitor_snapshot` | This week's counts (`can_edit_competitor`), refused when they changed after the person was shown them. The job's empty row does not count as a change. The counts of past weeks stay frozen |
| `private.open_competitor_snapshots` | The job. Owner only |
| `private.budget_splits` | Checks the split and works out the paise: rounded down, the paise left over to the largest remainders. An amount that was sent is ignored |
| Plan rules, every writer | Month is the first day; a change of brand, month, total or split removes the approval |
| `approve_budget_plan` | The only way to approve, and only the version (`updated_at`) the approver was shown |

**No edge function.** SQL does the whole job, so `supabase/functions/competitors-snapshot` was not created.

**Where a later connector goes** (also in docs/08): a `sync-*` connector of P3-T01, which calls nothing without `LIVE_CALLS=1`, reads this week's rows whose `active_ads_meta` is empty and whose competitor has a `meta_page_id`, and fills only that column while it is still empty. A number a person typed is never replaced.

## Decisions
1. **docs/04 has no row for these tables and names no approver.** Used instead: the existing P1-T04 rules for writers, and the spec (`approved_by @dmh/am`) for approval.
   - Write: Business Head, the brand's Account Manager, and the Digital Marketing Head or a Team Lead who can open the brand.
   - Count: the same, and employees who can open the brand.
   - Approve: the brand's Account Manager, or the Digital Marketing Head who can open the brand.
2. **An Account Manager can approve a plan they wrote.** The spec names them as writer and as approver.
3. **The Business Head cannot approve and the Founder only reads**, until P2-T11. The approver rule is in one place, `public.can_approve_budget_plan`.
4. Until now an Account Manager or the Digital Marketing Head could write `approved_by` directly. That is now refused for everyone.
5. Counts can be corrected during their own week only. A missed week stays "Not counted": nobody can count last week's ads afterwards.
6. Remarks sit on the brand, anchored to the competitor, recommendation or plan, as P2-T07 does for issues, because these are not remark record types. "Go to" opens the right tab.
7. Nobody is notified that a plan waits for approval: docs/02 and docs/03 name no notification for it.

## Commands and real output
```
kdb.sh up t310     -> kdb kdb-t310 ready: 80 migrations
kdb.sh all t310    -> FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
                      not ok 10 - sign-out: the session's refresh tokens went with it
                      kdb summary: files=115 tests=12420 failed_files=1
python spec/spec.py -> ok: 114 tables, 1614 columns, ...; a second run changes nothing
pnpm typecheck     -> typecheck=0
pnpm lint          -> lint=0
pnpm format:check  -> format:check=0
pnpm test          -> Test Files 113 passed (113), Tests 1687 passed (1687)
pnpm build         -> build=0
```
The one failure is the known gap of the stand-in database.

**New pgTAP:** `triggers/competitors_budget.test.sql`, 193 tests. All 14 roles try: archive, count, add a recommendation, draft a plan, approve a plan. Adding and editing a competitor by all 14 roles was already in `rls/19_insight`.

**Failures on the way:** the first run failed in 5 files. The new file had its plan one too high. `rls/19_insight`, `24_security_r2`, `28_column_guards` and `qa_p1t04b_probes` used fixtures like `{"meta": 0.7}`, which the spec's form of `splits` does not allow; they now use a valid split. In `28_column_guards` and `qa_p1t04b_probes` the expected answers also changed: nobody writes `status`, `approved_by` or `approved_at` directly. One unit test of mine failed once because it left a required field empty.

**Mutants, 4 of 4 caught:** approval without the version check (4 failed), approval kept after a change (9), counts saved without the version check (2), shares below 100% accepted (1).

**Not run:** the browser tests (CI only). `web/e2e/f23-competitors-budget.spec.ts` (e2e59, 8 tests, axe and 375 px) is typechecked, linted and listed by Playwright, and its fixture and cleanup SQL ran in a rolled-back transaction. No page was opened in a browser. The database results come from the private stand-in database. The page's nested reads (competitors with their snapshots) have only run against mocks.

## Acceptance criteria
| Criterion | Evidence |
|---|---|
| F23 e2e | Written, not run |

## TODO(Q-xx)
None.

## Shared files touched
- **Brand page:** `[slug]/page.tsx` (two imports, two lines), its test, `_lib/brand.ts` (two tabs), its test, `_components/Filled.tsx` (new `useAnnounce`). New: `_lib/insight-form.ts`.
- **Remarks:** `components/threads/model.ts` (the `brand` case of `goToHref`) and its test. P3-T08 and P4-T08 edit other cases of the same function.
- **Spec and generated files;** the four pgTAP files above.
- **Outside the row's write paths:** docs/02 (F23 and the job table), docs/08, docs/09 (tab list), docs/11 (one line), `FILE_STRUCTURE.md` (the edge function removed), and the threads and brand files above.

## Needed at merge
- **Regenerate `web/src/types/database.ts`:** three columns, four public functions. Typecheck passes without it.
- P2-T07 also edits `[slug]/page.tsx`, in other lines, and adds files to the same `_components` folder.
- docs/11: P3-T01 and P4-T01 change the same place about scheduling jobs. Keep every line.
- The job schedules itself when the migration runs on staging or production. If `app.environment` was set later, run `select private.schedule_competitor_job();`.
- P3-T08, P3-T07 and P2-T02 also change some of the pinned rls files.

## Known limits
- "Go to" for a remark on a done recommendation or an archived competitor opens the right tab, but the list it is in starts closed.
- Formats, channels and posts a week of a past week can still be changed through the API by the snapshot writers, as before. The page does not offer it.
- `budget_plans` keeps only the current approval. Earlier ones are in the audit log.

## git status --short
```
 M FILE_STRUCTURE.md
 M docs/02-system-design-flows.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/08-integrations.md
 M docs/09-ui-ux-spec.md
 M docs/11-staging-setup.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/tests/rls/19_insight.test.sql
 M supabase/tests/rls/24_security_r2.test.sql
 M supabase/tests/rls/28_column_guards.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M web/src/app/(app)/brands/[slug]/page.test.tsx
 M web/src/app/(app)/brands/[slug]/page.tsx
 M web/src/app/(app)/brands/_components/Filled.tsx
 M web/src/app/(app)/brands/_lib/brand.test.ts
 M web/src/app/(app)/brands/_lib/brand.ts
 M web/src/components/threads/model.test.ts
 M web/src/components/threads/model.ts
?? orchestration/reports/P3-T10-build.md
?? supabase/migrations/20261226030000_31_competitors_budget.sql
?? supabase/tests/triggers/competitors_budget.test.sql
?? web/e2e/f23-competitors-budget.spec.ts
?? web/src/app/(app)/brands/[slug]/_components/
?? web/src/app/(app)/brands/_lib/insight-form.ts
```

---

# Round 2 (after the combined review, PASS with M-1, L-1 to L-4 and I-1)

The migration was changed in place; it is not merged. No policy changed.

| Point | Fix | Test |
|---|---|---|
| M-1, browser test | After "Load the new values" it waits for the stored total, after the save for "Saved." and the new total | The e2e file itself, not run |
| M-1, page | "Save" is off while the new values load, in every form that uses `Filled.tsx`: brand, health, contact, link, last day, competitor, counts, recommendation, plan. New shared button `SaveFilled` | `BrandEditForms.test.tsx` and `CompetitorsBudgetPages.test.tsx`: off while loading, on again with the new values |
| L-1 | `private.snapshot_week`: a signed-in person never moves a snapshot to another competitor, and changes nothing on one of an archived competitor | pgTAP: 4 roles refused on a past week, notes of an archived competitor refused |
| L-2 | Same trigger, every writer: an empty list, an empty item or a blank note is stored as nothing | pgTAP: written by hand, stored empty, the week's form then saves |
| L-3 | The form sends the Monday it shows. `save_competitor_snapshot` has a new argument `p_week` and refuses another week. The form then says that a new week has started, keeps what was typed, and loads the new week | pgTAP: week before, week after, another day, none. Unit tests for the action and the open form |
| L-4 | `Disclosure`: the line breaks inside a long word and is never wider than the page. Same for the text in a competitor's card and the panel's result line | e2e: a 65-letter name at 375 px with its forms open. Class test |
| I-1 | Unique index `competitors_name_once` on brand and `private.brand_name_key(name)`, for competitors that are not archived | pgTAP: capitals, blanks, a non-breaking blank and an invisible character inside; another brand may have the same name |

**I-1 in the spec:** the generator cannot write a key with a function in it, so the plain name key left `spec.py`, the rule is in the text of `competitors.name`, and the index is in the migration, as the check constraints are.

**L-3 detail:** with nothing counted in either week, the old and the new form had the same (empty) version, so "Load the new values" would have found nothing. The version now includes the week.

## Commands and real output
```
kdb.sh up t310     -> kdb kdb-t310 ready: 82 migrations
kdb.sh all t310    -> FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0   (#10, the known stand-in gap)
                      ok triggers/competitors_budget.test.sql plan=210 ok=210
                      ok triggers/brand_edit.test.sql plan=296 ok=296
                      kdb summary: files=117 tests=12628 failed_files=1
python spec/spec.py -> ok: 114 tables, 1622 columns, ...; a second run changes nothing
pnpm typecheck     -> typecheck=0
pnpm lint          -> lint=0 (no warnings)
pnpm format:check  -> format:check=0
pnpm test          -> Test Files 118 passed (118), Tests 1757 passed (1757)
```
Mutants, 2 of 2 caught: a snapshot can be moved to another competitor (4 failed), any week accepted (4 failed).

L-4 measured on a static copy of the markup in a browser at 375 px: 681 px wide before, 375 px after.

**On the way:** the new pgTAP file had its plan one too high. The two "off while loading" tests failed several times because of how they imitated the page refresh. The same wait also got stuck in a small case with none of our code, and the shared hook alone behaved correctly. The real path (load, then the new values are there) passed in a browser in P2-T10's CI run 51920292609.

**Not run:** the browser tests, and `pnpm build` (not asked for in this round).

## Needed
- **Regenerate the database types:** `save_competitor_snapshot` has the new argument `p_week`. Typecheck passes without it.

## Shared files touched in round 2
`brands/_components/Filled.tsx`, `BrandForms.tsx`, `BrandEditForms.tsx` and its test; `spec/spec.py` and its generated files.
