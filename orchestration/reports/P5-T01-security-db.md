# P5-T01 security review, database half

Head 37e237e3, 27 December 2026. The reviewer built nothing here and changed nothing but this report. All results come from a private database (`kdb-sec1`, 152 migrations, fictional data, removed afterwards). Auth, storage and realtime are stand-ins there; the real stack was not started. Migration paths below are in `supabase/migrations/`.

**Result: FAIL, because of M-1.** The Business Head can still give somebody HR's rights without the Founder's approval. No High. M-2 is about delivery, not access.

| # | Severity | In one line |
|---|---|---|
| M-1 | Medium, wrong access | The company time zone is a way round the Founder's approval of HR |
| M-2 (was L-8) | Medium, delivery | Two employees can stop the push and email of High system alerts to one person, not only a third person's escalation |
| L-1 | Low | Audit log: old values of columns hidden later can be read straight from the API |
| L-2 | Low | Audit log: the Business Head reads `documents_complete` of everyone's private record |
| L-3 | Low | The planner's row estimate tells anyone signed in about how many Founder-only requests there are |
| L-4 (was L-5) | Low | Escalations are not grouped by rule |
| L-5 | Low | No limit on open HR requests per person; the limit of 50 guests can be passed |
| L-6 | Low, open user question | Everyone can read who is on notice or on leave |
| L-7 | Low | `decide_joiner_setup` lets a sheet without an approver past its first check |
| L-8 | Low | A banned Founder is not in the tests |

L-5 and L-8 in this table are this report's own numbers. The two named in the P5-T01 row are M-2 and L-4 here.

## Findings

### M-1 (Medium): HR without the Founder, through the time zone

**Where.** `20261227001100_35c_founder_decisions.sql:87`: a person added as HR whose last day has passed keeps the role HR (`elsif not v_here then return new`). Whether somebody has left is `exit_on >= work.local_date(now())` (`20261222150000_13_auth_hook.sql:146`), and that date follows the setting `timezone`. The Founder and the Business Head may change the setting (`20261226210000_36_admin_pages.sql:174` allows any place). No trigger on `people` runs when it changes.

**Steps, all as the Business Head, both run:**

1. **A new person.**
   - Insert a person with `role = 'hr'`, `employment_status = 'active'` and `exit_on` = yesterday. The row is saved as HR. No `hr_role` request is made.
   - Set `timezone` to `Pacific/Honolulu`. It is still yesterday there from 00:00 to 15:30 India time.
   - The person now has access: `my_role()` = `hr`, and they read 23 of 23 private records. Requests waiting for the Founder: 0.
2. **An HR person whose last day was yesterday** (status still "notice"). The same change of zone gives them HR's rights back: 23 private records, no request.

The sign-in link was set by hand in the probe; the real sign-in was not run. A zone east of India should work the other way round after 15:30 India time (not run).

**What limits it.** It needs a person who plays along. In the first way the Founder gets the notice "made ... HR", but only after the fact. The zone change is in the audit log and moves every due time in the company while it lasts. The same change gives every other leaver of yesterday access again for those hours.

**Smallest fix.**

- In `private.hr_waits_for_the_founder()`, line 87: set `new.role := 'employee'` before `return new`. Tried on the database: the person is an Employee.
- In `auth_hooks.person_has_access`: compare with `greatest(work.local_date(now()), (now() at time zone 'Asia/Kolkata')::date)`, so a zone further west never brings a leaver back. Not tried.
- Add both ways to `access/05_founder_decisions`. It passes 113 of 113 today with the hole open.

### M-2 (Medium): High system alerts can be silenced (L-8 of P1-T12, wider than noted)

**Where.** `20261223130000_14_cron.sql:518`, `delivery.plan`: the ceiling per recipient (60 pushes, 40 emails an hour) counts everything and applies to everything except system items marked critical.

The P5-T01 row says "system alerts unaffected". That is true of critical ones only. `alert_escalated` is always High, and so is every alert of a High rule.

**Steps.** The Team Lead and an employee each wrote 45 remarks on a brand that mention the Business Head. 59 pushes went out. A High system alert after that: push `skip, rate_limited`. In a second run, with 30 pushes and 20 emails by each of the two written straight into the table, its email was skipped too, and so was a third person's critical escalation. A skipped item is not sent later. Each person may cause 30 pushes and 20 emails an hour to one recipient, and 600 and 300 a day, so two can keep this up all working day. The inbox still shows the alert.

