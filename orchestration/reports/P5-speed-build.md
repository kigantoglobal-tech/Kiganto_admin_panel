# P5 speed build report

Fixes H-1 of `P5-T01-security-web.md`: main pages passed the 8 second limit of the hosted database after some months of data. Built on `37e237e3` (branch `p5-speed`). Nothing committed, nothing remote, no `.env*`, no local e2e, the shared stack not started.

**Result**
- Every measured statement, for all 14 roles, is under 350 ms on the review's volume. Before, the worst took 113 s.
- Two statements are still slightly over the 300 ms goal for one or two roles: the Inbox's Alerts tab (333 ms) and "Waiting for my decision" on home (343 ms). None is over 1 second.
- Who may read what did not change by one row in any comparison (below).
- **Types need no new run:** no public table, column or function signature changed. `contract_services_public` keeps its columns.
- No web file changed. No page statement read more than it shows in a way that a filter could cut without changing its meaning.

## What was found beyond the review

| What | Before | Now |
|---|---|---|
| Home of Team Leads and the Operations Head, "QC waiting" (all posts and Studio items checked one by one) | **113 s** | 41 ms |
| Inbox, search in messages (all 28,000 messages) | **40 s** for an employee | 114 ms |
| Home, "Handoffs waiting" and "overdue" | 5 to 14 s | under 30 ms |

## Before and after

Volume: 60 people, 46 brands, 30,040 tasks, 14,000 daily updates, 7,000 remarks with 28,000 messages, 96,000 notifications, 12,000 alerts (600 open), 21,200 posts, 3,800 Studio items, 1,800 handoffs, 1,500 blockers, and 4,000 meetings, 96,600 ad days, 1,000 deals, 480 invoices and 800 candidates beside them. It loads in about 15 seconds.

Each cell: before → after, in milliseconds (s = seconds), as that role with RLS on, the quicker of two runs. One Postgres container with 600 MB on this PC, no network; another container ran beside it for part of the time. SQL written after the loaders, embedded records as PostgREST sends them. The review's own numbers came from other made-up data, so single cells differ from its table.

