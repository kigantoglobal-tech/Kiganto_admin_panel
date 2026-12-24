# P1-T26 security review (first review): the Account Manager sees the work on their brands

Reviewer: security. Worktree `admin_panel-p1-t26`, branch p1-t26, head ffa3678 (PR #28). Nothing committed, nothing remote, no `.env*` file read, the shared stack was not touched. All database results come from my own private `kdb-t26s` (fresh `up` of ffa3678, 68 migrations), which has been removed (`removed kdb-t26s`).

What I judged: `supabase/migrations/20261224640000_26_brand_work_lines.sql`, `supabase/tests/rls/44_brand_work_lines.test.sql`, `web/src/app/(app)/brands/**`, `web/e2e/f-brand-work.spec.ts`, against the user's decision ("brand lines only"), docs/04 §3 note 5 and the §6 row. The P1-T25 merge content was not reviewed.

## Verdict

No High and no Medium findings. Three Low and two Info findings. The function does what the decision says: only the brand's AM, the Founder and the Business Head can call it. It returns only person, day, status, line id, task (when readable) and hours. It never returns update text, times, ids or other brands' lines. No policy on `daily_updates` or `daily_update_items` was widened.

## 1. `public.brand_work_lines(uuid, date, date)`

| Check | Result | Evidence |
|---|---|---|
| Definer, stable, `search_path = public, pg_temp` | yes | test 44 #1; `helpers/00_search_path` passes |
| Owner | `postgres` | probe P1 |
| Who may execute | `{postgres=X, authenticated=X, service_role=X}`; anon **f**, PUBLIC **f** | probe P1. Called as role `anon`: 42501 (probe P2). The `revoke ... from public, anon` runs after `create`, so Supabase's default anon grant is removed |
| Not signed in, or a signed-in non-person | 42501 | test 44 (`run_as(null)`); `current_person_id()` is null, so `is_top()` and `manages_brand()` are false |
| Caller passes a brand they don't manage | 42501 | test 44: another AM on Harish's brand, Harish on Mira's b3. The access check is `is_top() or manages_brand(p_brand_id)`, both keyed on `current_person_id()` from the JWT, never on an argument |
| Nonexistent brand | 42501, the same message as "not yours" | probe P4. It can't be used to test whether a brand exists |
| AM role taken away but still `brands.account_manager_id` | 42501 | probe P6 (`manages_brand` requires role account_manager) |
| Exited AM, or status active with `exit_on` passed | 42501 | test 44 #41; probe P7b (`auth_hooks.person_has_access` in `current_person_id`) |
| AM on notice | still served (12 rows) | probe P7. Correct: still employed |
| Head of Sales, Team Lead, Employee, every other role | 42501 | test 44 14-role matrix plus the HoS-on-b5 and TL-on-b1 cases |
| Range limit | more than 31 days: 22023; from after to: 22023; days after today dropped | test 44 |
| Huge or odd ranges | `-infinity`/`infinity` in any combination: `22008 cannot subtract infinite dates` before any row is read. `4713-11-24 BC .. +26`: 0 rows. 31 days on b1: 14.8 ms | probes P3, P11. The cost is at most 31 x (members + people who logged lines), with one `daily_update_owed` per cell and one `can_see_task` per line. Not a DoS lever |
| Drafts | lines only where `du.submitted_at is not null`; a day with only a draft reads `missing`, its line is not shown | test 44 #9, #13; the builder's mutant M2 |
| Text columns | no output column carries text. The body names none of completed, in_progress, pending, blocker, no_blocker, next_step, dept_fields or is_late. No returned value holds the fixture text | test 44 #3, #4, #12 |
| Other brands' hours, and lines with no brand | excluded (`i.brand_id = p_brand_id`) | test 44 #7, #10, #11; my mutant D |
| Task title or key on a task the AM can't read | `task_id`, `task_key`, `task_title` are null and `task_hidden = true`. `can_see_task` runs inside the definer but keys on the JWT person, so it answers for the caller | test 44 #9; my mutant B, the builder's M3 |
| Can `line_id` reach anything? | no. `daily_update_item` isn't a thread record type (`threads.record_types()` = brand, task, ..., daily_update, department_summary). The `daily_update_items` select policy is unchanged (AM: 0 rows) | probe P8; test 44 #36 |

### Inference through the status values

- **Did a non-member submit on a day?** Not revealed. For a day off the brand with no line for the brand, `not_on_brand` comes before the `sent` check (test 44 #18; my mutant A). The only way to learn a non-member submitted is a submitted line they logged to this brand, and that line is the AM's to see.
- **Another brand's work through a shared task.** `can_log_daily_item` lets a person on two brands log a line to brand X on a task of brand Y. The AM of X then sees the X line's hours, but the task stays hidden unless they can read it. A line logged to Y on an X task is not shown at all. Only X-attributed hours leave the function, which fits the decision.
- **The hidden-task placeholder** shows that a line exists, its hours and its `line_id`, and nothing about the task. docs/04 note 5 accepts this explicitly ("A line on a task the AM cannot read shows without the task").
- **Leave versus holiday:** see L-1.
- **Lateness or submission time:** see L-2.

## 2. Findings

**L-1 (Low): leave can be inferred from `not_due` on a working day.** `not_due` collapses day off, holiday, approved leave, before joining, after exit, `daily_update_required` off and current `on_leave`, as the decision asks. But authenticated callers can already read `people.working_days`, `employment_status`, `joined_on`, `exit_on` and `daily_update_required` (probe P9: all `t`), and holidays are company-wide. So for a member, "a working day, not a holiday, `not_due`" implies approved leave on that day. Only the fact of absence leaks, never the leave type or reason. docs/04 gives the AM "Leave: O". This residual comes with the decision itself; the only alternatives are labelling the day `missing` (false, G-10) or hiding the day. **Ask:** the coordinator should tell the user in one line that "No update due" on a working day lets the AM tell the person was away. No code change unless the user objects.

**L-2 (Low): lateness can be inferred for today by asking at the right time.** Before the cut-off an unsubmitted day today reads `due`; after it, `missing`; later, `submitted`. An AM who checks just after 19:00 and again later learns the update was late, and polling brackets the submission time. Again inherent to showing "submitted or not" live. `submitted_at` and `is_late` are never returned, so the explicit ban is respected. Accept and mention to the user together with L-1.

**L-3 (Low, correctness more than security): `c.es = 'on_leave'` applies the person's current status to every past day.** For someone on long leave now, earlier unsubmitted working days read `not_due` instead of `missing`, which hides real missing days (G-10). It also turns "currently on leave" into a visible pattern, but `employment_status` is directly readable anyway (P9), so nothing new leaks. `public.daily_update_board` (P1-T15, merged) has the same convention, so this is consistent with existing code. Suggest a follow-up: use approved leave only (`daily_update_owed` already covers it), or bound `on_leave` by dates when HR has them. Not blocking.

**I-1 (Info): argument checks run before the access check.** A caller without access gets 22023 for bad arguments and 42501 otherwise. The outcome doesn't depend on any data, so it isn't an oracle.

**I-2 (Info): one test guards `not_on_brand`.** My mutant A (drop the `not_on_brand` branch) was killed only by test 44 #18, the past-member Sales executive. That's enough, but a second case would make the "non-member's submission is not revealed" rule sturdier: someone never on the brand, who submitted an update with no line for it, should not appear at all. Optional.

## 3. Web

- `BrandWork` renders only for founder, business_head and account_manager (`showsBrandWork`) and returns null for everyone else before any RPC (convenience; the database decides, G-04).
- `loadBrandWork` maps 42501 to the no-access panel. Any other error shows the error state, with no message leaked.
- Reads use `createClient()` from `@/lib/supabase/server`, as the signed-in user. The members, tasks and task_events reads go through their unchanged RLS.
- `grep service_role|SERVICE_ROLE` under `web/src/app/(app)/brands`: none (G-05). No `dangerouslySetInnerHTML`.
- `web/e2e/f-brand-work.spec.ts` follows the existing e2e pattern: the publishable key, sign-up of `@kigantoglobal.test` accounts, and fixtures through `localSql` refused off a local database (`requireLocalSupabaseUrl`, `isLocalDatabase`). No service key. It asserts the update text and the no-brand 3 h line are absent, and that the observer AM gets no-access. Not run locally (speed rule 1; CI gates it).
- `pnpm exec vitest run "src/app/(app)/brands"`: `Test Files 2 passed (2); Tests 36 passed (36)`. I did not rerun typecheck, lint or build; the build report has them.

## 4. Commands and real output

Fresh `up` of ffa3678:
```
kdb kdb-t26s ready: 68 migrations from C:/Users/ADMIN/Downloads/admin_panel-p1-t26
```

`kdb.sh all t26s` (timeout 2400 s), results from kdb:
```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=105 tests=11502 failed_files=1
ok helpers/00_search_path.test.sql plan=9 ok=9 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=35 ok=35 not_ok=0 errors=0
ok rls/02_policy_shape.test.sql plan=16 ok=16 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok rls/15_work.test.sql plan=78 ok=78 not_ok=0 errors=0
ok rls/37_role_account_manager.test.sql plan=316 ok=316 not_ok=0 errors=0
ok rls/44_brand_work_lines.test.sql plan=41 ok=41 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2507 ok=2507 not_ok=0 errors=0
```
The one failure is the known stand-in gap `auth/session_check.test.sql` #10. All 104 other files pass.

Probes (one rolled-back transaction, `scratchpad/t26s-probe.sql`), key lines:
```
P1  {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres} | postgres | anon f | public f
P2  anon -> 42501
P3  ERR 22008 cannot subtract infinite dates   (x3: -inf..inf, -inf..-inf, inf..inf);  4713 BC range: 0
P4  nonexistent brand: ERR 42501 Only the brand's Account Manager, the Founder and the Business Head ...
P5  employee, bad args: ERR 22023
P6  AM role changed to employee, still account_manager_id: ERR 42501
P7  AM on notice: 12 rows;  P7b active but exit_on yesterday: ERR 42501
P8  record_types: {brand,task,opportunity,invoice,ad_account,content_item,studio_item,project,meeting,person,kpi,alert,page,daily_update,department_summary}
P9  authenticated SELECT on people.employment_status/joined_on/exit_on/daily_update_required/working_days: t
P11 31 days on b1 as AM: 93 rows, 14.834 ms
```

Mutants (4, one line each; each applied to kdb, tests 44 and 01_grants run, then the migration was re-applied):
```
== A_no_not_on_brand   (drop "when not c.member then 'not_on_brand'")
FAIL rls/44 ok=40 not_ok=1   not ok 18 - Sales executive (past member): ... not_on_brand, never missing          KILLED
== B_hidden_key        (case when v.seen then t.key end -> t.key)
FAIL rls/44 ok=39 not_ok=2   not ok 7, not ok 9 - a line on a task the AM cannot read: ... no task id, key or title KILLED
== C_anon_exec         (grant execute ... to authenticated, service_role, anon)
FAIL rls/44 ok=40 not_ok=1   not ok 2;  FAIL rls/01_grants ok=34 not_ok=1  not ok 4 - anon: cannot execute ...    KILLED
== D_nobrand_lines     (where (i.brand_id = p_brand_id or i.brand_id is null))
FAIL rls/44 ok=37 not_ok=4   not ok 7, 10, 11                                                                       KILLED
== restored original
kdb summary: files=1 tests=41 failed_files=0
```

Teardown: `removed kdb-t26s`.

## 5. For the coordinator

- No blocker.
- L-1 and L-2 are residuals of the decision itself; tell the user in one line. L-3 and I-2 are optional follow-ups.
- Not run: local e2e (speed rule 1), web typecheck, lint and build (in the build report).

PASS
