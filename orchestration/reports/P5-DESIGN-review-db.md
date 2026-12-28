# P5 design round: independent review, database and access

Head `f363fbfa` (branch `p5-rev`) against `p1-foundation`: the 14 migrations 20261228010000 to 20261229021000 and their tests, 28 December 2026. Nothing was fixed or committed.

**Verdict: FAIL.** 1 blocker, 1 major, 3 minor. Both serious findings are in one function, `performance_people()`.

"Tried" = run as the role in a private database (`kdb-rvd`, removed afterwards), rolled back. "Read" = seen in the code only.

## Blocker

### B1. The score can be worked out from `performance_people()` by people who may not read it
`performance_scores()` itself holds. But `performance_people()` (20261228041000, part B) returns the raw sums of the same 30 days the score is made of, and the formula stands in docs/02 F19 and in the training pages.

**Probe:** every person got different sums; as each role I put the columns of `performance_people()` into the formula and compared with `kpi.person_score`.

```
 who     | people | score worked out exactly | of these, score closed to the caller
 founder |   14   |   14                     |  0
 bh      |   13   |   13                     |  1   the other Business Head
 bh2     |   13   |   13                     |  1   the first Business Head
 hr      |   13   |   13                     |  3   both Business Heads (58, 74) and the other HR person (68)
 dmh     |    2   |    2                     |  2   a Team Lead, an employee
 hos     |    3   |    3                     |  3   Account Manager, Sales executive, Sales Ops
 tl      |    1   |    1                     |  1   an employee (74, real score 74)
 the other seven roles: no rows. Nobody has a row about themself.
```

**Is it written down as intended?** Only in part.
- docs/04 note 25 says the rates "stay readable for whoever reads that person's scorecard anyway", and P5-L5-build.md says the number can then be worked out. The user's answer to Q-48 says "nobody else does", and does not mention this way round it.
- The reason holds for employees only. EMP-01 to EMP-04 are on an employee's scorecard. For the other 13 roles there is no EMP KPI (tried with `kpi.scorecard_list`), so for a Business Head, HR, a Team Lead or an Account Manager this function is a **new** source, not something the reader had "anyway".

**Smallest fix** (new migration, `performance_people()` only): give the sums (`tasks_due` to `unknown`) only where `private.reads_score_of(s.id, s.role)` is true; otherwise null, and the page says "not shown". That also takes the rates of their own people from Team Leads and heads. If those should stay, the user has to say so, knowing that a manager can then work the score out; the Business Head and HR rows should be closed in either case. Correct note 25, and add a test that tries the sum as every role: `kpis/40_performance` looks only for a column name and an order.

## Major

### M1. `performance_people()` gives HR the task counts of everybody (question of the web reviewer: yes)
docs/04 §3, row "Tasks and projects": HR has none. The function is `security definer` and counts `tasks` for everybody in the scope, which for HR is the whole company.

**Probe:** `open_now` and `overdue_now` against the tasks the caller can open with the same statuses.

```
 who     | people | open told | open they can open | overdue told | overdue they can open | people whose work they do not read
 founder |   13   |  28       |  28                |  8           |  8                    |  0
 bh      |   12   |  27       |  27                |  8           |  8                    |  0
 dmh     |    2   |  10       |  10                |  3           |  3                    |  0
 hos     |    3   |   9       |   9                |  2           |  2                    |  0
 tl      |    1   |   7       |   7                |  2           |  2                    |  0
 hr      |   12   |  27       |   1                |  7           |  0                    | 11
```

