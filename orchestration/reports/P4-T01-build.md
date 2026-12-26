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

(Updated in round 3.) Everything goes in your own migration: P4-T02 uses 20261226150000 to 159999, P4-T03 uses 20261226140000 to 149999. Do not touch the engine or `registry_management`.

1. Write `kpi.<code>(p_from date, p_to date) returns setof kpi.result`; the name is the code in lower case with `_` for `-` (AM-07 is `kpi.am_07`). Use `stable` and `set search_path = public, pg_temp`. Both dates are included and `p_to` is never later than yesterday.
2. Add `kpi.registry_<area>()`, for example `registry_commercial` or `registry_delivery`, with one row per KPI: `code, snapshot, records, measures`. `kpi.registry()` finds it by name, so there is no shared list to edit.
   - `snapshot`: true if the KPI reads how things are now; its past periods are never worked out again.
   - `records`: record types as `public.can_see_record` names them.
3. End the migration with `revoke all on all functions in schema kpi from public, anon, authenticated, service_role;`. `03_access` fails if you forget.

**Two naming rules**, because two builders write into one schema:

- A helper starts with its area: `kpi.commercial_...`, `kpi.delivery_...`.
- Use `create function`, never `create or replace`. Two helpers with one name then fail, instead of one silently replacing the other.

**A code belongs to one area.** If two registries list the same code, the engine does not refuse it; only `01_engine` does, after both are merged.

**Judge a past period by how things stood then**, never by today's rows:

| For | Use |
|---|---|
| Records with a due date or time | `kpi.due_records(table, column, from, to, condition)`: the records whose due date was in force when it came, each as it stood then (`was`) and today (`now`) |
| Done in time | `kpi.kept(was, now, states, time column, by)`: true, false, or null when the time is missing |
| A count at the end of a period | `kpi.row_at(table, id, moment, today's row)` |
| Who led, which department, which role | `kpi.was(table, id, column, moment, today's value)` |

- **What you reach through a join is today's value too**: the unit of a project, the department of a task or of a person, somebody's working days. This task got it wrong twice (OPS-03, BH-04). Take each with `kpi.was(...)` at the moment you judge.
- **For a due time** (not a due day) pass `over_at + interval '1 microsecond'` to `kpi.kept`. Otherwise "exactly on time" counts as late.
- **For a unit**, use `kpi.unit_at(department, moment)` or `kpi.departments_in(unit, to)`, and give `to` to `kpi.units(code, to)` and `kpi.departments(unit code, to)`: departments can move.
- **For working hours of an earlier time**, use `work.add_working_hours_on(from, hours, weekdays)`.

Most functions are one query that builds an array of `kpi.fact` and calls `kpi.rollup(facts, how, tracked, subjects, keys)`:

- A fact is `row(num, den, missing, unit_ids, department_ids, person_ids, source_ids, split)::kpi.fact`.
- `how`: `pct`, `ratio`, `of` (count out of a population) or `sum`. For a median, return the `kpi.result` rows yourself; the last field is the breakdown.
- `tracked`: false when nothing of this kind existed by `p_to`.
- `subjects`: join with `||` from `kpi.company()`, `kpi.holders(role, from, to)`, `kpi.each_person(role, from, to)` (own records), `kpi.each_lead(from, to)` (each Team Lead over the departments they led), `kpi.units()`, `kpi.departments()`, `kpi.department(code)`, `kpi.overseers()`.
- `keys`: the fixed keys of the breakdown, `by:key` or `by:key:inr`. A fact adds to them with its `split`, for example `{"health:green": 1}`. TL-07, INF-05 and AI-03 need one.
- Write day bounds as `(select kpi.day_end(p_to))`, in brackets, so they are worked out once.

`01_engine` and `03_access` check every registered KPI, yours included. AM-07 must count `client_issues.earlier_rounds` once P2-T07 is merged. SAL-06 must not get a department or unit row, or an Operations Head with that grant reads revenue.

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

---

# Round 2 (2026-12-26)

After the combined review (FAIL: M-1 to M-5, L-1 to L-10). The two migrations were changed in place and a third was added. Where this section and round 1 differ, this section is right.

## What changed, point by point

