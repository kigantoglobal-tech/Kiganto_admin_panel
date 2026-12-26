# P4-T04 build report, round 1: KPI pages, targets and weights

Worktree `wt/p4-t04`, branch `p4-t04`, base 4ec4303. Not committed, nothing remote. Database results are from the private kdb `t404`, not the real stack. The browser spec `web/e2e/f19-kpis.spec.ts` is written, typechecked and linted, **not run**: only GitHub runs it. No page was opened in a browser.

## At the merge

1. **Types must be regenerated: yes.** Six new API functions. The code compiles before that: `kpiRpc` in `kpis/_components/scorecard-data.ts` casts, with a TODO.
2. **P4-T02 and P4-T03** need no change. Their KPIs show as soon as the engine measures them. Only the names of record types in `kpi.record_card` are a list: a type that is not in it (`campaign_creator`, `ad_creative`, `ad_campaign`, `creator`, `seo_site`, `seo_issue`, `social_account`, `candidate`, `requisition`, `leave_request`, `hr_request`, `performance_review`) is listed by its type, without a name or link.
3. **Pins changed**, so expect small conflicts: `threads/01_shape` (22 to 23 functions), `rls/90_perf` (md5 of `can_see_thread_record`), `rls/03_policy_shape_t04` (three threads policies), `rls/20_management` (see below).
4. Migration `20261226041000` changes 16 functions of earlier tasks **in place**, line by line, and stops if a line is not found. A later migration that re-creates one of them with its old text brings the FND-04 gap back; `threads/13_kpi_remarks` #20 then fails.

## What was built

| Part | What |
|---|---|
| `/kpis` | One scorecard at a time: own, or one from the picker (people, departments, units, company: only those the reader may open). Value ("4 of 6"), period with its dates, "still running", target, weight, change against the period before, on target or not, "Tracking only". Latest period or last finished one. "Not measured yet", "Data incomplete" with the reason, "Nothing due", "Could not be calculated", "Not shown to you" are told apart |
| `/kpis/<code>/<person, department, unit>/<id>`, `/kpis/<code>/company` | Formula, what each input means and who fills it (written by `spec/spec.py`), how the number splits, up to 12 periods as a line with a table beside it, records counted 25 at a time (links, and a count of those the reader may not open), who set what, remarks. Older `/kpis/<code>?thread=` links still open |
| `/kpis?tab=targets` | Targets per role, department, unit, company or person, from a day on, money in rupees; weights of a role's or department's list, saved together; start and stop counting |
| Remarks | The link of a KPI remark names the scorecard. HR no longer reads, starts, answers, counts or is told about remarks on a KPI made of money |
| Milestones | "Add a milestone" on `/projects/<code>` for whoever may change the project, with P4-T08's form and action (now one shared component) |

`F19 step 2` get-started links (`/kpis?tab=targets`, `?view=unit`, `?view=department`) work now.

## Database

`20261226040000_32_kpi_pages.sql`, `20261226041000_07d_kpi_remarks.sql`. No new table or column, no policy widened, no delete.

- **Who writes is unchanged** (`can_edit_kpi_scope`, `is_top`). New triggers add the rules, also for direct writes:
  - a target cannot start before the running period of its KPI, and one that already held in a finished period is not changed;
  - the period is the KPI's own cadence; whole paise; not NaN; at most two years ahead;
  - the weights of a list add up to 100 or are all empty;
  - a KPI counts only with a weight, a target and a baseline (docs/02 F19, spec);
  - nothing else of `kpi_definitions` is changed in the panel. Before, the Founder and the Business Head could change a formula through the API.
- **Old forms**: `set_kpi_target` and `set_kpi_weights` refuse when the stored values are not the ones the form was filled from.
- **A finished period keeps its weight and whether it counted.** These have no date of their own; the audit log says what they were at the end of the period.
- **The FND-04 gap**: `can_see_thread_record` now gets the KPI (`threads.anchor`) where it got the page. This reaches the remark, messages, participants, files, typing, badges, mentions, notifications, the digest and the "new task from a remark" check.