| Statement (ms) | founder | bus_head | dm_head | op_head | sales_hd | sales_ex | sales_op | acc_man | team_ld | employee | hr | talent | finance | portal_ad |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **home my update** | 2.1s → 8 | 1.3s → 5 | 8.6s → 3 | 6.2s → 2 | 7.9s → 2 | 7.5s → 2 | 6.9s → 2 | 10.1s → 2 | 7.8s → 2 | 6.6s → 1 | 6.5s → 6 | 7.1s → 1 | 7.8s → 2 | 31 → 1 |
| **updates board 7 days** | 1.3s → 15 | 1.2s → 8 | 8.0s → 4 | 6.3s → 3 | 6.7s → 3 | 6.9s → 2 | 6.9s → 2 | 7.4s → 2 | 6.5s → 4 | 6.7s → 2 | 7.8s → 7 | 7.6s → 2 | 7.2s → 2 | 29 → 1 |
| **threads inbox list** | 5.1s → 81 | 3.8s → 41 | 14.8s → 99 | 15.6s → 80 | 13.1s → 97 | 27.7s → 107 | 17.2s → 102 | 23.8s → 118 | 23.6s → 145 | 24.4s → 102 | 24.0s → 118 | 26.6s → 105 | 16.4s → 105 | 18.0s → 87 |
| **threads inbox mine** | 216 → 43 | 206 → 31 | 706 → 96 | 587 → 80 | 534 → 79 | 940 → 89 | 623 → 82 | 968 → 98 | 810 → 102 | 938 → 83 | 954 → 92 | 1.2s → 82 | 580 → 75 | 693 → 68 |
| **threads inbox latest** | 498 → 45 | 566 → 39 | 1.9s → 96 | 1.8s → 82 | 1.6s → 68 | 2.9s → 78 | 1.6s → 72 | 2.5s → 96 | 2.6s → 106 | 2.8s → 83 | 2.8s → 86 | 2.8s → 83 | 1.6s → 70 | 1.9s → 75 |
| **threads inbox search** | 987 → 54 | - → 32 | - → 101 | - → 87 | - → 75 | - → 172 | - → 102 | - → 129 | - → 123 | 40.5s → 114 | - → 134 | - → 177 | - → 87 | - → 144 |
| **threads my remarks** | 80 → 55 | 71 → 25 | 323 → 83 | 259 → 73 | 226 → 57 | 416 → 74 | 286 → 69 | 369 → 103 | 331 → 103 | 389 → 66 | 407 → 77 | 456 → 94 | 223 → 59 | 284 → 58 |
| **threads brand history** | 92 → 23 | 90 → 12 | 417 → 23 | 379 → 32 | 367 → 14 | 682 → 30 | 433 → 22 | 546 → 33 | 582 → 35 | 702 → 30 | 709 → 27 | 640 → 28 | 396 → 20 | 466 → 26 |
| **alerts my_alerts** | 1.1s → 243 | 933 → 89 | 2.6s → 282 | 3.1s → 333 | 3.7s → 204 | 5.3s → 225 | 3.8s → 227 | 4.9s → 290 | 4.2s → 309 | 4.9s → 214 | 5.1s → 236 | 5.8s → 215 | 4.1s → 174 | 4.3s → 208 |
| **alerts brand history** | 8 → 14 | 9 → 6 | 196 → 72 | 215 → 80 | 339 → 63 | 585 → 97 | 408 → 86 | 412 → 129 | 351 → 99 | 464 → 105 | 499 → 90 | 549 → 85 | 385 → 64 | 422 → 100 |
| **content month** | 951 → 20 | 868 → 7 | 2.8s → 11 | 2.4s → 23 | 1.0s → 6 | 15.5s → 14 | 8.1s → 10 | 6.3s → 31 | 2.7s → 13 | 11.2s → 25 | 11.2s → 12 | 11.5s → 12 | 7.7s → 8 | 8.6s → 14 |
| **studio board** | 7.0s → 10 | 7.0s → 5 | 19.6s → 10 | 15.0s → 9 | 6.0s → 4 | 20.7s → 7 | 12.3s → 6 | 17.6s → 14 | 19.1s → 11 | 20.2s → 10 | 19.3s → 8 | 17.7s → 6 | 10.2s → 4 | 13.8s → 7 |
| **studio choices of a brand** | 156 → 4 | 147 → 2 | 317 → 6 | 298 → 4 | 134 → 2 | 354 → 7 | 273 → 5 | 227 → 9 | 208 → 6 | 191 → 7 | 330 → 6 | 271 → 5 | 230 → 3 | 301 → 7 |
| **handoffs waiting** | 173 → 61 | 174 → 31 | 3.8s → 49 | 160 → 47 | 7.6s → 10 | 9.6s → 13 | 9.0s → 13 | 11.9s → 16 | 7.7s → 44 | 9.9s → 38 | 12.9s → 11 | 10.0s → 11 | 9.5s → 10 | 12.8s → 15 |
| **handoffs all** | 165 → 51 | 175 → 25 | 3.7s → 37 | 151 → 35 | 7.7s → 8 | 9.1s → 11 | 7.9s → 11 | 9.0s → 14 | 8.4s → 33 | 8.6s → 29 | 10.4s → 9 | 11.6s → 9 | 8.3s → 8 | 9.9s → 12 |
| **blockers open** | 938 → 68 | 942 → 35 | 5.2s → 66 | 4.7s → 75 | 3.8s → 30 | 5.8s → 29 | 3.7s → 21 | 5.4s → 75 | 4.2s → 59 | 6.4s → 60 | 6.5s → 28 | 6.3s → 24 | 4.2s → 17 | 4.8s → 27 |
| **meetings week, mine** | 30 → 2 | 27 → 1 | 142 → 7 | 184 → 7 | 167 → 5 | 268 → 3 | 284 → 3 | 237 → 3 | 229 → 4 | 270 → 3 | 281 → 3 | 349 → 2 | 268 → 2 | 291 → 3 |
| **brands services** | 96 → 3 | 108 → 2 | 614 → 6 | 655 → 7 | 106 → 2 | 334 → 3 | 48 → 0 | 313 → 9 | 382 → 5 | 322 → 6 | 298 → 3 | 331 → 2 | 100 → 2 | 107 → 2 |
| **ads accounts** | 30 → 61 | 27 → 31 | 147 → 157 | 108 → 120 | 31 → 28 | 162 → 193 | 65 → 88 | 160 → 195 | 174 → 149 | 174 → 164 | 193 → 173 | 204 → 175 | 92 → 65 | 114 → 124 |
| **ads days** | 143 → 4 | 153 → 2 | 358 → 3 | 348 → 6 | 148 → 2 | 325 → 7 | 278 → 4 | 211 → 8 | 226 → 6 | 229 → 7 | 383 → 6 | 398 → 6 | 322 → 3 | 352 → 5 |
| **social days** | 543 → 5 | 488 → 2 | 1.1s → 4 | 1.1s → 7 | 483 → 2 | 1.1s → 7 | 911 → 4 | 647 → 8 | 640 → 4 | 659 → 7 | 1.1s → 6 | 1.1s → 6 | 958 → 4 | 1.1s → 6 |
| **hiring candidates** | 173 → 28 | 227 → 16 | 162 → 0 | 169 → 1 | 163 → 0 | 157 → 1 | 165 → 1 | 155 → 1 | 1.9s → 8 | 180 → 0 | 190 → 15 | 167 → 16 | 184 → 0 | 173 → 1 |
| **home tile ad-spend** | - | - | 277 → 180 | - | - | - | - | - | - | - | - | - | - | - |
| **home tile approvals** | 63 → 64 | 57 → 26 | 1.2s → 256 | 590 → 215 | 11 → 2 | 10 → 3 | 9 → 3 | 16 → 4 | 839 → 343 | 9 → 3 | 8 → 4 | 8 → 3 | 10 → 2 | - |
| **home tile blockers-age** | 28 → 37 | 18 → 16 | 766 → 39 | 507 → 44 | 606 → 25 | 926 → 25 | 483 → 16 | 1.7s → 50 | 626 → 46 | 784 → 44 | - | - | - | - |
| **home tile board** | 1.4s → 14 | 1.4s → 5 | 6.1s → 4 | 8.9s → 4 | 7.1s → 3 | - | - | - | 6.5s → 4 | - | 7.5s → 6 | - | - | - |
| **home tile board-missing-7d** | 2.0s → 14 | 1.3s → 6 | 6.5s → 4 | 8.1s → 5 | 6.8s → 4 | - | - | - | 6.6s → 5 | - | 6.9s → 6 | - | - | - |
| **home tile dept-handoffs** | - | - | 2.4s → 20 | 88 → 11 | - | - | - | - | - | - | - | - | - | - |
| **home tile handoffs-overdue** | 216 → 6 | 169 → 3 | 3.5s → 13 | 168 → 3 | 8.7s → 10 | 6.7s → 11 | 10.6s → 12 | 9.0s → 15 | 6.4s → 19 | 5.5s → 22 | - | - | - | - |
| **home tile handoffs-requested** | 243 → 6 | 172 → 3 | 5.3s → 13 | 179 → 3 | 9.2s → 10 | 8.0s → 12 | 13.6s → 11 | 10.1s → 14 | 6.1s → 25 | 5.9s → 30 | - | - | - | - |
| **home tile my-meetings** | 62 → 9 | 44 → 4 | 257 → 13 | 282 → 15 | 236 → 7 | 329 → 10 | 361 → 12 | 426 → 9 | 269 → 9 | 321 → 17 | 306 → 8 | 354 → 10 | 361 → 6 | 369 → 9 |
| **home tile my-remarks** | 98 → 51 | 97 → 35 | 291 → 108 | 326 → 104 | 222 → 65 | 321 → 87 | 327 → 74 | 380 → 142 | 347 → 107 | 389 → 108 | 407 → 80 | 598 → 82 | 261 → 62 | 333 → 71 |
| **home tile qc-waiting** | - | - | - | 110.6s → 41 | - | - | - | - | 113.3s → 31 | - | - | - | - | - |
| **home tile weekly-summaries** | 16 → 12 | 11 → 10 | 190 → 146 | 202 → 177 | - | - | - | - | 153 → 157 | - | - | - | - | - |