| Point | What was done | Test |
|---|---|---|
| **M-1** OPS-04 | Due time, status and department as they stood at the end of the period | `04_later_changes` |
| **M-2** FND-07, BH-02, OPS-05 | The Team Lead, their role and whether the department was active, as of the due time; leaving by `exit_on`. OPS-05 counts a summary for `submitted_by` | All five rows of the review's table |
| **Same dependence elsewhere** | Found and fixed in: FND-02, BH-01, DMH-02 (project's unit and status), FND-05, DMH-05 (department, unit, owner), FND-06, BH-03, DMH-03, OPS-02 (a handoff nobody accepted could still be moved), BH-04 (cancelled, reopened or handed on later), BH-06, OPS-06, DMH-04 (contract cancelled later), DMH-06, OPS-03 (cancelled or reopened later), and who holds a role or heads a unit | `04_later_changes` |
| **L-1** | The date that counts is the first one still in force when it passed. A record counts once, for that date | Moved after, moved before, moved on the day up to midnight, moved twice |
| **M-3** | Trigger `work_milestones_accept`, back-fill from the audit log, and an **Accept** button on the project page | `triggers/milestone_acceptance`, 24 tests; `projects/actions.test.ts` |
| **M-4** | Money in rupees; "data incomplete" beside a value; "nothing due" and "could not be calculated" where there is none | `ScorecardTiles.test.tsx` |
| **M-5** | `public.can_see_kpi(code, scope_type, scope_id)` in the read rules of `kpi_measurements` and `kpi_targets` and in `kpi_measurement_records`; docs/04 | `03_access`, 14 roles |
| **breakdown** | `kpi_measurements.breakdown`, spec first; `kpi.result` carries it; filled for the seven KPIs | `02_management_kpis`, 14 tests |
| **L-2** | Someone who left or changed role in the period keeps their row, worked out to its end | `04_later_changes` |
| **L-3** | No working days: that escalation is missing input; BH-04 goes on | `04_later_changes` |
| **L-4** | A failed KPI leaves rows with `{"by": "status", "key": "not_calculated"}` for the role's people and the company | `01_engine` |
| **L-5** | The unit on the day of the review | `04_later_changes` |
| **L-6** | DMH-07 needs a live contract, as DMH-01 | `04_later_changes` |
| **L-7** | `kpi.compute` takes the lock of `compute_all` | `01_engine` checks that both hold the same single lock; two sessions at once were not run again |
| **L-8** | Not changed: P4-T04 should page the record list | none |
| **L-9** | Tests for a person's own working days, a cancelled project, and a role taken later | `04_later_changes` |
| **L-10** | `compute` and `compute_all` are no longer security definer | none needed |
| `kpi.runs` | One line in docs/07 §5 | none |

The history comes from `audit_log`, which keeps each row before every change. One index was added for it: `(table_name, record_id, at)`.

## The breakdown

A flat list, for example `[{"by": "health", "key": "red", "num": 1, "den": 6}]`. Fixed keys and numbers only; the writer refuses anything else, so it cannot hold a name. `unit: "inr"` marks paise. It is read by exactly the people who read the number.

| KPI | `by` |
|---|---|
| FND-01 | `health` (green, amber, red, not_set) |
| FND-03 | `health` (with not_reviewed), `escalations_open`, `issues_past_due` |
| FND-04 | `stage`, `stage_value` (paise), `proposals_sent`, `proposals_waiting`, `outcome` (won, lost), `lost_at` |
| BH-05 | `health`, `overdue_tasks` by the health of the brand |
| DMH-01 | `health`, `overdue_commitments` (overdue tasks of Agency departments on those brands) |
| OPS-03 | `age`, `severity` |
| OPS-04 | `status` |

## Milestones and P4-T08: what must be joined

I ran the P4-T08 migration (branch head 72abd7c) on top of mine: my 24 milestone tests and the KPI tests pass. Of its 118 tech tests, 117 pass; #71 (default defect hours) fails, I think because P4-T08's own settings seed was not loaded.

- **Same rule, same name.** `private.accepts_milestones(p_project_id)` exists in both with the same rule: the lead side or the brand's Account Manager, never the project's owner, the Business Head excepted. P4-T08 runs later and replaces it; my trigger then follows it.
- **Order.** My trigger's name sorts after `tech_milestones_flow`, so on AI and Tech projects P4-T08's steps and messages come first and mine writes the same values.
- **To join after both merge:** P4-T08's round 2 (not committed when I read it) also bars whoever handed the milestone in, or owned the project since (`accept_barred_ids`), on AI and Tech projects only. Take that check for every project. Until then an owner elsewhere can give the project away and then accept.
- **The page.** The Accept button shows on all projects except AI and Tech, whose milestones P4-T08 accepts on its own page. Until P4-T08 is merged those have no button. Both branches add the same lines to `projects/_lib/data.ts`.

## Decisions the user should know

1. **A past week is judged by how it stood then.** Cancelling a missed milestone, task, decision or escalation later does not remove the miss, and taking back an acceptance later does not remove the success. This goes one step further than the decision on due dates.
2. **Who accepts a milestone is now enforced on every project**, not only AI and Tech, and the same people take it back. Before, any project member could. An accepted milestone keeps its due day.
3. **HR sees no KPI in money**: FND-04, SAL-06, ADS-02 to ADS-05, with target and breakdown.
4. **Losses in FND-04** are counted from the audit log, because no column holds the day a deal was lost.

## For P4-T04

- HR opening the Founder's scorecard sees "data incomplete" on FND-04. It should say that it is not shown.
- `kpi_targets.target_value` for a KPI in money must be stored in paise, because it is compared with paise. The CSV import does not convert it.
- Page the record list (L-8).
- Remarks on the FND-04 tile are still readable by HR: a remark's rule knows the scorecard, not the KPI.

## Formulas after other merges

The round 1 table stands. DMH-06 already keeps a first round that was solved in time and reopened later; what is left for P2-T07 is to count the later rounds.

## Shared files touched

`spec/spec.py` and its generated files, `docs/04`, `docs/07`, `web/src/app/(app)/kpis/_components/*`, `web/src/app/(app)/projects/*`. `docs/04` note 9 follows notes 7 and 8, which are on other branches.

**Types must be regenerated**: `kpi_measurements.breakdown`, `public.can_see_kpi`.

## Commands run and real output

Private kdb `t401` only.

**Full suite**, once at the end, on a fresh `up` (all 118 files):

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=118 tests=12246 failed_files=1
```

That one is the known gap of the kdb stand-ins. Before it, on another fresh `up`, `kpis/*`, `rls/*`, `schema/*`, `triggers/audit*` and `triggers/milestone_acceptance`:

```
kdb summary: files=54 tests=9003 failed_files=0
```

| KPI and milestone files | Tests |
|---|---|
| `kpis/01_engine` | 64 |
| `kpis/02_management_kpis` | 141 (the 127 values of round 1 are unchanged, plus 14 breakdowns) |
| `kpis/03_access` | 37 |
| `kpis/04_later_changes` | 55 |
| `triggers/milestone_acceptance` | 24 |

**Mutants** (3, all caught, then restored and green again):

| Change | Caught by |
|---|---|
| Today's due date counts, not the one in force then | `04_later_changes`, 11 tests |
| Today's Team Lead owes the summary | `04_later_changes`, 3 tests |
| ADS-05 left out of the money rule | `03_access`, 2 tests |

**Running time of `compute_all`**: 258 ms on the seed; 6.5 s with 30,000 tasks, 30,000 reviews, 5,000 handoffs, 3,000 escalations and 120,000 date changes in the audit log. The limit is 10 minutes.

**Web**: typecheck, lint and format:check clean. Tests in `kpis`, `projects`, `tasks`, `components/home` and `lib/auth`:

```
 Test Files  15 passed (15)
      Tests  211 passed (211)
```

**Spec check**: `python spec/spec.py`, run twice, same files:

```
ok: 114 tables, 1608 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2537 schema tests
```

## Not done

- No browser test for the Accept button, and no e2e run. The page was not opened in a browser.
- L-8, see above.
- Nothing ran on the real stack, in CI or on staging.
- BUILD_PLAN.md and LOG.md are not touched. The review asks for a line on `kpi.runs` in LOG.md.

---

# Round 3 (2026-12-26)

After the re-check (FAIL on R-1 and R-2 only). The three migrations were changed in place.

| Point | What was done | Test that fails without it |
|---|---|---|
| **R-1** DMH-04 | Reads reports through `kpi.due_records`; compares `sent_at` with the due time that counts | `04_later_changes` 53, 55 |
| **R-2** OPS-03 | Department of the task, unit and department of the project, department of the person who raised it: all of that day | 56, 57, 58 |
| **R-2** BH-04 | The working days the person had when the escalation was raised | 59, 60 |
| **L-1** moved department | Units keep the departments they had at the end of the period; FND-05 on the day of the review | 61, 62, 63 |
| **L-2** emptied due time | An issue counts once, as the miss it was | 64 |
| **L-3** repairs by hand | The `updated_at` shortcut is gone from OPS-03 and OPS-04, so no sentence in docs/07 was needed | 2, 3, 4, 41 |
| **L-4** grant after the week | The code was right; the test is new | mutant 1 |
| **S-3** back-fill | A milestone added as already accepted keeps "Time not recorded" | `milestone_acceptance` 24 |
| **L-5** `/kpis` tile | Shows the days of the period; HR sees "not shown to you" on a money KPI | `ScorecardTiles.test.tsx`, `scorecard-data.test.ts` |
| **L-6** Accept on an old page | The form sends the status the person saw; the update asks for exactly that one | `projects/actions.test.ts` |
| FND-05 and Studio | Counts `reviews.kind = 'internal'` only, now that Studio is merged | 42, 61 |
| Corrections | One sentence in docs/02 F19 | none |
| "How to add a KPI" | The three additions, the ranges, and the new helpers | none |

To show that the tests bite, I ran them against the round 2 migrations: every test number above failed there. S-1 (remarks on the FND-04 tile) stays for P4-T04, and the join with P4-T08 is left as it is.

## Worth knowing

- **`work.add_working_hours` was changed**, a shared helper of P1-T02. Its loop moved to `work.add_working_hours_on`, which takes the weekdays; the old function looks them up and calls it, so there is one copy of the maths. Its own tests pass unchanged (85).
- **Accept works from the status that was shown**, not only from "submitted". No page can hand a milestone in yet, so asking for "submitted" would leave the button useless outside AI and Tech. Whether a planned milestone may be accepted at once is one of the open points of the join.
- `/kpis` asks `can_see_kpi` only for HR, and only for KPIs without a value, so the money rule is in one place, the database.
- `loadScorecard` now starts with `requireMe()`, so it was taken off the list of exceptions in `lib/auth/require-me.test.ts`.

**Types must be regenerated: no.** The new functions are in schemas `kpi` and `work`, which are not in the API.

**Shared files touched:** `docs/02`, `web/src/lib/auth/require-me.test.ts`, and the function `work.add_working_hours`.

## Commands run and real output

Private kdb `t401` only.

**Full suite**, once at the end, on a fresh `up` (121 files):

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=121 tests=12754 failed_files=1
```

That one is the known gap of the kdb stand-ins. Before it, on another fresh `up`, `kpis/*`, `rls/*`, `schema/*`, `helpers/*` and `triggers/milestone_acceptance`:

```
kdb summary: files=56 tests=9028 failed_files=0
```

KPI and milestone files: `01_engine` 66, `02_management_kpis` 141, `03_access` 37, `04_later_changes` 69, `milestone_acceptance` 25: 338 tests. The 127 values of round 1 are unchanged.

**Mutants** (2, both caught by `04_later_changes`): a grant given after the week counts for it (test 65); a report sent exactly at its due time and recorded late does not count (test 54).

**Running time of `compute_all`** with 30,000 tasks, 30,000 reviews, 5,000 handoffs, 3,000 escalations and 120,000 date changes: 11.0 s and 19.2 s in two runs on a busy PC (6.5 s in round 2). OPS-03 and OPS-04 now look at the history of every open record. The limit is 10 minutes.

**Web**: typecheck, lint and format:check clean; tests in `kpis`, `projects`, `tasks`, `components/home` and `lib/auth`:

```
 Test Files  15 passed (15)
      Tests  216 passed (216)
```

**Spec check**: `python spec/spec.py`, no diff:

```
ok: 114 tables, 1620 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2551 schema tests
```

## Not done

- No browser or e2e run; nothing ran on the real stack or on staging.
- "Of" KPIs still show "4", not "4 of 6" (P4-T04).
- BUILD_PLAN.md and LOG.md are not touched.

---

# Join with P4-T08 (2026-12-26)

On the merge 231c5c7. Where this section and the rounds above differ on milestones, this section is right.

| Point | What was done | Test |
|---|---|---|
| **1** `accepts_milestones` | P4-T08's version stays. Mine is gone, together with my trigger and my migration 20261226012000 (never on p1-foundation) | `tech`, `tech_approval` |
| **2** One set of rules | New migration `20261226091000_30b_milestone_steps.sql`: P4-T08's `tech_milestones_flow` for every project, so whoever handed a milestone in or owned the project since does not accept it anywhere. Two rules of mine are kept in it: the due day of an accepted milestone stays, and typing the time or the person is refused | `milestone_acceptance`, 37 tests on projects outside AI and Tech |
| **2** Old rows | `accept_barred_ids` from the audit log: who handed it in, the owner then and since, and who changed the owner while it waited. Acceptance times as in round 2 | the last 8 tests of the same file |
| **3** Texts, Accept button | P4-T08's texts. The page asks `tech_project_rights` and the barred list, on every project | `projects/[code]/page.test.tsx`, 5 tests |
| **4** Same steps everywhere | Handed in first, then accepted. Every project's page has P4-T08's step buttons, now worded "Hand in", "Accept", "Ask for changes" and so on, on both pages | the same, and `tech/pages.test.tsx` |
| **5** KPIs | See below | `kpis/*`, 316 tests |
| **6** Browser tests | F26: the developer hands the milestone in on `/projects/[code]`, sees no Accept, and the lead accepts it; the page is checked with axe and at 375 px. `f08-tasks` has no milestones, and `qa-p1t14-pages` opens a project without any: nothing to change there | not run here, only in CI |

P4-T08 had no back-fill to copy, so the one for the barred list is new. It writes what P4-T08's triggers would have written.

## KPIs on the merged tables

All KPI tests passed on the merged schema before I changed anything. Two formulas from my list were due now:

- **DMH-06** counts every round of an issue in the period it was due: the rounds before a reopening (`earlier_rounds`) and the running one. An issue that was due twice counts twice.
- **DMH-07** leaves out SOW lines that were taken off (`sow_items.archived_at`).

FND-04 needed no change: losses still come from the audit log. FND-05 has counted internal reviews only since round 3. AM-07 (P4-T02) must read `earlier_rounds` in the same way as DMH-06.

## Worth knowing

- **Only the Team Lead side or the Account Manager now changes a milestone's name, due day or how it is accepted**, or cancels it or marks it missed (only the Team Lead side). Before, on other projects, any member could. That comes with "the same steps".
- **Nobody can add a milestone on a project outside AI and Tech in the panel**, only by import. The Hand in button works on those that exist. `addMilestone` of P4-T08 would work there as it is; it needs a form on the page.
- **An old page:** the "status that was seen" of round 3 is gone with my action. The database refuses to accept a milestone that was sent back. It does accept one that was sent back and handed in again since.
- Migrations 20261226010000 and 011000 sort before P4-T08's. A database that already has P4-T08's needs `--include-all` for them. They do not touch anything of P4-T08's.

**Types must be regenerated: no.** No new column, and the new functions are not in the API.

## Commands run and real output

Private kdb `t401`, on a fresh `up` of the final tree: `kpis/*`, `rls/*`, `schema/*`, `triggers/milestone_acceptance`, `triggers/tech*`, `triggers/client_issues`, `triggers/audit*` and the tech alert rule:

```
kdb summary: files=58 tests=9383 failed_files=0
removed kdb-t401
```

**Mutants** (2, both caught): the milestone rules only for AI and Tech again (`milestone_acceptance`, 24 tests); reopened issues counted by their first due time only (`04_later_changes`, 3 tests).

**Web**: typecheck, lint and format:check clean; tests in `kpis`, `projects`, `tech`, `tasks`, `components/home`, `lib/auth` and `client-values`:

```
 Test Files  19 passed (19)
      Tests  299 passed (299)
```

**Spec check**: `python spec/spec.py`, no further diff (one column comment changed):

```
ok: 114 tables, 1655 columns, 74 enums, 117 KPIs, 45 alert rules, 30 notification kinds, 41 import templates, 2587 schema tests
```

## Not done

- No browser test was run here. `kdb.sh all` was not run, as agreed.
- `next_milestone_id` is still filled by nobody (OPS-01 looks for an open milestone itself).