## Decisions the user should know

1. **No total score.** G-11 forbids adding unlike KPIs up, so a weight is shown but not multiplied. TODO(Q-18).
2. **Weights hold from the day they are saved**, not from a day one picks. Targets have a chosen day.
3. **A baseline is required** before a KPI can count. The spec and docs/02 say so.
4. **A target cannot be taken back**, only replaced by a new one from the running period on.
5. **Weights belong to a role's or a department's list**, not to one person: the spec keeps one weight per KPI. A Team Lead has two lists on their scorecard, each adding up to 100.
6. **Who set a target or weight** is shown to everyone who may read that KPI on that scorecard, the employee included.
7. "Data incomplete" says why in general and lists the inputs with who fills them. It cannot name the record that misses an entry: the engine does not store that.
8. The company's scorecard has no remarks: a KPI remark hangs on a person, a department or a unit.
9. A Team Lead's scorecard now shows the KPIs of their own department only. The thin page of P1-T10 showed those of every department.

Defaults used: **TODO(Q-18)** in the migration header and `verdictOf`: nothing is set, everything is tracking only.

## Files outside `kpis/`

- `spec/spec.py`: writes one more generated file, `web/src/app/(app)/kpis/_lib/kpi-inputs.generated.json`; no schema change. CI's diff check does not look into `web/`, so `kpis/_lib/inputs.test.ts` compares the file with `spec/*.json`.
- `web/src/components/data/KpiTile.tsx` (new), `components/threads/data.ts` (the composer asks with the KPI), `components/home/sections.tsx` (one line), `projects/[code]/page.tsx`, `tech/_components/AddMilestone.tsx` (new), `tech/projects/[code]/page.tsx`, `web/.prettierignore`.
- `docs/02` F19, `docs/03`, `docs/04`, `docs/09`, `FILE_STRUCTURE.md`.
- `rls/20_management.test.sql`: its fixtures wrote a monthly target for a weekly KPI and a lone weight of 1. Both are refused now, so they use the week, relative days, and a weight of 100. Who may write is checked as before.

## Commands and real output

**Database**, on a fresh `up` of the final tree (106 migrations): `kpis/*`, `threads/*`, `rls/*`, `schema/*`, `delivery/*`, `access/*`, `imports/*`, `search/*`, `notifications/*`, and from `triggers/` and `alerts/` the audit, milestone, handoff, person setup, engine shape and lifecycle files:

```
FAIL imports/brand_uploads.test.sql plan=44 ok=43 not_ok=1 errors=0
not ok 43 - D21: the helpers: definer with a fixed search_path, anon runs none; the scope itself only inside them; the message trigger is an invoker BEFORE INSERT OR UPDATE row trigger
kdb summary: files=86 tests=10543 failed_files=1
removed kdb-t404
```

**The one failure is not fixed.** The three triggers of `brand_members` it lists are all there, but in another order: the query (lines 630-631) has no `order by`, so the order is not fixed. Nothing of this task touches that table. I did not run the file on the base branch, so I cannot say whether it fails there too. It may fail in GitHub; an `order by 1` in the inner query settles it. The file belongs to P1-T24 and P2-T05, so I left it.

New files: `kpis/05_pages` 64 tests, `threads/13_kpi_remarks` 20 tests, both with all 14 roles.

**Mutants** (4, all caught, then restored and green again):

| Change | Caught by |
|---|---|
| A target of a finished period may be changed | `05_pages`, 5 tests |
| HR gets the figure of a hidden KPI | `05_pages`, 2 tests |
| An old form overwrites a newer target | `05_pages`, 5 tests |
| The badge of a whole scorecard counts money remarks for HR | `13_kpi_remarks`, 1 test |

**Time** on the seed after a real run (150 rows): the list of scorecards 59 ms, the Founder's scorecard 39 ms, the company's 19 KPIs 110 ms.