"-": the role does not have it, or (message search, before) it was measured for two roles only, because one run took 40 s.

The other statements were under 300 ms before and are under 150 ms now (worst role, before→after): home my update, own row 3→1, home my alerts 5→26, updates weekly 23→34, threads brand chat 32→6, threads brand chat messages 163→9, threads brand chat people 81→8, threads one 2→5, threads badges 200 41→62, alerts badges 200 205→23, alerts brand open 44→59, content one 14→16, decisions open 29→2, meetings week, team 260→9, tasks team 25→23, brands list 4→4, brands closed contracts 10→1, brands delivery 1→2, seo sites 199→12, sales pipeline 1→2, billing invoices 119→6, billing payments of a month 22→4, billing contracts 20→4, notifications list 1→1, search 83→131, home tile brands-health 16→18, home tile calls-unowned 2→1, home tile changes 11→12, home tile client-issues 2→4, home tile decisions-decider-overdue 29→2, home tile decisions-others-overdue 37→4, home tile decisions-owner-overdue 2→2, home tile deliverables 3→3, home tile dept-alerts 153→23, home tile dept-overdue 20→17, home tile dept-review 22→18, home tile invoices-to-send 36→49, home tile leads-unrouted 3→2, home tile my-alerts 7→23, home tile my-due-today 3→3, home tile my-due-week 2→3, home tile my-open 3→7, home tile my-overdue 4→5, home tile my-waiting-approval 5→5, home tile pipeline 4→5, home tile proposals-waiting 1→2, home tile renewals 21→2, home tile reports-due 1→1, home tile sows-unsigned 1→2, home tile team-overdue 30→34, home tile team-review 50→37, home tile unit-alerts 7→16, home tile unit-brands 16→9, home tile unit-overdue 12→10, home tile unit-pipeline 10→8, home tile unit-revenue 8→11, home tile capacity 26→41, home tile follow-ups 4→4, home tile my-calls 2→2, home tile my-leads 4→5, home tile appraisals 1→1, home tile candidates 28→4, home tile hr-requests 1→1, home tile interviews 2→2, home tile invoices-unpaid 42→4, home tile joiner-items 1→1, home tile joiners 1→1, home tile leave-waiting 1→1, home tile payments-month 48→5, home tile people-changes 2→1, home tile people-setup 2→2, home tile requisitions 7→3.