- **Only HR gets more.** For every other role the numbers are those of the tasks they can open.
- It covers every role, the Business Head and the heads too. No titles come out.
- Nearest precedents: EMP-07 (late work, on employees' scorecards, which HR reads) and `/handover`, where HR sees a number of tasks. Neither gives open and overdue of everybody. `departments_overview()` and `department_team()` give HR nothing.
- `kpis/40_performance` pins it ("HR gets the numbers and no title"), so it was meant, but docs/04 does not say it.
- `update_today` is within docs/04 (HR: "submitted or missing"), and the review columns ask `can_see_performance_review_row`.

**Smallest fix:** in the same function, `open_now` and `overdue_now` null unless `public.can_see_person_work(s.id)`. Or the user allows it and docs/04 says so.

## Minor

### m1. Emails that came back are forgotten by the 24-hour count
`private.record_email_failures` empties `email_sent_at`, and `delivery.email_used` counts by that column. The email had already used the plan's credit. The migration says "never more than the limit in any 24 hours".

```
 limit 10, 20 ordinary emails:  first claim 8, reported sent, email_used = 8
 the webhook says all 8 bounced: email_used = 0
 second claim 16 minutes later:  8 more, so 16 went out in 24 hours with a limit of 10
```
It needs many bounces on one day, and only notifications and digests are affected (client reports keep `sent_at`; read). **Fix:** `email_used` also counts emails that failed with bounced, bad_address, blocked or not_taken, by a time that stays.

### m2. Weights that people set no longer add up to 100 after the migration
Retiring SOP-05 and ADS-04 leaves their weight out. Tried on a filled database: Sales Ops show 80 of 100, Performance ads 60 of 100, and nobody is told. Setting new weights works. No effect where no weights are set yet. **Fix:** a line in the release notes, or a notice on "Targets and weights" when the sum is not 100.

### m3. A pitch can be logged where it means nothing
As Head of Sales: a pitch to our own brand (`kind = 'internal'`) and one dated 1900-01-01 were both accepted. Matrix and "Pitch next" are for client brands only. **Fix:** two checks in `private.guard_service_pitches`.

## For the web reviewer's M1 (brand card adds Meta and Google)
Confirmed by reading: in `home_brands_cards` the step `ads` groups by `brand_id` only, so ROAS and cost per lead are one number over all platforms. The fix has to start in SQL. Not tried, and not counted again here.

## What holds

**1. Score, apart from B1 (tried).** Three roles get an answer. Founder: all; Business Head: no Business Head; HR: no Business Head and no HR person; nobody themself. `kpi.people_work` and `kpi.score_rule()`: 42501 for all 14 roles. Not in realtime (4 tables, none of them these); only four functions name the sums or the formula. Covers, grants, being the manager and the audit log: `kpis/40`, 45 of 45.

**2. Money (tried).** 44 calls as 14 roles, with marked amounts in contracts, lines, deals, projects, invoices and ads, and null, negative, 2147483647, infinity and foreign or unknown ids as arguments.
- `home_fee_months`, `home_cross_sell`, the tiles `spend-today`, `brands-active`, `unit-people`: Founder and Business Head only.
- `home_brands_cards`: no fee for anybody; Sales Ops and Finance get no ads; asking for all brand ids gives nobody one more brand.
- `service_pitches`: Founder, Business Head, Head of Sales, the Account Manager, Finance. `sales_funnel`: refused for the seven roles without deals.
- `ads_accounts` and `ads_totals`, which were rewritten, give each role exactly the brands of `can_see_brand_work`.
- Project values: Founder, Business Head, Account Manager.
- `department_deliverables` was only tried for its refusals here, because my database had no lines; what it gives each role is in `look/01`, which passes. Creators' fees: no new function returns them (read).

**3. Operations Head (tried).** Assigns people of Agency and Studio where the brand has a live line; refused for AI and Tech (no line), HR, Finance, Sales, Management, an inactive unit, themself, the Founder, `account_manager`, a wrong department, and moving a membership to a brand without a line. Edits no brand, reads no contract. Whoever covers for them, or has a grant for the unit, assigns nobody. The four units have the decided names.

**4. Functions and tables (tried).** Every `security definer` function in our schemas has a fixed `search_path`; none in them can be run by `anon`. Both new tables have RLS and explicit select, insert and update policies. The only policies that allow a delete are pg_cron's own two.

**5. The rest.**
- **Joiner versions:** an old, missing or shortened version is refused with 55000 and changes nothing (`triggers/joiner_versions`, 29 of 29).
- **`ad_replacement_due`** (tried): Monday to Saturday of that week, one weekend and one holiday skipped, a bad setting falls back to 5; seven roles, null for the others.
- **Jobs** (tried): 20 commands with the 15 minutes, none that works in the database without.
- **Brevo queue** (tried): the three claims and `email_not_delivered` for `service_role` only; null, a non-list and 1001 rows are refused; odd rows and unknown ids do nothing. Critical first, held emails and repeated answers: `delivery/10_brevo`, 57 of 57.

**6. Filled database (tried).** 182 old migrations and the seed, then contracts, lines, invoices, projects, ads, handoffs, alerts, weights, an old KPI number and target, emails in flight and two joiner sheets; then the 14 files.
- All 14 applied without an error. Every row of `public` and `kpi` was compared before and after: only the branch names, the names of the sheet templates, `retired` and three new keys in `page_owners` changed. No row was lost, and page owners chosen by people stayed.
- Emails in flight are claimed afterwards; `kpi.compute_all()` has no failures.
- To know: `seed/reference.sql` puts a department's own name back to ours (tried: "Our own name for creators" became "Influencers"). It did that before this round too.

## pgTAP
All 217 files once on a fresh database, in two parts at the same time. My probes ran beside them, which can have caused the deadlocks.

```
kdb summary: files=109 tests=8869 failed_files=2     auth/session_check #10 (known gap); kpis/06_home: deadlock detected
kdb summary: files=108 tests=10631 failed_files=1    kpis/40_performance: deadlock detected
again, alone:  ok kpis/06_home.test.sql plan=61 ok=61     ok kpis/40_performance.test.sql plan=45 ok=45
```

## Not checked
- The real Supabase stack: sign-in, realtime and storage are stand-ins here; pg_cron ran no job, so the 15 minutes were not seen at work.
- Brevo itself and the edge functions (`email-webhook` was read, not run).
- Speed, and two people pressing at the same moment (row locks and the email lock: read only).
- The jobs being scheduled again on staging or production: my database had no environment set, so nothing was scheduled.
- The numbers of the 12 new KPIs beyond their own tests; mutants; the pages.

FAIL