**Web:**

```
typecheck exit 0
lint exit 0
format exit 0
 Test Files  161 passed (161)
      Tests  2428 passed (2428)
```

`tools/linkscan.py`: 0.

**Spec check**: `python spec/spec.py`, no further diff:

```
ok: 115 tables, 1670 columns, 74 enums, 117 KPIs, 45 alert rules, 30 notification kinds, 41 import templates, 2610 schema tests
```

The SQL inside the e2e spec (fixtures, measurements, project, cleanup) was run once on the kdb in a rolled-back transaction.

## Not done

- `kdb.sh all`, `pnpm build` and the browser tests: left to GitHub, as agreed.
- The pages were not looked at in a browser, so the chart and the 375 px layout rest on the e2e spec.
- `kpi_targets.csv` still takes money in paise (`target_value` has no `_inr`).
- BUILD_PLAN.md and LOG.md are not touched.

## git status --short

```
 M FILE_STRUCTURE.md
 M docs/02-system-design-flows.md
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/09-ui-ux-spec.md
 M spec/spec.py
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/rls/20_management.test.sql
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/threads/01_shape.test.sql
 M web/.prettierignore
 D web/src/app/(app)/kpis/[code]/page.tsx
 M web/src/app/(app)/kpis/_components/ScorecardTiles.test.tsx
 M web/src/app/(app)/kpis/_components/ScorecardTiles.tsx
 M web/src/app/(app)/kpis/_components/scorecard-data.test.ts
 M web/src/app/(app)/kpis/_components/scorecard-data.ts
 M web/src/app/(app)/kpis/page.tsx
 M web/src/app/(app)/projects/[code]/page.test.tsx
 M web/src/app/(app)/projects/[code]/page.tsx
 M web/src/app/(app)/tech/projects/[code]/page.tsx
 M web/src/components/home/sections.tsx
 M web/src/components/threads/data.ts
?? orchestration/reports/P4-T04-build.md
?? supabase/migrations/20261226040000_32_kpi_pages.sql
?? supabase/migrations/20261226041000_07d_kpi_remarks.sql
?? supabase/tests/kpis/05_pages.test.sql
?? supabase/tests/threads/13_kpi_remarks.test.sql
?? web/e2e/f19-kpis.spec.ts
?? web/src/app/(app)/kpis/[code]/[[...scorecard]]/
?? web/src/app/(app)/kpis/_components/KpiForms.test.tsx
?? web/src/app/(app)/kpis/_components/KpiForms.tsx
?? web/src/app/(app)/kpis/_components/KpiSections.tsx
?? web/src/app/(app)/kpis/_components/KpiTrend.tsx
?? web/src/app/(app)/kpis/_components/ScorecardPicker.tsx
?? web/src/app/(app)/kpis/_components/TargetsTab.tsx
?? web/src/app/(app)/kpis/_components/targets-data.test.ts
?? web/src/app/(app)/kpis/_components/targets-data.ts
?? web/src/app/(app)/kpis/_lib/
?? web/src/app/(app)/kpis/actions.test.ts
?? web/src/app/(app)/kpis/actions.ts
?? web/src/app/(app)/kpis/pages.test.tsx
?? web/src/app/(app)/tech/_components/AddMilestone.tsx
?? web/src/components/data/KpiTile.tsx
```

---

# Round 2 (2026-12-26)

After the combined review (FAIL on M-1 and M-2 only). The two migrations were changed in place. Where this section and round 1 differ, this section is right.