**Smallest fix.** Line 518: apply the ceiling only when `p_n.actor_id is not null and not v_critical`. Tried: the High system alert and the third person's escalation go out, a 61st ordinary message does not. A person's critical items keep their own limit of 5 an hour. Do L-4 in the same step, because system items then have no ceiling.

**Decision for L-8:** yes, critical items from people leave the ceiling, and all system items with them.

### Low

- **L-1, audit log before and after.** `20261222133534_05_audit.sql:290` grants the whole table.
  - **How bad.** The Founder, the Business Head and (for its ten configuration tables) the Portal Admin can read both columns directly. The page hides later-hidden columns through `audit_images`; a direct call does not. A production database built from these migrations masks every column that is hidden today from its first row, so nothing is exposed at go-live. It matters each time a column is hidden after that.
  - **Smallest closing.** Revoke `select` on `audit_log` from `authenticated` and grant `id, at, actor_id, actor_role, action, table_name, record_id, ip`. Tried: the entries and `audit_images` still work for the three roles.
  - **What breaks.** Of the functions people can call, only `config_changes` (`20261226210000_36_admin_pages.sql:365`) reads the two columns as the caller. Make it read them through `audit_images`, 200 ids at a time, or make it a definer function with `can_read_audit_content`. Check the column list in `web/src/app/(app)/admin/audit/_lib/load.ts` too.
  - **When.** Before go-live: it is a few lines now, and later it would need a look at old rows.
- **L-2, `documents_complete`.** docs/04 §3 gives the Business Head nothing of `people_private`. In the audit log they read the flag, and which private field changed for whom (`[masked, changed]`). The values are masked. Fix: add `documents_complete` to the masked columns of `people_private`, or let only the Founder and nobody else read that table's entries.
- **L-3, row estimates.** PostgREST answers `Prefer: count=planned` with the planner's estimate, which ignores row security. As the Business Head, with 40 Founder-only requests in the table: rows visible 0, estimate 27. Any signed-in person can ask. Only a rough number, and only after the table was analysed; never who or what. The estimate was read with `explain`, not through PostgREST. Fix: `alter table public.hr_requests alter column founder_only set statistics 0`, then `analyze`.
- **L-4, grouping of escalations (L-5 of P1-T13).** `20261223140200_10_alerts_round2.sql:678`, `alerts.tell` groups by alert. 100 alerts of one rule made 100 notices in 100 groups for the Founder. Fix: for `alert_escalated`, use the group `alert_escalated:<rule_code>`. `delivery.plan` then sends one per group; the inbox keeps all of them.
- **L-5, volume.**
  - One statement by one employee filed 300 HR requests and made 300 notices to HR; the same for the Founder with Founder-only ones. Push and email are capped, the inbox is not. Fix: at most 5 open requests per person, in `private.guard_hr_requests`.
  - `save_meeting` takes at most 50 guests, but a direct insert into `meeting_participants` took 500. The calendar sync invites guests by email (`sendUpdates=all`). Fix: the same limit in `private.meeting_participants_rules` (`20261225080000_27_calendar.sql:187`).
- **L-6, notice and leave.** An employee read "notice, 2027-01-16" for a colleague straight from `people`. `employment_status`, `exit_on` and `probation_ends_on` are open to everyone signed in (docs/04 §6 says so and leaves it for P5). These are the only columns that docs/04 restricts on the pages and that can still be read directly. Fix, if the user wants it: revoke the three columns and give them to HR and the two through a view, as was done for contact details.
- **L-7, a sheet without an approver.** `20261227000000_35_full_rights.sql:465`: with `approver_id` null the first check gives null, not a refusal, so an employee reads "is not waiting for approval" instead of "You cannot decide". Nothing can be approved: the later check refuses (tried). The same slip was already fixed in `joiner_sheet_review`. Fix: `coalesce(me = js.approver_id, false)`.
- **L-8, a test that is missing.** A change that counts a banned Founder as able to sign in passes `access/05`. Add one line for it.

### Known or accepted, seen again

- `ip` in the audit log is what the caller sends in `x-forwarded-for` (P1-T05 L1). It is information, not proof.
- HR writes everyone's costs, their own included (user decision of 23 December gives HR the same right as Finance).
- `integration_connections.secret_ref`, the name of a Vault entry and never the token, is readable by the Founder, the Business Head and the Portal Admin.
- A gap in the audit log's ids tells the Business Head that some entry is hidden from them, not which kind.

## Checked and found right

### 1. The two decisions of 27 December

**HR waits for the Founder.** Besides `access/05` (113 of 113), these ways were tried and led to a request or a refusal, except M-1:

