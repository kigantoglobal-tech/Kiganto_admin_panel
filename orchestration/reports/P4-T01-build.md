# P4-T01 build report, round 1

KPI engine and the 26 KPI functions of the Founder, Business Head, Digital Marketing Head and Operations Head. Database only. Worktree `wt/p4-t01`, branch `p4-t01`, base 56beece. Nothing committed.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261226010000_10_kpi_engine.sql` | Schema `kpi`, roll-up, writer, `kpi.compute()`, `kpi.compute_all()`, run log, record list, nightly job |
| `supabase/migrations/20261226011000_10_kpi_management.sql` | The 26 KPI functions and `kpi.registry_management()` |
| `supabase/tests/kpis/01_engine.test.sql` | 55 tests |
| `supabase/tests/kpis/02_management_kpis.test.sql` | 127 tests, all 26 KPIs |
| `supabase/tests/kpis/03_access.test.sql` | 28 tests, 14 roles |
| `docs/11-staging-setup.md` | One line (shared file): `select private.schedule_kpi_job();` in the "no cron jobs" case |
| `supabase/tests/rls/03_policy_shape_t04.test.sql` | Shared file: `kpi_measurements.source_record_ids` added to the pinned list of closed columns. P2-T02, P2-T07 and P3-T01 also edit this file, so expect a small merge conflict |

`spec/spec.py` is unchanged. **Types must be regenerated**: there is one new API function, `public.kpi_measurement_records(uuid)`.

## What was done

- **`kpi.compute(code, day)`** works out one KPI for the period of its cadence that holds the day (default yesterday, IST) and writes its rows. A second run updates the same rows in place. Only finished days count, so what is due today is not late yet.
- **`kpi.compute_all(day)`** runs every registered KPI for the current period and the one before it, for late entries. If a KPI fails, the others go on, its rows of that period are marked `data_complete = false`, and the error is kept in `kpi.runs`.
- **`kpi.rollup`** divides the sum by the sum. A record with a missing or stale input is left out of both sums and the row is incomplete. If nothing could be counted the numbers are null, never 0.
- **`kpi.write_rows`** is the only writer. It also fills `target_value` when a target is in force: the subject's own, else for a person the role's.
- **Nightly job** `kiganto-kpi-compute`, 19:30 UTC = 01:00 IST, scheduled by its own `private.schedule_kpi_job()`. `private.schedule_kiganto_jobs` is not redefined.

Three states a reader will see:

| Row | Meaning |
|---|---|
| value, complete | measured |
| `0/0`, no value, complete | nothing was due |
| incomplete, with or without a value | an input is missing or stale, or nothing of this kind had been recorded yet |

### Who gets a row

| KPIs | Rows |
|---|---|
| FND, BH | the company, and each holder of the role; FND-05 and BH-01 also per unit |
| DMH | the Agency unit, and each holder; DMH-05 also per department |
| OPS | the company, and each Operations Head over the units and departments they oversee; OPS-04 also per department |

The person rows are what the present `/kpis` page reads, and what a KPI remark hangs on.

## How to add a KPI (P4-T02, P4-T03)

Everything goes in your own migration. Do not touch the engine or `registry_management`.

1. Write `kpi.<code>(p_from date, p_to date) returns setof kpi.result`; the name is the code in lower case with `_` for `-` (AM-07 is `kpi.am_07`). Use `stable` and `set search_path = public, pg_temp`. Both dates are included and `p_to` is never later than yesterday.
2. Add `kpi.registry_<area>()`, for example `registry_commercial` or `registry_delivery`, with one row per KPI: `code, snapshot, records, measures`. `kpi.registry()` finds it by name, so there is no shared list to edit.
   - `snapshot`: true if the KPI reads how things are now and no history is kept.
   - `records`: record types as `public.can_see_record` names them.
3. End the migration with `revoke all on all functions in schema kpi from public, anon, authenticated, service_role;`. `03_access` fails if you forget.

Most functions are one query that builds an array of `kpi.fact` and calls `kpi.rollup(facts, how, tracked, subjects)`:

- `how`: `pct`, `ratio`, `of` (count out of a population) or `sum`. For a median, return the `kpi.result` rows yourself.
- `tracked`: false when nothing of this kind existed by `p_to`.
- `subjects`: join with `||` from `kpi.company()`, `kpi.holders(role, from, to)`, `kpi.each_person(role, from, to)` (own records, matched on `fact.person_ids`), `kpi.units()`, `kpi.departments()`, `kpi.overseers()`.
- Write day bounds as `(select kpi.day_end(p_to))`, in brackets. Without them the run on test volume took 16.8 s instead of 0.9 s.

`01_engine` and `03_access` check every registered KPI, yours included. AM-07 must count `client_issues.earlier_rounds` once P2-T07 is merged.

## KPIs that cannot be computed in full

**No number until something else is built.** The functions are done and tested on fixtures; on real data these show "incomplete":

| KPI | What is missing | Suggestion |
|---|---|---|
| FND-02, BH-01, DMH-02 | No trigger sets `milestones.accepted_at` when a milestone is accepted, though the spec says the system does. An accepted milestone cannot be judged | A small trigger that stamps it, as `handoffs` has. This is the most useful fix: three KPIs depend on it |
| BH-06 | Nothing creates a task with `source = 'decision'` | A "create task" action on a decided decision (docs/02 F22) |
| OPS-06 | Nothing creates a task with `source = 'improvement'` | A choice on the task form |
| DMH-04, DMH-07 | Nothing writes `client_reports` yet | Comes with the reports task in P3 |
| DMH-06 | `client_issues.due_at` is empty on p1-foundation | P2-T07 fills it |

**Main number only.** The formula asks for a split and `kpi_measurements` holds one number per subject. The row holds the number below; unlike numbers were not added together.

| KPI | Held | Not held |
|---|---|---|
| FND-01 | green out of active projects | amber and red apart |
| FND-03, BH-05 | green out of active client brands (the same number) | amber and red apart; open escalations and issues past due (FND-03); overdue tasks per brand (BH-05) |
| DMH-01 | green out of active Agency brands | amber and red apart; overdue commitments |
| FND-04 | total expected monthly value of open deals | split by stage, proposals waiting, wins and losses |
| OPS-03 | open blockers | age bands and severity |
| OPS-04 | tasks past due, per department | split by reason. The trend is the row of the period before |

Suggestion: one column `breakdown jsonb` on `kpi_measurements`, spec first. I did not add it.

## Formulas to change after other merges

| Merge | KPI | Change |
|---|---|---|
| P2-T07 client issues | DMH-06 | Reopening an issue clears `resolved_at` and moves the first round to `earlier_rounds`: count those rounds too. Also a question: `due_at` is the time to **answer**, but the formula measures **resolving** by it |
| P2-T07 | AM-07 (P4-T02) | Count `earlier_rounds` |
| P2-T02 sales | DMH-07 | Leave out SOW lines with `archived_at` |
| P2-T02 | FND-04 | Wins and losses can be counted from `opportunity_stage_history`, once there is a place for them |
| P3-T08 Studio | FND-05 | Count `reviews.kind = 'internal'` only |
| P3-T01, P3-T07, P2-T10 | none | |

## Access

- **Who reads a measurement is unchanged** (`can_see_kpi_scope`), checked for 14 roles and 9 kinds of subject.
- **`source_record_ids` was readable by anyone who could read the row**, for example HR, who reads all KPIs but not the work behind them. It held only ids, not content. It is now closed to everyone signed in. `public.kpi_measurement_records(id)` returns the records the caller may open, using `public.can_see_record`. The tests compare it, role by role, with what the tables' own policies show.
- Consequence for P4-T04: name the columns; `select *` on `kpi_measurements` is refused. The present page already names them.
- Nobody signed in can insert, update, delete, compute, schedule or read the run log. `service_role` cannot run the engine either.

## Decisions the user should know

1. **HR can read the pipeline total.** docs/04 gives HR every KPI, and FND-04 is a sum of money, while HR has no access to sales. I left docs/04 as it is. Say so if HR should not see it.
2. **A health colour older than 8 days is not counted** and makes the row incomplete (docs/02 F7, "not reviewed").
3. **Snapshots.** FND-01, FND-03, FND-04, BH-05, DMH-01, DMH-07 and OPS-01 read how things are now, and the panel keeps no history of that. Past periods of these are never recalculated.
4. **A review cycle is a calendar quarter**, from the example `2027-Q1` in the spec. This matters for HR-04, AM-06 and TAL-02.
5. **A declined handoff counts as due and not accepted.** The handoff SLA in OPS-02 is its due date.
6. **An escalation has 4 working hours** (`settings.remark_default_reply_by`), and BH-04 expects it to be resolved in that time, which is strict.
7. **Active brands** are active or on notice, as billing counts them. **Active projects** are planning, build, UAT, live or active.
8. BH-02 and FND-07 give the same number: the form does not submit an incomplete summary, so submitted is complete.
9. OPS-01 accepts any open milestone as the "next milestone", because nothing fills `projects.next_milestone_id`.
10. **`kpi.runs` is a new internal table that is not in the spec.** The audit log refuses such rows and `sync_runs` needs an outside provider. It is owner only, with row level security and refusing policies. Nobody is told when a KPI fails; an alert rule would be a follow-up.

For P4-T04: today's tile shows "data incomplete" for every empty value, also when nothing was due. It should tell the two apart by `data_complete`.

## TODO(Q-xx) defaults used

- **Q-18**: every KPI is measured, active or not; nothing is scored and no weight is read.
- **Q-14**: internal brands are left out of FND-03, FND-04, BH-05, DMH-01, DMH-04, DMH-06 and DMH-07. Their milestones, tasks, handoffs and blockers count.

## Commands run and real output

All database results are from the private kdb `t401`, not the real stack.

**Full suite**, once, on a fresh `up` (all 116 files):

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
FAIL rls/03_policy_shape_t04.test.sql plan=42 ok=41 not_ok=1 errors=0
not ok 28 - hidden columns: exactly these 35 are not selectable by authenticated (projects.value added by P1-T14 round 2)
kdb summary: files=116 tests=12134 failed_files=2
```