| Point | What was done | Test that fails without it |
|---|---|---|
| **M-1** | The period is in the address: a tile of the last finished period leads to that period's number, target, split and records; "More records" and the way back keep it; the page offers both periods | `ScorecardTiles.test`, `pages.test`; F19 |
| **M-2** | The last entry of `past` has the target the number has, also right after it was saved | `05_pages` 56 (mutant 1) |
| **L-1** | What was measured for a person in the running or last finished period stays on the scorecard after a change of role, or of department for a Team Lead: source `earlier`, shown as "As Employee". HR gets no figure of a money KPI there either. Older ones open by their code | `05_pages` 13 to 18 (mutant 2) |
| **S-1** | The only target with a baseline of a KPI that counts is not moved to a later period, and its baseline not taken off | `05_pages`, the last 4 before the grants |
| **L-2** | Compared only with the period right before; the line has a gap where periods are missing | `model.test` |
| **L-3** | A comma only where it groups thousands: "4,5" is refused | `actions.test` |
| **L-4** | The Targets tab reads what counts and the weight as they are now, and the role's target of today (`role_target`, new in `kpi_scorecard`) | `05_pages` 57, `targets-data.test` |
| **L-5** | An open scorecard that is no choice is named in the picker; with none open it says "Choose one" | `pages.test` |
| **L-6** | "in paise" is left out of the engine's words, and of the meaning of an input | `model.test`, `pages.test` |
| **L-7** | The number stands right of a dot near the left edge | `KpiTrend.test` |
| **L-8** | Ratios show up to four decimals | `model.test` |
| **L-9** | An ad account leads to `/agency/ads/<id>` | `05_pages` |

Found on the way: a target of one period alone was not drawn, though the caption spoke of the dashed line. It is a short dash now, and the caption names the period (`KpiTrend.test`).

## From the formulas

- **`status:split_only`** (P4-T03): "Several numbers", with the parts side by side, one block for each platform or metric. On the tile the first number of up to three of them. No target, no "Nothing due", no comparison; what was left out is still said. A value with a `den` reads "930 against 465"; `reached_target` reads "1 of 2".
- **`status:still_open`** (P4-T02): I used this key. It is the name in P4-T02's uncommitted `20261226150000` (`kpi.commercial_tidy`), read on 26 Dec; if it changes there, `openUntil` in `kpis/_lib/model.ts` must follow. The tile and the page say "Can still change until <date>". The row does not hold the date, so it is the end of the next period of the KPI's cadence. That is what P4-T02 uses: the end of the next month, and for AM-04 the end of the next week.
- `left_out` (P4-T03) and `not_counted` (P4-T02) are added to the reason: "Left out: 2 no budget."

## Browser test

"Team Lead" instead of "Employee"; locators by text and by tile take only the visible copy; axe on the Targets tab runs where no button was pressed. New: from last week's tile to last week's number and back to the running one, with the target in the table. I read it to the end once more. It has **not run**.

**Types must be regenerated: yes.** `kpi_scorecard` returns one more column, `role_target`. The code compiles before that.

Files touched beside round 1's: `docs/02` F19 and `docs/09`, a few more lines. No footnote in docs/04 was needed.

## Commands and real output

Private kdb `t404`, on a fresh `up` of the final tree (110 migrations): `kpis/*`, `threads/*`, `rls/*`, `schema/*`:

```
kdb summary: files=65 tests=9291 failed_files=0
ok kpis/05_pages.test.sql plan=74 ok=74 not_ok=0 errors=0
ok threads/13_kpi_remarks.test.sql plan=20 ok=20 not_ok=0 errors=0
removed kdb-t404
```

Web: typecheck, lint and format:check exit 0. Tests of `kpis`, `projects`, `tech`, `components`, `lib/auth` and `client-values`:

```
 Test Files  55 passed (55)
      Tests  580 passed (580)
```

`linkscan.py`, `clientserver.py` and `clientconst.py`: 0. `python spec/spec.py`: no diff.

**Mutants** (2, both caught by `05_pages`): `past` with the stored target of the running period (1 test); the scorecard without the earlier role's KPIs (3 tests).

## Not done

- The browser test, `kdb.sh all` and `pnpm build` were not run here.
- `split_only` and `still_open` were tested on made-up rows, not together with the migrations of P4-T02 and P4-T03.
- `/agency/ads/<id>` is on p1-foundation, not on this branch yet, so the link was not followed.