- upsert on an existing row, with `excluded.role` and with `'hr'`; `merge`; an upsert over a current HR person;
- a role in between, then HR; department lead while waiting; leaving and coming back while waiting;
- another email, in other capitals too, alone and together with a new role; `auth_user_id` on insert and on update;
- 30 times asked and taken back; a second request while one waits;
- editing or re-pointing a request, or turning another kind into `hr_role`, as the Business Head, HR and a stand-in;
- a submitted joiner sheet: nobody can change it while the Founder looks at it.

A person who waits is an Employee, reads no private record, no HR request and no setup request, and cannot decide their own. `setup_requests` allows one waiting request per person and kind.

**A request about the Business Head.** Five such requests were written, one changed, one cancelled, one answered. Before and after, all 139 tables and views and every reading function (called with real ids) were compared for seven people: the Business Head, HR, the Portal Admin, a Team Lead and the stand-ins of the Founder, the Business Head and HR.

- Only the writers' own rows changed, plus the notice to a writer that theirs was answered.
- 392 calls with the id of a real request against a random id: no difference in any answer or error text.
- The notice to the Founder has no name and no text. Search finds nothing. Only `hr_requests` got audit entries.
- An update without a `where` changes and counts only the visible rows.
- Time to answer: about 0.1 ms more for a real id than for a random one. Nobody can use it without knowing the id.

### 2. The database by catalogue

| Checked | Result |
|---|---|
| Tables in `public` | 122, all with row security; 122 select, 122 insert, 122 update policies, no delete policy, none for `all`, none `true` |
| Grants without a policy, or tables without one | 0 |
| Delete, truncate, references, trigger for `authenticated` | 0 |
| `anon` in `public` | no table, view, column or function |
| Schemas in the API | `public`, `graphql_public`. `pg_graphql` is not installed in this database. If it is ever switched on, review it first, or take the schema out |
| Views | 17, all `security_invoker` |
| Definer functions in our schemas | 826, owner `postgres`, all with a fixed path that ends in `pg_temp`. Nobody signed in can create anything in a schema |
| Other functions without a fixed path | 0 |
| Functions a signed-in person can call | 298 in `public` (256 definer), 167 in `private`, 18 in `work`; the last two schemas are not in the API |
| Default privileges in `public` | a new function or table is open to `authenticated`, never to `anon`. So each new function needs its own `revoke` |
| Sequences | one usable by signed-in people (`ad_metrics_daily_id_seq`), harmless |
| Realtime | 4 tables: `notifications`, `threads`, `thread_messages`, `message_reactions`, all with row security. `hr_requests` and `people` are not in it |
| Storage | one private bucket, 25 MB, 10 file types; policies ask the thread. Odd paths and topics: refused |
| Cron and Vault | no use for `anon` or `authenticated` |
| `pg_net` | the platform lets `anon` use the schema; it is not in the API, and the cron call is signed (known, P1-T12) |

**Definer functions without a visible check.** Of the 256 in `public`, 242 name the check themselves. The other 14 were read one by one; each asks through a helper: `ask_interview`, `cancel_interview`, `drop_interview_request`, `hiring_interviewers` (`edits_candidate`); `change_person_place` (`person_change_refusal`); `end_loaded_sow` (`loads_sows`); `handover_people`, `manages_brand` (`private.me`); `handover_sections` (`handover_reach`); `refresh_`, `reopen_`, `save_..._summary` and `send_client_report` (`client_report_for`); `remove_holiday` (`writes_holidays`). In `private` 54 and in `work` 17 have none. They are building blocks for policies and triggers, and the API does not reach them.

**Dynamic SQL.** 18 functions use `execute`; 7 of them can be called by signed-in people. Table and column names come from the catalogue or from fixed lists, values go in as parameters. SQL in sheet names, headers, search text, tile names and keys was refused or taken as text.

### 3. Attacks

297 of the 298 functions were called with real ids, 18,020 calls per person, for 20 people. Costs, private details, fees and an HR text carried marks that were searched for in every answer and in all 139 tables and views.