- `session_check` #10 is the known gap of the kdb stand-ins.
- `03_policy_shape_t04` #28 pins the list of closed columns. It was a real effect of my change: `source_record_ids` is now closed. I added it to the list (35 to 36).

The full suite was **not** run again after that edit. I ran the changed file and the related ones on a second fresh `up`:

```
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok rls/20_management.test.sql plan=30 ok=30 not_ok=0 errors=0
ok rls/24_security_r2.test.sql plan=115 ok=115 not_ok=0 errors=0
ok delivery/01_cron.test.sql plan=36 ok=36 not_ok=0 errors=0
ok kpis/01_engine.test.sql plan=55 ok=55 not_ok=0 errors=0
ok kpis/02_management_kpis.test.sql plan=127 ok=127 not_ok=0 errors=0
ok kpis/03_access.test.sql plan=28 ok=28 not_ok=0 errors=0
kdb summary: files=9 tests=484 failed_files=0
removed kdb-t401
```

**Running time of `compute_all`** (26 KPIs, 150 rows, no failures):

| Data | Time |
|---|---|
| The seed | 207 ms |
| Seed plus 30,000 tasks, 30,000 reviews, 5,000 handoffs, 3,000 escalations (rolled back) | 916 ms |

The limit in docs/07 is 10 minutes, for all 117 KPIs.

**Mutants** (4, one line each; all caught, then restored and green again):

| Change | Caught by |
|---|---|
| `kpi_measurement_records` without `can_see_record` | `03_access`, 5 tests |
| A record with a missing input is counted | `02_management_kpis`, 25 tests |
| Snapshots of past periods are recalculated | `01_engine`, 2 tests |
| Internal brands counted in brand health | `02_management_kpis`, 4 tests |

**Spec check**: `python spec/spec.py`, no diff in the generated files:

```
ok: 114 tables, 1607 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2536 schema tests
```

Web lint, typecheck and unit tests were not run: no web file changed.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Each KPI has a test: known seed gives a known value | `02_management_kpis`, 26 KPIs, values worked out in the comments |
| Missing input gives `data_complete = false` | Same file. In FND-05, DMH-04, DMH-05 and OPS-01 a stored record always has its input, so the missing case tested is "nothing recorded yet" |
| Re-run is safe | `01_engine`: same ids and numbers after a second run, for one KPI and for all |
| Permissions for 14 roles | `03_access` |

## Not done

- No web change, no type regeneration, no run on the real stack or in CI.
- The nightly job was only scheduled inside a rolled-back test; it has not run on staging.
- BUILD_PLAN.md and LOG.md are not touched.