Single cells move by some tens of milliseconds between runs.

## What was built

**`20261227010000_41_read_speed.sql`**
- **Read policies of 54 tables.** They compare with sets worked out once per statement. A record that hangs on another asks the parent under the parent's own policy, so the two cannot disagree. The function per row stays only as the last branch in `alerts` (steps meant for owners of one role) and `threads` (a kind of record without a line).
- **Functions and a view:** `daily_update_board` (allowed people once, only the days asked for), `contract_services_public`, `my_alerts`, and home's open blockers and handoffs to accept.
- **`can_write_task`:** the order of two conditions in one "or" was swapped, the cheap one first. The rule is the same. This is the only write rule touched; home asks it for each task that waits for a review.
- **Index** `threads_last_message_idx`.
- **`alter role authenticated set jit = off`.** Postgres compiles statements with a high estimated cost, and these policies are costed far above what they do. This container has no JIT, so I could not measure it. It is a precaution for the hosted database.

**`20261227011000_10_alert_rules_apart.sql`** (`alerts.run`, changed where it stands)
- Each rule runs in its own block. One that fails is undone, its open alerts stay, the others go on.
- An alert without a record, severity, title or detail is left out by itself; one that is already open stays open.
- Failures go to the database log as a warning (rule, error code, column; no text of records) and into the answer of the run under `failed`. They do not show on /admin/sync-runs: that table needs a source from a fixed list, and none fits. Adding one means a spec change and new types.

**Left with a function per row, and why:** `attachments` and `reviews` (the record can be of any kind; read by record, a few at a time), `access_requests` (some hundred rows in years; the page uses its own function), `handovers` (one row per leaver), `saved_views` (no page reads it). `audit_log` already had a set first.

**Docs:** 03 (rules run apart), 04 section 4 (how to write a read policy), 07 section 10 (the target).

## Proof that nobody reads more or less

`rls/91_read_speed.test.sql` compares each of the 54 policies, and five functions and views, with the function per row as it was called before.

- **Who:** the 14 roles; people who left, whose last day has passed or is today, who are banned (this system has no separate "suspended" state), whose ban is over, who are on leave; a Team Lead who leads no department, Account Managers without a brand; a sign-in without a person; nobody. Then the 14 again with a unit, department, brand and project grant, covers, and places in teams.
- **What:** no brand, no department, a brand that left, internal projects, restricted records, own records, alerts handed to somebody else, founder-only cases of the alert ladder, grants that ended yesterday, at this very moment and a moment later, covers that ended yesterday or start tomorrow, records of every kind and one that does not exist.
- **Asked by the coordinator:** `reach_alert_posts` is compared with `alerts.targets` for every owner, every department and none, and every kind of place (owners without a department, departments without a lead, one lead of two departments, a head or lead who owns the alert). Everything that ends by itself is counted from the start of the transaction in both forms, so nothing can end between the set and the function.
- **The conditions are the real old ones:** I ran an earlier version of the file on the old policies first: all 54 tables, the contract lines and home's blockers agreed. The updates board did not, because my comparison gave the id of drafts; that is corrected. The Alerts tab and the handoffs on home came into the file later and were not run on the old functions. More fixtures were added since.
- **On the volume:** 27,132 answers (up to 100 random rows of 20 large tables for each of the 14 roles), 9,782 rows readable, 0 differences. This was a separate run, not a file in the repository.
- **In the test:** about 80,800 yes-or-no answers (27 callers by 1,962 rows, then 14 callers by about 1,990), 25,629 rows read before, the same 25,629 now, 0 differences.
- `hr_requests` (founder-only requests) already compared with sets and is untouched.