| Goal | Tried | Result |
|---|---|---|
| Salaries, private details | 15 ways each as employee, Team Lead, Account Manager, Portal Admin, Talent | none; costs only to the Founder, the Business Head, Finance, HR; private details only to HR |
| Another client's money | 21 ways as an Account Manager, plus the Team Lead, the Digital Marketing Head and a stand-in | none; service lines come without the fee |
| Approve one's own request | 26 ways: task, leave, access, budget plan, requisition, SOW, review, stand-in | refused |
| Become more | 19 ways each for five roles, and 8 as HR | refused, except what the role may do (own department's lead, allowed domains by the Portal Admin). Two of the 19, changing the token's claims and `set role`, need a direct SQL connection, which the API does not give; the private database let them through |
| Change the log | 8 ways each for seven roles, forged writer and time | refused; the database writes both |
| Stop the alerts | 16 ways each for five roles | refused, except M-2; the Portal Admin may switch off integration rules, as docs/04 says |
| Flood others | 18 ways | M-2, L-4, L-5; the rest refused or capped. Five of the 18 failed on a mistake in the probe and prove nothing |
| Left an hour ago | every function, every table and view, an update on every table | no row, no change; only fixed lists come back |

### Tests and mutants

Ten test files on a fresh database: 479 tests, all pass (`access/02`, `access/05`, `rls/00` to `03`, `rls/45`, `helpers/00`, `delivery/04`, `delivery/qa_p1t12_r3_probes`).

| Mutant on `access/05` | Caught |
|---|---|
| The trigger does not watch `exit_on` | yes, 2 tests |
| An HR person who comes back stays HR | yes, 2 tests |
| A banned Founder counts as able to sign in | no (L-8) |
| The update policy lets HR and the Business Head at Founder-only rows | no, but the write check and the select policy still stop it |

## Not checked

- The web, the edge functions, headers, jobs and speed: the other reviewer.
- The real sign-in service, PostgREST, Realtime and Storage. Grants of the hosted project should be compared once with the table above after the first deploy.
- The full test suite: it runs in CI.

(First look: FAIL.)

# Second look

Head c4e0d294, 27 December 2026, 153 migrations on a fresh private database, removed afterwards. Only the fixes were checked. The fixes are in `20261227002000_40_security_fixes.sql` (called "40" below) and `20261227001100_35c_founder_decisions.sql`.

**Result: FAIL, for one thing, R2-1.** M-1 and everything about access and the audit log are closed. The new grouping of escalations can drop the only push, email and digest line about an alert that somebody must act on. It is a delivery fault, not an access fault. It counts as FAIL here because the check asked for exactly this, and because the fix brought it in: before it, those messages went out. My own proposal for L-4 ("one per group; the inbox keeps all") was the wrong one.

| Item | Result |
|---|---|
| M-1, time zone | closed |
| HR approval, leavers and stale requests | right |
| M-2, ceilings | closed |
| Grouping of escalations (L-4) | **R2-1, Medium, delivery** |
| L-1, L-2 audit log | closed |
| L-3, L-5, L-7, L-8 | closed |
| L-6, notice and leave | open user question, marked in docs/04 |

## R2-1 (Medium, delivery): a grouped escalation is dropped for good

**Where.** 40:74 `delivery.escalation_told`, and 40:98 in `delivery.plan`. An escalation is skipped with `grouped` when a newer one of the same rule and severity exists, or when one went out in the last hour. A skip is final. The digest lists only what was held back as `rate_limited` or `actor_limited`, and its alerts section lists only alerts the reader owns; an escalation goes to somebody who is not the owner.

**Run, with `delivery.claim` and set times:**

| Case | What went out |
|---|---|
| Alerts 1 and 2 of one rule escalate a second apart. Alert 2 is cleared or read before the job runs | nothing for either: 1 is `grouped` behind 2, 2 is `read` |
| Alert 3 goes out at 15:01. Alert 4, another record of the same rule, escalates at 15:10 | nothing for 4, not five hours later and not in the next digest |
| Two at night in quiet hours, the newer one read in the inbox at 7:00 | nothing in the morning for the older one |
| Critical spend cap of two brands ten minutes apart (`alerts.tell_ads_head` uses the same kind) | the Digital Marketing Head gets no email about the second brand |

The inbox line stays in all cases. `delivery/05_round3` pins the second case as intended ("another one within the hour waits in the inbox").

**Smallest fix, tried on the database:**

- A newer one counts only if it still can go out or went out: on this channel it was sent, or it is waiting or being sent and is neither read nor done.
- When one went out within the last hour, **hold** until that hour is over instead of skipping (`o_action := 'hold'`, `o_due` = last sent + 1 hour).

With both, all four cases send what was missing, and seven escalations at once still make one push and one email. Not tried: the ones grouped behind a newer message should also be in the digest, because the message that goes out names one alert only. Add `grouped` of the kind `alert_escalated` to `delivery.held_back`.

## 1. M-1

- **My two ways, again.** With the setting's day at 26 December (Honolulu, Pago Pago), the person added as HR after their last day is an Employee without access. The HR person who left yesterday has no access and reads 0 private records.
- **A setting that is a day ahead or a day behind.** Kiritimati is a day ahead only after 15:30 India time, so `work.local_date` itself was moved by a day each way. Nobody added under it became HR.
- **All access, one fingerprint.** For 22 people: role, visible brands, contracts, tasks, projects, people, leave, invoices and private records, units and departments, who they cover for, which brands they may edit. With a leaver of yesterday, a last day today, and covers that ended yesterday, end today and start tomorrow. The same under all four zones. As a control, moving `private.today()` by a day changes it.
- **By query, not from the builder's list.** No policy and no view reads the setting. Every function that compares `exit_on`, a cover's days or `brand_members.to_date` to decide access uses `private.today()`. Grants of units, departments, brands and projects end at a time (`expires_at > now()`).

What still follows the setting where a right hangs on a day. None of it opens a record that was closed, except `team_away` by a day or so; accepted:

| Function | What moves by a day |
|---|---|
| `private.guard_leave_requests` | when a person may no longer cancel their own approved leave |
| `public.team_away` | how far back approved leave is shown (about a month) |
| `public.remove_holiday`, `private.sow_from_file` | the limits of 7 and 30 days for taking something back |
| `private.guard_daily_updates` | which day an update may be submitted for |
| `private.on_brand_now` | only the onboarding checklist and its alert |

## 2. The HR approval

| Tried as the Business Head | Result |
|---|---|
| Added after the last day, then the exit day removed (directly and with `set_person_exit`) | Employee, no request; asking for HR then makes one |
| The same, with a new exit day and HR in one write | Employee, request waits |
| HR for somebody still away | refused: bring them back first |
| Added with the last day today | Employee, request waits |
| A leaver the Founder added as HR, exit day moved ahead | Employee, request waits |
| Request waits, the last day passes, the Founder approves the stale request, then brought back | HR without access while away; back as Employee, and a new request waits |
| Request waits, the person is marked as left, the Founder approves | refused: the request ended by itself |

## 3. The ceilings

- After 60 pushes written by people, a High system alert and a third person's critical escalation go out. System items stop at 60 pushes and 40 emails of their own, and High ones are not held back by normal ones (`delivery/05_round3`, 68 tests).
- A person's critical items: 5 an hour to one recipient, as before.

## 4. The audit log

- `select before`, `select *`, a filter on `after`, sorting by `before` and `to_jsonb` of the row: refused for the Founder, the Business Head, the Portal Admin, HR, an employee and a leaver. The other columns answer as before.
- `config_changes` and `audit_config_entries`: rows for the Founder, the Business Head and the Portal Admin; none for the other 11 roles and a leaver; none for another table or for null.
- `documents_complete` reads `[masked]` or `[masked, changed]`, old entries too. Which field changed is still visible; fine.
- 18,021 calls each as the Founder, the Business Head and the Portal Admin: no function fails on the closed columns. The audit page was read, not run.

## 5. The Lows

- **L-3:** the estimate for Founder-only requests is now half of all rows, whatever the truth is. The estimate of all rows stays; accepted, as docs/04 says.
- **L-5:** the 21st waiting request is refused, in one statement and as a Founder-only one; HR can still answer at the limit. The 51st guest is refused on a direct insert, and when a person's line is turned into a guest's. Cancelling and asking again starts a new 20; accepted.
- **L-7:** an employee gets the same refusal for a sheet without an approver, a draft and an unknown id. **L-8:** in `access/05`.
- **R2-2 (Low, test only):** `audit_config_entries` without its check passes `access/06`, because line 32 joins `audit_log`, which hides the rows itself. Count the function's own rows instead.

## Tests and mutants

17 files, 1,053 tests, all pass: `access/02`, `05`, `06`; `rls/00` to `03`, `23`, `45`; `helpers/00`; `auth/auth_hook`; `delivery/04`, `05`, `qa_p1t12_r3_probes`; `calendar/01`; `handover/01`; `triggers/audit`.

| Mutant | Caught |
|---|---|
| Somebody added as HR after their last day stays HR | yes, `access/05`, 2 tests |
| `audit_config_entries` without `can_see_audit_row` | no (R2-2) |

Not checked: the real sign-in, API and realtime services, and the full suite, as in the first look. After R2-1 only `delivery.plan` and its helper need another look.

(Second look: FAIL, for R2-1.)

## Last look at R2-1 and R2-2

Head efd32d84, same day, 153 migrations on a fresh private database, removed afterwards. Only `delivery.plan`, its helpers, `delivery.held_back` and `delivery.claim` were looked at.

**Result: FAIL.** R2-1 and R2-2 are fixed as written. But the messages that are now held use up the places in each dispatch run, so many waiting escalations stop every push and every email for everybody.

### R3-1 (High, delivery): one employee can stop all push and email, critical messages included

**Where.** `delivery.claim` takes the oldest due notifications first, 100 at a time (`20261223130000_14_cron.sql:641`). The new `delivery.escalation_turn` holds an older escalation for one minute while a newer one waits (`20261227002000_40_security_fixes.sql:102`). A minute later the same old ones are due again and are taken first again. A held one is no result, so the run ends (`functions/dispatch/handler.ts:129`). The newest, which alone may go out, stands at the end of the queue and is never reached. Nor is anything written after them.

**Steps, all run:**

- **By one employee.** 300 blockers on a brand they work on, in one statement (accepted). The rule `blocker_unowned` raised 301 alerts and escalated them to the Operations Head. After that, 30 dispatch runs, one a minute with up to 2.5 s of delay: **nothing went out to anybody**, a critical message to the Head of Sales included.
- **By a bad day.** 100 alerts that escalate to three people: 45 runs, nothing sent.
- **150 waiting.** Nothing in 8 runs exactly a minute apart. It went out as soon as one run came a little less than a minute after the one before. So between 100 and 200 it is a delay of some minutes, by chance; above 200 it does not end by itself.

After 24 hours such messages are given up as `expired` (read in `delivery.plan`, not run). The digest has a job of its own and still lists what waits. Before this fix the old ones were skipped at once, so the queue moved on.

**Smallest fix, tried on the database.** In `delivery.claim`:

`order by (x.priority = 'critical') desc, greatest(x.created_at, x.push_next_at, x.email_next_at, x.whatsapp_next_at), x.id`

Whoever was looked at goes to the back of the queue, and critical ones come first. With 300 waiting: the critical message goes out in the first run, one message for each of the three people in the second. My cases and all seven delivery test files run (380 tests) pass with it. It wants a test with more than 200 waiting; `delivery/05_round3` claims 500 at a time and has 204, so it does not see this.

### The cases

| Case | What was told |
|---|---|
| My four cases again | each alert goes out; the critical ones of two brands each at once |
| Two workers at the same moment, 60 messages, small first batch | one push and one email for each of two people, no double |
| Over the night: one at 20:30, then 20:40, 02:00 and 07:59 | the first at once; at 08:00 one message, "2 more alerts of ..."; the other two in the digest |
| Push muted, email muted, or no device | the other channel, once; the counted one is in the digest |
| Both muted | only the inbox; the person's own choice |
| Fails three times, then goes | once, at the fourth try; the older one is counted in it |
| Fails four times on both channels | the older one goes out itself a minute later; the failed one stays in the inbox only (R3-2) |
| Thirty alerts of one rule in ten minutes | 2 pushes and 2 emails in all; 28 counted, listed in the digest |
| High rises to critical while it waits | goes out, but at the end of its hour and not at once (R3-3) |
| Medium rises to high after a newer high one went out | not counted by that one, but marked as told; it is in the digest |
| A stand-in | gets their own and the covered person's as one message; both have the counted ones in their digests |
| Digests of the next mornings, 29 counted | 10, 10 and 9 on three working days, then none; no alert twice |

So with fewer than 100 waiting, every alert is told at least once by push, email or digest, except R3-2 and somebody who muted both. The most one alert got was one push, one email and one digest line.

### Low

- **R3-2:** a message that failed for good on every channel is not in the digest. This was so before, for every kind. Fix: let `delivery.held_back` list `failed` too when no channel sent it.
- **R3-3:** an escalation that already waits keeps its time when its alert becomes critical, so it can be up to an hour late. Fix: hold for at most five minutes at a time, or clear the time when the severity changes. With shorter holds the new order above is needed all the more.
- **R2-2 is closed:** the test counts the function's own rows.

### Tests

`delivery/02` to `05`, the three `delivery/qa_p1t12` files and `access/06`: 407 tests, all pass, as committed and with the new order. No mutants this time. The real dispatch function was read, not run; its loop was repeated in SQL.

After R3-1 only the order in `delivery.claim` needs a look, with 300 waiting.

FAIL
