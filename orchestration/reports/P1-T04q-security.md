# P1-T04q security review (round 1)

Reviewer: security-reviewer. Branch `p1-t04q`, head `373c3f0` (draft PR #18), migration `20261223190000_02d_rls_perf.sql`. The scope is security only; QA follows. Nothing was edited or committed except this report.

Where each result came from:
- I ran everything on my own kdb, `kdb-t4qs`, which has since been taken down.
- First it was built from the head worktree, for the full suite.
- Then it was rebuilt from a composed tree: `git archive p1-foundation` (e5ab6a5, with P1-T12 and P1-T13), plus 02d and 02d's `90_perf.test.sql`. That tree gave the composition, parity, leak and mutant results.
- I did not use the shared stack. No e2e.

## Verdict

**No High or Medium findings.** The rewrite gives the same access as before on a second, independent edge fixture, and it opens nothing new.

There are three Low findings:
- a test gap that let one of my mutants survive;
- a drift risk in the hand-written copies of the reach rules;
- a composition pin that must be updated at merge.

There are also three Info items.

## 1. Parity on a different fixture (focus 1)

**Method.** My own fixture, `scratchpad/t4qs/fixture.sql`, ran on the composed database in one rolled-back transaction. Each new form was compared with the old form in the same database:

| Part | New form | Old form |
|---|---|---|
| (a) parent predicate | `id in (select private.visible_X())`, as the user under RLS | `can_see_X(id)` |
| (b) child rows | rows of all 21 child tables under the new policies | the old policy text, evaluated row by row |
| (c) readers | `threads.record_readers` | P1-T09's `person_sees` loop |
| (d) badges | `thread_badges_for` | P1-T09's function, copied verbatim from 07_threads into `pg_temp` |
| (e) set check | `readable_record_ids` (with a null, a duplicate and a missing id) | `can_read_record_content` id by id |

The rows in (a) cover every brand, task, project and opportunity, plus a missing id.

**Fixture.** There are 41 signed-in users: the 14 seed users, linked, and 27 edge people. Every edge below is different from those in 90_perf:

- **Bans and exits:**
  - a ban that has expired (`banned_until` yesterday), who must count;
  - a TL whose `exit_on` is in 3 days, so they still have access, and who leads a department.
- **Grants with a time limit:**
  - a brand grant that expired an hour ago;
  - a brand grant that expires tomorrow;
  - a department grant that expired a minute ago;
  - a live unit grant;
  - a project grant that expired;
  - a live project grant held by Talent (not a project role).
- **Delegations:**
  - one that does not cover approvals;
  - one from the unit head (the DMH) that covers approvals;
  - one that starts tomorrow;
  - one from a department's TL that ends today.
- **Brand membership:**
  - a membership that ended yesterday;
  - a membership that ends tomorrow;
  - an AM who is an observer on another brand.
- **Contracts:**
  - a live contract service (social media on B3);
  - an `ended` contract;
  - a service that ended yesterday;
  - a `paused` contract.
- **Projects:**
  - one owned by Finance (no project role);
  - one owned by the Portal Admin;
  - one with Talent as a member.
- **Manager lines:**
  - a two-person manager cycle;
  - an 8-person chain, with the top person 7 levels above the assignee.
- **Other people:**
  - a second HR person, for person records (the HR-private rule);
  - a second Portal Admin with no department and no manager, who reviews a task.
- **"No unit":** `people.unit_id` is NOT NULL in the spec, so nobody can have no unit. The no-department cases (a TL with no department, the Portal Admin) stand in for it.
- **Remarks:**
  - on every task, brand, project, opportunity and person, and on every page;
  - an escalation and an overdue question, so that every badge column varies.

**Result. Every comparison came out at 0 differences:**

```
== other select policies on the 21 child tables (expect one each)   (0 rows)
== users                     users 41, with_access 41
== (a) parent predicate      differ 0 | distinct_sets 27
== (b) child rows            differ 0 | nonempty 58 | pairs 861
== (e) readable_record_ids   differ 0 | distinct_sets 27
== (d) badges new vs P1-T09  differ 0 | distinct_outputs 33 | chars 252027
== (c) readers set vs loop   recs 125 | differ 0 | distinct_lists 53 | readers 680
```

**Edge spot checks.** I checked 20 named cases with both forms, the set form and the loop (`scratchpad/t4qs/spot_tail.sql`). They agree on all 20, including these:
- the expired ban reads;
- the person 7 levels up does not, and the person 6 levels up does;
- the manager cycle reads;
- the Finance owner, Talent's grant, the expired brand grant, the ended membership and the expired department grant do not read;
- the live grants, the DMH delegation and the TL delegation read;
- for a person record, HR reads and the Founder does not.

**Read by hand.** Each inverse building block matches the helper it inverts in 02b and 02c:
- `department_holders` against `department_ids`;
- `unit_holders` against `unit_ids`;
- `brand_reach_holders` against `reach_brands` and `can_see_brand_row`;
- `delivery_holders` against `delivery_brand`;
- `project_holders` against `in_project` and `in_project_team`;
- `line_holders` against `in_line_of`.

`signed_in_people()` equals the set for which `current_person_id()` returns x under x's own claims (sub only). That holds because:
- `people.auth_user_id` is UNIQUE;
- `person_has_access` is checked;
- the 13c ban is checked.

`readable_record_ids` repeats the text of 02c's `tasks_select`, `brands_select` and `projects_select` branch by branch.

## 2. Definer functions, grants, exposure (focus 2)

These come from the catalogue on kdb.

| Function | Definer | search_path | Owner | anon | authenticated |
|---|---|---|---|---|---|
| visible_brands, visible_tasks, visible_projects, visible_opportunities | no (invoker) | public, pg_temp | postgres | no | yes (needed by the policies) |
| reach_audit_tables | yes | public, pg_temp | postgres | no | yes |
| readable_record_ids, signed_in_people, the 8 `*_holders`, readers_of | yes | public, pg_temp | postgres | no | **no** |
| threads.record_readers, public.thread_badges_for | yes (ACL kept by create or replace) | public, pg_temp | postgres | no | record_readers no; thread_badges_for yes (as before) |
| audit.ignored_columns, audit.log_row_change | log_row_change yes | public, pg_temp | postgres | no | no |

Exposure:
- `supabase/config.jsonc` exposes only `public` and `graphql_public`.
- `private`: authenticated has USAGE (for the policies), anon does not.
- `threads` and `audit`: no USAGE for anon or authenticated.
- None of the new helpers can be reached through the Data API.

Even if `private` were exposed:
- `visible_*` return only ids the caller can already select;
- `reach_audit_tables` returns a fixed list of configuration table names, and only to the Portal Admin.

The invoker `visible_*` functions would return every id if they ran as the owner, who bypasses RLS. I checked whether that can happen:
- No definer code calls them. A grep of all migrations finds them only in the 21 policies.
- No table has FORCE ROW LEVEL SECURITY.
- So a definer function that reads a child table bypasses RLS entirely and never evaluates them.

The 02d header records this rule (Info I-2).

## 3. Set-based helpers: someone else's id, large arrays (focus 3)

**Someone else's id.** None of the set helpers takes a person:
- `readable_record_ids` decides from `current_person_id()`;
- `readers_of` and `record_readers` compute the list of people themselves;
- all three are owner only.

The only callers reachable from the API are `thread_badges_for`, `thread_mention_check` and `thread_people_check`. Each still checks the caller's own visibility of the record first; their P1-T09 text is unchanged.

**Large arrays.**
- `thread_badges_for` keeps its limit of 500 keys, checked on the raw array before the distinct.
- Per call, it now builds three reach sets instead of making one content check per key, so the cost per key fell; the builder measured 18 to 48 times faster.
- The other types (page, kpi, alert, ...) keep the same per-key path as before.

**DoS.**
- record_readers for task, brand, project, page and person went from seconds to tens of milliseconds, so a caller now has less to amplify, not more.
- Opportunity and the other types keep the P1-T09 loop, which is no worse than before (D-4).

## 4. Planner cost and leakproof ordering (focus 4)

**What 02d changes.** `alter function ... cost 10000` applies to `can_see_audit_row`, `can_see_thread_audit_row` and `can_read_audit_content`. It changes the plan (an index walk on `audit_log_at_id_idx`), not the order of security quals:
- Postgres orders quals by security level first. A caller's qual that is not leakproof always runs after the RLS quals, whatever the costs.
- A higher cost on the policy only lets leakproof quals (built-in comparisons) run first, which reveals nothing.

**Tested directly** (`scratchpad/t4qs/leak.sql`):
- **The probe.** A plpgsql function of cost 0.0001, not leakproof, counted every call it got. Authenticated could execute it.
- **The data.** 2,400 audit rows on 8 tables, among them `people_private` and the remark tables.
- **The users.** Employee, Portal Admin, Founder and Sales Ops.
- **The queries.**
  - audit_log latest 50 (the new index path);
  - the same, filtered to `table_name = 'people_private'` (the table_name index);
  - a full read of audit_log;
  - `brand_members`, `task_events`, `monthly_deliverables` and `calls` (the new hashed-subplan policies).

**Result.** For every user and query, the probe function was called only on rows the user could see:
- employee: 0/0 on every audit query, and 9/9 on brand_members;
- Portal Admin: 0/0 on people_private, 50/50 on the latest page and 433/433 on the full read;
- Sales Ops: 0/0 on every audit query.

The Founder's 300 calls on the people_private page (rows=50) are all rows the Founder can see; the filter ran before the LIMIT.

The plans show the user's function last, after the policy:

```
Index Scan using audit_log_at_id_idx on audit_log a
  Filter: (((InitPlan 1) = 'founder' OR ((InitPlan 2) = 'portal_admin' AND (SubPlan 3))) AND (...remark tables... OR (SubPlan 4)) AND zz_leak(table_name))
Seq Scan on brand_members m
  Filter: ((ANY (brand_id = (hashed SubPlan 1).col1)) AND zz_leak((person_id)::text))
```

## 5. Audit (focus 5)

**Unchanged from P1-T13.** `audit.log_row_change()` in 02d is the same text as P1-T13's in `20261223140000_08_alerts_engine.sql` on p1-foundation. A diff shows only comment lines differ.

**`audit.ignored_columns()`.** It is P1-T13's list plus `thread_participants.last_read_at`:
- `alerts.last_seen_at` is kept;
- nothing else is added.

**The skip.** It applies only when every column that changed is in the ignored list:
- An update that changes `last_read_at` and any other column (muted, for example) is still recorded in full. 90_perf #45 pins this.
- Inserts and deletes are always recorded.
- No other trigger, table or column loses auditing.
- `last_read_at` is a person's own unread marker, and no rule uses it as evidence: in docs/03 §"Unread" and the spec it is for unread counts only.

**Nothing else is dropped.** No later p1-foundation migration (P1-T12 14_cron and 14b, P1-T13 09, 10 and 10c) redefines either function.

## 6. Composition with P1-T12 and P1-T13 (focus 6)

I checked each `create or replace` and `alter policy` in 02d against the latest definition on p1-foundation:

| 02d object | Latest definition before 02d on p1-foundation | Overrides a later change? |
|---|---|---|
| `thread_badges_for` | 07_threads (P1-T09) only | No |
| `threads.record_readers` | 07_threads only | No |
| `audit.ignored_columns`, `audit.log_row_change` | 08_alerts_engine (P1-T13) | No: a superset, with the trigger text identical |
| the 21 `alter policy ..._select` | 03_rls_* only; no P1-T12, P1-T13, 05c or 05d edits | No |
| `alter function ... cost` on 3 audit helpers | 05d (P1-T04b) bodies | No: only the cost changes |
| new private functions | none | n/a |

P1-T13 changed `can_see_thread_record` in 10_alerts_round2:
- 02d does not redefine it.
- For task, brand, project and person, that function still goes to `can_read_record_content`, which 02d mirrors.
- For alert, alert_row, blocker, handoff, decision, access_request and department, 02d keeps calling it (badges) or P1-T09's loop (readers), so P1-T13's rules hold.

The parity run in §1 was on the composed tree, so it already includes P1-T13's dispatcher.

Composed-tree tests (kdb):

```
alerts/* (11 files), threads/* (11), rls/90_perf, rls/01_grants, rls/02_policy_shape, rls/03_policy_shape_t04,
rls/24_security_r2, schema/00_spec_columns
FAIL alerts/03_audit_ignore.test.sql plan=13 ok=12 not_ok=1
not ok 1 - pin: the only column whose change alone is not audited is alerts.last_seen_at
kdb summary: files=28 tests=3600 failed_files=1
```

That one failure is the expected pin. It is Low finding L-3 below and the builder's D-2. Every other composed file passes.

## 7. Mutants (4, one line each, on the composed tree)

Each mutant was applied inside a copy of 90_perf's transaction. I also ran threads/10_security_r2 and threads/02_visibility.

| Mutant | Change | Result |
|---|---|---|
| M1 | `department_holders`: department grants never expire (expiry line removed) | **Survived** the suite (90_perf 45/45, threads 31/31 and 26/26). It is **killed by my fixture**: the person whose department grant expired becomes a reader of SEC-7, with set form t and loop f. See L-1 |
| M2 | `brand_reach_holders`: ended memberships count (`to_date` filter removed) | Killed by 90_perf #28 |
| M3 | `delivery_holders`: the all-brands roles are not filtered out | Killed by 90_perf #28 |
| M4 | `line_holders`: depth 7 instead of 6 | Killed by 90_perf #28 |

## 8. Full suite (head 373c3f0, fresh `up`, kdb)

```
$ bash kdb.sh up t4qs <worktree>   ->  kdb kdb-t4qs ready: 34 migrations
$ bash kdb.sh all t4qs <worktree>
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=54 tests=4906 failed_files=1
```

The only failure is the known stand-in gap, `auth/session_check #10`. The counts match CI: 54 files and 4,906 tests.

## Findings

### L-1 (Low): an expired department or unit grant is not covered in 90_perf's readers parity

- **Evidence.** Mutant M1 (department grants never expire in `private.department_holders`) passes the whole suite. With it applied, someone whose department grant has expired appears in `threads.record_readers` while `person_sees` says no. My fixture caught it.
- **Impact today.** None; the code is correct. But a later edit that breaks the expiry check would go unnoticed. The mention and owner pickers (N13) and the guards that use `record_readers` would then treat a person whose grant has lapsed as a reader. Visibility itself would not widen, because `notify` and the policies use the real check.
- **Fix.** Add to 90_perf §5's edge people:
  - an expired department grant;
  - an expired unit grant;
  - a brand grant that expires soon.

  The same goes for the other grant scopes.

### L-2 (Low): hand-written copies of the reach rules without a drift pin

- **Evidence.** `private.readers_of` and its `*_holders` invert, by hand:
  - `can_see_task_row`, `can_see_brand_row` and `can_see_project_row`;
  - `department_ids` and `unit_ids`;
  - `delivery_brand`, `in_project` and `in_line_of`;
  - `can_see_page` and the person branch of `can_read_record_content`.

  `readable_record_ids` repeats the text of 02c's three parent policies. There are now three or four places for each rule.
- **What guards them.** Only 90_perf's equality tests, which cover only the branches the fixture reaches; L-1 shows a gap. There is no shape pin like 03_policy_shape_t04's helper-list check.
- **Impact.** No exposure now. In future, if a task narrows a reach rule and does not update the inverse, badges could count remarks on records the person can no longer read, which leaks a count, and the pickers would be wrong.
- **Fix.** Add a pgTAP pin that compares `md5(pg_get_functiondef(...))` of each mirrored helper and of the three parent select policies (from `pg_policies.qual`) against recorded values. Its message should say "update private.readers_of / readable_record_ids". Then any change to a rule fails CI until someone looks at the copies.

### L-3 (Low, a merge prerequisite rather than a weakness): the P1-T13 pin fails on the composed tree

- **Evidence.** `alerts/03_audit_ignore.test.sql` #1, line 90, expects `'{alerts.last_seen_at}'` and fails once 02d is on top of p1-foundation. I ran this on the composed kdb.
- **Fix.** When p1-foundation (with P1-T13) is merged into p1-t04q, change the pin to `'{alerts.last_seen_at,thread_participants.last_read_at}'`. This is the builder's D-2. Without the change, CI on the merged branch fails.
- **No access effect.** It is a test pin only.

### I-1 (Info): the new audit_log indexes allow a volume timing signal

- With `(at, id)` and `(table_name, at, id)`, the time of a query rejected by the policy grows with the number of audit rows in the time window or for the table it names.
- Before 02d, a full scan cost the same whatever the filter.
- A caller could therefore estimate how many hidden audit rows exist, for example on `people_private` in a given hour. The audit page is only for the Founder and the Portal Admin, but anyone signed in can query audit_log and get 0 rows. The rows' content is never reached.
- A similar signal already existed through the bigint id primary key, whose ids follow time.
- No action needed. Note it if audit volume ever becomes sensitive.

### I-2 (Info): `private.visible_*` must stay out of definer code

- They return every id when they run as the owner, who bypasses RLS.
- Today only select policies use them, which run as the querying role, and no table forces RLS.
- 90_perf pins two things: the four functions' shape (invoker, authenticated only), and the exact list of the 21 SELECT policies that use them.
- Nothing pins that no definer function body calls them. Consider adding a check that no `prosrc` with `prosecdef` mentions `private.visible_`.

### I-3 (Info): the cost hint is held by a pin

- `create or replace` of `can_see_audit_row`, `can_see_thread_audit_row` or `can_read_audit_content` without `COST` resets the cost to 100.
- That changes speed only, not access, because the security-qual order does not depend on cost (§4).
- 90_perf #40 pins the cost.

## Checklist (security-reviewer.md)

- **RLS:**
  - no new table;
  - 21 select policies rewritten, still `to authenticated`, still one permissive select policy each;
  - write policies untouched;
  - no delete policy added.
- **Policies:** they use helpers and reach sets, never `user_metadata`.
- **Definer functions:** every new or replaced one sets `search_path = public, pg_temp` and is owned by postgres. Refused roles cannot run them, and §1 and §4 show they leak no rows.
- **Views, Realtime:** none touched.
- **Secrets:** `git grep` over the 7 changed files for service_role, sk_live, EAAG, ya29., AIza and -----BEGIN finds only grant statements and comments naming the `service_role` role. No key.
- **Personal data:** the fixture is fictional and uses `@kigantoglobal.test` addresses. No salary, bank, PAN or Aadhaar values anywhere.
- **perf.sh:**
  - it refuses DOCKER_HOST;
  - it refuses a DOCKER_CONTEXT other than default;
  - it refuses a default context that is not a local engine;
  - it refuses a container without the project label;
  - it always uses `--context default`.

  This closes P1-T04p security I-3.

## Housekeeping

- `kdb-t4qs` was removed (`kdb.sh down t4qs`). No other scratch container was used. The shared stack was not used.
- Scratch files are in `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t4qs\`:
  - `fixture.sql`, `compare.sql`, `old_badges.sql`, `spot_tail.sql` and `leak.sql`;
  - the mutant files `m1_*.sql` to `m4_*.sql`;
  - the logs `all.log`, `comp.log`, `mut.log` and `parity.out`;
  - the composed tree `comp/`.
- No repository file was changed apart from this report.

PASS