**Not seen by comparing rows, found by the other tests and fixed:** a new remark on an alert was refused, because the set only knew alerts that already had a remark. `rls/90_perf` now refuses any set that reads its policy's own table. A contract moved to a brand that does not exist was refused by the foreign key instead of the policy; it is the policy again.

**Mutants (4, one line each):** Finance reading remarks on deals; a head of a place counted for their own alerts; led and granted departments without the home one; HR added to the old Studio function only. All four fail in `rls/91`. The last was not caught at first, because no HR person owned a Studio item in the fixtures; now everybody owns, raised, reviews and approves records in turn.

## Tests

On the private database, every pgTAP file once, in three parts, on a fresh build:

```
rls, access:                      files=50 tests=7071 failed_files=1   (rls/03, a pin of mine; corrected and run again: 42 of 42)
threads, alerts, kpis, triggers:  files=92 tests=6278 failed_files=0
all other folders:                files=42 tests=4769 failed_files=1   (auth/session_check #10, the known gap of the stand-ins)
```

After that only `rls/91` (more fixtures) and the pin changed. The last run of the changed files:

```
ok rls/91_read_speed.test.sql plan=65 ok=65 not_ok=0 errors=0
ok rls/90_perf.test.sql plan=59 ok=59 not_ok=0 errors=0
ok rls/03_policy_shape_t04.test.sql plan=42 ok=42 not_ok=0 errors=0
ok alerts/14_rules_apart.test.sql plan=13 ok=13 not_ok=0 errors=0
kdb summary: files=4 tests=179 failed_files=0
```

Also: all 154 migrations install in one session (each in its own transaction), which is where the shared `pg_temp.patch` would have clashed; mine is `pg_temp.patch_speed` and is dropped at the end. The coordinator's run on the real stack is still to come.

Changed pins: `alerts/01` (text of `alerts_select`), `rls/03` and `threads/01` (thread policies), `rls/90_perf` (lists of sets and tables, new section 9).

`rls/90_perf` section 9 checks, without milliseconds: no read policy starts with a function per row, but for the five tables above; the function calls of a read do not grow with 1,200 more rows, for 14 roles and 16 reads; the inbox order can use its index.

`rls/91_read_speed` takes about 3.5 minutes here, nearly all of it in the old functions. That makes the database part of CI longer.

## Still slow or open

- **Alerts tab, 174 to 333 ms.** All 12,000 alerts pass the policy before the open ones are picked, because Postgres does not trust the status filter ahead of a policy. It grows with closed alerts: at about 40,000 it would near 1 second. Moving old closed alerts out of the table would cure it.
- **"Waiting for my decision", 343 ms** for a Team Lead with 105 tasks waiting for a review. It grows with what waits, not with the tables.
- **`ads_accounts`, up to 195 ms**, and `thread_rights` once per remark in a chat (S-1 of the review) were not touched.
- **Existing behaviour I noticed:** somebody who covers for a colleague's alerts sees them in the Alerts tab only if they may read those alerts anyway. I left it.

## How to measure

```
(echo '\set throwaway yes'; cat supabase/perf/93_volume.sql) | docker exec -i <container> psql -U postgres -d postgres
docker exec -i <container> psql -U postgres -d postgres < supabase/perf/94_page_statements.sql
```
`93_volume` keeps what it writes, so it stops unless the switch is given. About 50 seconds for all roles.

## Files

```
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/07-architecture.md
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/rls/90_perf.test.sql
 M supabase/tests/threads/01_shape.test.sql
?? orchestration/reports/P5-T01-security-web.md
?? orchestration/reports/P5-speed-build.md
?? supabase/migrations/20261227010000_41_read_speed.sql
?? supabase/migrations/20261227011000_10_alert_rules_apart.sql
?? supabase/perf/93_volume.sql
?? supabase/perf/94_page_statements.sql
?? supabase/tests/alerts/14_rules_apart.test.sql
?? supabase/tests/rls/91_read_speed.test.sql
```
`P5-T01-security-web.md` was there before I began.
