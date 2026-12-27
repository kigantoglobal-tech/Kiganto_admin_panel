# P2-T11 build report, round 1

Full rights for the Business Head and the Founder (user decision, 2026-12-25). Branch p2-t11, made from train-2. Committed as `de7e4af`; round 2, part one, is at the end.

**For the merge**

- One migration, `20261227000000_35_full_rights.sql`. No table or column changes, no notification kind, no alert function. **Types need no regeneration**: the two new functions are in `private`, and no public signature changed.
- It changes existing functions **in place, line by line**, and stops with the function's name when a line is not found. So it keeps whatever the branches before it gave those functions, and it must stay the last one by name. If a branch rewrites one of those lines later, the migration stops: adjust the line there.
- The rule is in two functions: `private.holds(roles)` (the caller has one of these roles, or is one of the two) and `private.approves_own(person)`. In the web: `isTop()` in `web/src/lib/top.ts`. New modules ask these.
- docs/04 §3: the two columns and note ¹⁵ (the docs are written by hand; `spec.py` holds no role matrix).

## What they could before and can now

"Both" is the Business Head and the Founder. Everything goes through the guards, history, version checks and money rules of the roles that wrote it before.

| Module | Before | Now | Where |
|---|---|---|---|
| Sales pipeline: deals, calls, growth plans, proposals | BH wrote, Founder read | both write; Founder also routes leads, marks duplicates, sets the Account Manager, closes Meta leads, changes the company name after signing | `can_edit_opportunity`, `opportunities` policies and AM trigger, `guard_leads`, `keep_company_name`, `close_meta_leads`; `salesAccess`, `Onboarding.data.ts` |
| Contracts and fees | BH wrote, Founder read; GST rate and payment terms were Finance's | both write, those two included | `contracts`, `contract_services` policies, `guard_contracts`, column rules |
| SOW | read and approve | write and approve, their own too | `can_edit_sow_for` (lines and items follow) |
| Invoices and payments | read | write in full, as Finance | `writes_billing`, `can_edit_invoice`, `can_edit_invoice_for`, `invoices_update`, payments in the column rules; `billingAccess` |
| Onboarding, client issues, brands, links, contacts, access | wrote | the same | no change |
| Deliverables | read | correct the count of any department, this month and last | `can_correct_deliverable` |
| Content, social accounts, QC lists | read | write; owner, designer, QC, client approval | `can_edit_brand_work`, `guard_content_items`, column rules, `qc_templates` policies |
| Ads, tracking, change log | read | write; priority; caps, budgets and owner once the ads pages are merged | `can_edit_brand_work`, column rules; `can_set_ad_limits` and `ad_account_rules` when they exist |
| SEO | read | write, as the Team Lead | `can_edit_brand_work`; `canAddSites` |
| Influencer: creators, campaigns, outreach | read | write; fee, approval, disclosure | `can_edit_influencer_pool`, column rules; `teamLead`, `filesCampaigns` |
| Studio, category list | read, BH approved some | write, own an item, review any | `can_review`, `guard_studio_items`, `studio_item_reviewers`, `studio_categories` policies; `filesStudioItems`, `editsCategories` |
| Competitors, recommendations, budget plans, report summary | BH wrote, Founder read; neither approved a budget | both write and approve | `can_edit_insight`, `can_approve_budget_plan` |
| Projects, milestones, releases, incidents, defects, evaluations | BH wrote, Founder read | both write, lead, approve, own a project | `can_edit_project`, `can_write_project`, `leads_tech_project`, `is_project_worker`, `approves_own`; `offersNewProject` |
| Tasks, templates | BH wrote, not as approver of their own; Founder read only and could be given no task | both write, may be assignee or reviewer | `can_edit_task`, `can_write_task(_columns)`, `can_be_task_reviewer`, `guard_tasks`, `work_tasks_flow`; `tasksAccess`, `availableMoves`, `promoteKinds` |
| Blockers, handoffs | BH wrote, Founder read | both write, both sides | `can_edit_blocker_for`, `can_edit_handoff_for`, `can_write_handoff`, `handoff_side` |
| Weekly summaries | read | write for any department (not one a Team Lead already sent) | `can_lead_department` |
| Daily updates | read; own | the same | no change |
| People directory | read | write, as HR; also the manager of a Team Lead or head | `people` policies, `guard_people(_self)`; `PersonForm` |
| Joiners, setup requests | read; decided what was sent to them | fill and create sheets (any role, at once), file and decide any setup request | `joiner_setups`, `setup_requests` policies, `create_joiner`, `make_person`, `joiner_checks`, `decide_*`; `JoinerSetupPanel` |
| People costs | read | write | policies |
| Leave | BH decided their line, Founder a part of it | decide for everyone but themselves; ask for someone; cancel started leave; holidays | `can_decide_request_of`, policies, `guard_leave_requests`, `leave_facts` |
| HR requests | read the status | read the text, answer | `hr_requests_hidden`, policy |
| Policies, joining checklist | no | assign, correct, tick | policies, `assign_policy`, guards |
| Performance reviews | read | write, be the reviewer, submit in the reviewer's place; never their own | `can_write_performance_review`, `can_be_performance_reviewer`, guard |
| Hiring | BH wrote, Founder read | both write | `can_edit_requisition`; `private.runs_hiring` when hiring is merged |
| Access requests | BH decided all, Founder a part | both decide all but their own | `can_decide_request_of` |
| KPIs, targets, decisions, alert rules, settings | wrote | the same | no change |
| Sectors, services, email domains, home page layout | part | write | policies, column rules; `editsHome` |
| Integrations | read | set up, disconnect; the token stays in Vault | policies; `integrationsAccess` |
| Imports | brands, brand members | every sheet but `people_private` | `import_may_load`, `SHEETS_BY_ROLE`, `spec.py` (README of the templates) |
| Audit log | Founder read | both read; nobody writes | `audit_log_select`, `can_see_audit_row`, `can_read_audit_content`; menu |

## Exemptions from "who did the work does not approve it"

Both approve their own: SOW; budget plan; content, creator and ad creative reviews; studio item (review and handover check); task (approve, close, cancel, reassign, move the due date); handoff (accept, confirm the notes); milestone; AI and Tech project proposal; joiner sheet and setup request (also in place of the approver who was asked). Tasks, handoffs, joiner sheets and setup requests were not in the brief's list of examples; I read "keep one thing" as naming the only exceptions.

**Kept:** nobody decides their own leave, HR request, access request or performance review, a setup request about themselves, or is their own reviewer.

## Still refused, tested (`access/03`, `access/04`)

`people_private` (read, function, write, import) and files on a person or a joiner sheet; other people's daily updates; any change of the audit log; deleting from any table, for all 14 roles; measurements, synced rows, runs, counts, times, statuses of a connection; the token store; a signed SOW; a cancelled payment; an acknowledged review; making someone Founder or Business Head (Founder only, by the existing function); their own row; the work email of someone who signs in already.

Two rules I added because these rights are new: a manager must hold a managing post and may not report to the person (`private.manager_fits`; no circle was possible before, since nobody could change a head's manager), and the work email rule above, which only bound HR.

## Found while building

Widening the joiner sheet also opened the files attached to it (a passport scan is the example in `rls/24_security_r2`) to both. `can_read_record_content` now keeps a sheet's files and remarks with HR.

## Changed pins

45 existing database test files. Every changed line says P2-T11, except `competitors_budget` (four lists of people, with 1 or 1 and 2 added). In the matrix tests only the Founder's and the Business Head's columns changed; a script refused any other difference.

| Files | Pins |
|---|---|
| `rls/30_role_founder`, `rls/31_role_business_head` | 150 and 114 |
| `rls/10` to `rls/29` | about 307 lines in 19 files, among them D-4 (the Founder decides access and leave), D-2 (imports), the column rule table, I-2 (the HR request's review in the audit log) |
| `rls/qa_p1t04b_probes` 10, `rls/90_perf` 2 | who may change which column; the audit policy; the md5 of `can_read_record_content` (its set-form copies cover tasks, brands and projects only, so none had to follow) |
| `triggers/work_tasks` | D13 turned round: the Founder files, moves, edits, is given and reviews tasks |
| `triggers/`: influencers 15, seo 13, people 8, tech 5, competitors_budget 5, deliverables 5, studio_items 4, lead_intake 4, qa_p1t14 4, tech_approval 2, sales 2, onboarding 2, billing 1, brand_edit 1, joiner_setup 1, work_updates 1 | who may |
| `imports/` 2, `integrations/01`, `access/01`, `threads/10` 2 | who may; the text of the audit policy |

Web, 19 test files: role lists and the "reads only" cases of these two, in integrations, role profiles, billing, people, sales, onboarding, studio, tasks, tech, promote, menu. The word tests for the database's Founder refusals in `tasks-lib` went with the refusals. e2e: `f-integrations` said the Business Head has no button.

## New tests

- `access/03_full_rights_matrix` (347): 172 statements, each run as all 14 people. The answers of the 12 others were measured on a database built from train-2 **without** this migration, by the same statements. It holds before and after hiring and the ads pages are merged; one line allows for hiring taking a candidate's details from HR.
- `access/04_full_rights` (94): the rules behind it.
- `web/src/lib/top.test.ts`; one test in the joiner panel; one for task moves.
- `web/e2e/f17-full-rights.spec.ts` (e2e41): written, typechecked and linted, **never run**. It runs in GitHub.

## What each branch must add

**Tried on a database, not only read:** p1-foundation (54a13df, with SEO and hiring), the two ads migrations of p3-t04 (2432b57) and this migration, 115 files. It applies, `access/03` and `access/04` pass there, and no column rule names an owner without these two. In the three test files below **only** the Founder's and the Business Head's answers differ (checked by a script).

On that merged set I ran only `access/03`, `access/04`, `triggers/ads`, `triggers/hiring` and `triggers/seo`, not the whole suite. Run the full suite after the merge. Files changed on both sides, so where conflicts can come:

- with p1-foundation: `rls/16`, `21`, `22`, `27`, `28`, `29`, `qa_p1t04b_probes`, `triggers/seo`; docs/02, 04, 08; `spec.py` and `templates/import/README.md` (regenerate it); `agency/seo/_lib/data.ts`; `admin/integrations/page.test.tsx`;
- with p3-t04 also: `rls/90_perf`, `imports/brand_uploads`.

**SEO (P3-T06, merged)**

- Database: nothing. Everything goes through `can_edit_brand_work`.
- Web: `canAddSites` in `agency/seo/_lib/data.ts`: keep this branch's version (it asks the role; the database would now always say yes). It is the only SEO page file changed on both sides.
- Tests: `triggers/seo` 18 lines: 1, 3-6, 26-31, 48-54. 13 of them are changed in this branch's older copy; take their file and put 1 for the first two people where the Digital Marketing Head has 1, 42501 where he has 42501.

**Ads pages (P3-T04)**

- Database: nothing more. When its functions exist, this migration widens `can_set_ad_limits`, the time zone line of `private.ad_account_rules` and its two `ad_accounts` lines in `column_guard_rules` (caps, budget, targets, objective, owner). Without that these two could enter an account and not set its cap.
- Web: `WRITERS` in `agency/ads/_lib/model.ts` gets `...TOP_ROLES`; `setsPriority={me.role === "team_lead"}` in `agency/ads/[id]/page.tsx` becomes `me.role === "team_lead" || isTop(me.role)`.
- Tests: `triggers/ads` 7 lines: 7-9, 11-14; `_lib/ads-lib.test.ts` (who enters accounts).

**Hiring (P4-T07, merged)**

- Database: nothing more. When it exists, this migration adds the Founder to `private.runs_hiring`; statuses, moves, details, interviews and interviewers follow from it and from `can_edit_requisition`.
- Web, `hiring/_lib/model.ts`: `raisesRequisitions` and `runsHiring` get `isTop(role) ||`. `hiring/_lib/data.ts`: the owner list `.in("role", ["talent", "business_head"])` gets `"founder"`, since the database accepts him now.
- Tests: `triggers/hiring` 12 lines: 12, 13, 38, 57-60, 66, 67, 84, 115, 169 (the Founder only). `hiring-pages.test.tsx`: "HR and the Founder read an open one and change nothing" (the Founder leaves the list) and "the details are edited by Talent and the Business Head only".
- docs/04: the Hiring row becomes `RW, approve` for both; note 14 (a) says "Talent and the Business Head" where the Founder is now included.

**Content (P3-T05), still changing**

- `private.guard_content_items` keeps the line `public.my_role() is distinct from 'team_lead'`; this migration changes it. Still to add: the same line to `not private.holds('team_lead')` in `private.guard_qc_templates` (without it these two **skip that guard**) and in `public.use_qc_template`; `'founder', 'business_head'` in the owner and designer roles of `guard_content_items` and the owner roles of `guard_social_accounts`; `content_item_reviewers`: `where (private.approves_own(p.id) or p.role = 'team_lead' and ...)`.
- Web: `writesContent` and `isLead` get `isTop(role) ||`; `teamLead` in `content/[id]/page.tsx`, `edits` in `checklists/page.tsx`, `owners` in `new/page.tsx`, the owner roles in `_lib/data.ts`.

**Client reports (P3-T09).** Nothing: its functions ask `is_top()`.

**Handover (P4-T09).** `private.handover_kinds()`: `founder,business_head` in the role lists that lack them (project, project member, Studio, campaign, content, ads, SEO, task review, performance review). **To test after the merge:** "the Business Head cannot move Studio, campaign, content, ads or SEO work" should solve itself with the policies here. The menu entry lists both here already.

**KPI targets (P4-T04).** Nothing (`can_edit_kpi_scope` had both).

**Reviews (P4-T05, just started).** Ask `can_write_performance_review` and `can_be_performance_reviewer`; if submitting becomes a function, let `is_top()` submit for the reviewer and refuse the person's own.

**KPIs (P4-T02, P4-T03).** `private.accepts_milestones` must stay the version of P4-T08 (it asks `approves_own`).

## Defaults used: TODO(user question, 2026-12-26)

1. **The text of an HR request** was between the person and HR. Both read it now, because answering needs it. The forms say so to whoever writes one. A complaint about one of the two is read by both.
2. Only the Founder makes a Founder or Business Head, or changes the record of one (as before).
3. A lead still goes to a Sales executive or the Head of Sales; the list does not offer these two.
4. A person they add needs no second approval; HR adds the private details afterwards.
5. Remarks and alerts on a person stay HR's.

## Commands and output

```
kdb.sh up t211 (final tree)   kdb-t211 ready: 112 migrations
kdb.sh all t211               files=146 tests=14984 failed_files=4
  auth/session_check          40 of 41: #10, the known stand-in gap
  rls/10_org, rls/90_perf, rls/qa_p1t04b_probes
```

The last three held pins I had missed (2, 2 and 10 lines). After changing them I ran those three files again: 98, 53 and 36, all pass. `all` was not repeated after that, and no SQL outside those files and `access/04` (two tests added, 94 pass) changed. An earlier `all` had been stopped part way and is not counted.

```
merged preview: p1-foundation + ads pages + this, 115 migrations
  access/03 347 ok, access/04 92 ok
  triggers/ads 7, triggers/hiring 12, triggers/seo 18 to change (listed above)
```

Mutants, four, on the database only: the Head of Sales counted as one of the two (18 tests fail); one's own leave may be decided (survived at first, because the policy refuses it as well; a test of the rule itself was added, 2 fail); a joiner sheet's files open to whoever fills it (1); the email of a person who signs in may change (2).

```
pnpm typecheck      ok
pnpm lint           ok
pnpm format:check   All matched files use Prettier code style!
pnpm test           1 failed | 2481 passed (2482), 165 files
  src/client-values.test.ts timed out after 5 s with the PC under load; run alone: 2 passed
import/handler.test.ts (Node shim)   32/32 passed
python spec/spec.py                  no further change
```

## Not done

- No page to edit the Founder's or the Business Head's own record; `edit_top_person` exists without one, as before.
- `/admin/audit`, `/agency/content`, `/agency/ads`, `/hiring`, `/handover`, `/reports` are not in this branch.
- The recurring task job still skips a department the Founder leads.
- LOG.md and BUILD_PLAN.md are the coordinator's.

## Round 2, part one

The review (`P2-T11-review.md`) said FAIL with three Mediums. M-1, the notice of M-3 and the Lows are done here. M-2 (modules of the newer branches) is part two. Round 1 is committed as `de7e4af`; this part is not committed. Same migration, edited in place; no new kind, no public signature, so no new types.

### What changed

| Finding | Now |
| --- | --- |
| M-1 | An audit entry with any image of a performance review about the reader that is not `submitted` or `acknowledged` is closed to that reader, the Founder included: in `audit_log_select` (`performance_reviews` is one of the tables it asks about) and in `can_read_audit_content`. An entry is read as a whole, so the step from draft to submitted stays closed too, because it shows the draft. The other one of the two reads all of it. |
| M-3 | `private.tell_the_other_one()`, on `allowed_email_domains` (added, or renamed) and `people` (added as, or made, HR, Portal Admin, Business Head or Founder). The other one gets `role_changed` (high, cannot be muted, email at once), linking to the person or to `/admin/audit?table=allowed_email_domains`. It hangs on the tables, so add, import, joiner sheet, `set_person_role` and later paths all send it. Both tables were in the audit log already; a test holds that. |
| L-1 | Who creates a joiner sheet is its approver; an earlier approver's no and note go away. |
| L-2 | Whoever of the two submits a review becomes its reviewer. |
| L-3 | `private.manager_fits` refuses someone who has left; the message says "must work here". |
| Q-1 | Both save a task template without a department. |
| Q-2, Q-3 | The page knows the database's present sentence about started leave, and the test feeds that sentence. Without an HR person the two read "There is no HR person here", with the other one's title. |
| Surviving mutants | Tests for "neither starts a review of themselves" and "a verdict on an HR record stays out of their audit log". |

**A consequence of L-2:** after submission the score belongs to whoever submitted. The other one no longer changes it in that name; they take it back to draft and submit it as their own. `rls/26_security_r3` #34 now says so. (With P4-T05 a shared review is frozen and corrected with a new version.)

**One addition to M-3:** changing the work email of one of these four before they first sign in is told as well, since that also decides who gets the account.

TODO(user question, 2026-12-26): should one of the two need the other's approval for a new sign-in domain, or for making somebody HR, Portal Admin, Business Head or Founder? No approval is built.

### Found in another branch: review texts would be written to the audit log

Not from this branch, but it needs a fix when P4-T05 is merged. `20261226051000_33_performance_reviews.sql` adds seven review columns to `audit.secret_columns()`. `20261226070000_31_hiring.sql` runs after it, replaces the whole function with its own list and attaches the triggers again. On a fresh build of `p4-t05` plus this migration the function names no review column, so scores and texts go into the log unmasked, and three of its tests fail (`triggers/performance_reviews` #97 and #98, `triggers/audit` #9). This migration does not touch that function. Moving P4-T05's patch into a migration after hiring's solves it.

### With P4-T05

Scratch copy of `p4-t05` (6a20ad2) plus this migration, 127 migrations: every line this one looks for is found. `access/04` 123 of 123, and four probes more: a `cancelled` review about the reader is closed in the log, and the submitter is the reviewer. `access/03` 337 of 347: the ten are rows of `content_items`, `qc_templates`, `social_accounts` and `kpi_definitions` from newer branches and the summary row, all for part two.

### What still names a role without the two

Run it on the joined database with `kdb.sh psql`. `knows_the_two = false` comes first and is the list to read: nothing in that function or policy asks for the two.

- For functions it shows the lines that name a role and neither name both nor call a helper. A policy is always shown, with `using` and `with check` apart.
- It covers every role, not only the four asked for. There is no role `delivery_manager` in `app_role`; it is in the pattern anyway.
- It is a list to read, not a list of faults. A name can be data ("who leads this team"), and rights can come from a function the policy calls. A line with `true` can still hold a gap.

```sql
-- Which functions and policies still decide by a role's name without the two. Read each line that is new since the
-- list below it; "needs" is private.holds(...) in place of the role, unless the reason in the list fits.
with roles as (
  select '''(hr|team_lead|delivery_manager|portal_admin|digital_marketing_head|operations_head|account_manager|finance|talent|sales_head|sales_exec|sales_ops)''' as re
), texts as (
  select 'function' as what, p.oid::regprocedure::text as name,
         regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', '', 'g'), '--[^\n]*', '', 'g') as body
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private', 'setup', 'access', 'threads', 'alerts', 'tasks', 'kpi', 'imports', 'auth_hooks')
    and p.prokind = 'f' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  union all
  select 'policy', tablename || ' ' || policyname || ' (' || c.part || ')', c.expr
  from pg_policies cross join lateral (values ('using', qual), ('with check', with_check)) c(part, expr)
  where schemaname in ('public', 'storage', 'realtime') and c.expr is not null
), lines as (
  -- In a function: the lines that name a role. A line that names both of the two, or asks one of the helpers, answers
  -- for them. A policy is one line, so it is always listed; the column knows_the_two says whether it asks at all.
  select t.what, t.name, btrim(l.line) as line, t.body
  from texts t cross join roles cross join lateral regexp_split_to_table(t.body, E'\n') l(line)
  where l.line ~ roles.re
    and (t.what = 'policy'
         or l.line !~ 'private\.holds\(|is_top\(\)|approves_own\(' and not (l.line ~ '''founder''' and l.line ~ '''business_head'''))
)
select what, name, count(*) as lines,
       (body ~ 'private\.holds\(|is_top\(\)|approves_own\(|''(founder|business_head)''(::app_role)?, ''(founder|business_head)''')::text as knows_the_two,
       string_agg(left(line, 150), ' // ' order by line) as lines_to_read
from lines group by what, name, body order by knows_the_two, what, name;
```

This branch: 254 rows (148 functions, 106 policy parts), 96 of them `false` (79 and 17). With P4-T05 and what it holds of the main branch: 314 rows, 145 `false`. The 49 new ones are where part two starts:

- to read first: `move_candidate`, `use_qc_template`, `content_item_reviewers`, `performance_review_kpis`, `private.guard_candidates`, `private.guard_qc_templates`, `private.guard_social_accounts`, `private.handover_refusal`, `private.keep_last_holder`, `private.next_stages`
- who is told: `alerts.social_owner`, `alerts.tell_ads_head`, `alerts.rule_ad_account_disconnected`
- 36 `kpi.*` functions, which say whose number it is

Left on purpose among the `false` of this branch: `people_private` (table, `person_private`, `save_person_private`, `joiner_private_status`, `save_joiner_private`) stays with HR.

### Commands and output

```
kdb.sh up t211 (final migration)      112 migrations
access/03 347 ok, access/04 123 ok (29 new)
127 other files (rls, triggers, alerts, delivery, integrations, auth, schema,
  kpis, imports, threads/10, access/01-02 and more): 126 ok
  auth/session_check 40 of 41: #10, the known stand-in gap
pnpm vitest run people                9 files, 175 passed
pnpm typecheck, lint, format:check    ok
```

Four files first failed while two of my runs overlapped: three with a deadlock, and `triggers/joiner_setup`, whose first output I did not keep. Run again one at a time, all four pass. Two pins changed: `threads/10_security_r2` #9 (policy text) and `rls/26_security_r3` #34. `kdb.sh all` was not run, as asked.

Mutants, four, on the database only, all caught by `access/04`: an own draft readable in the log (9 fail), a review of oneself (2), `reviews` rows unchecked in the log (2), no notice for a role (3).

### Not done

- M-2, by agreement.
- `/admin/audit`, where the domain notice leads, comes with P4-T11. Until that is joined the link has no page here; the same is true of the Business Head's "Audit log" menu entry (Q-4).
- The settings page describes `role_changed` as "Your role or department changed"; the notice itself says what happened.

## Round 2, part two

On the open merge of p1-foundation (8bcb3ef) into p2-t11. The merge is still open: nothing is committed, and no conflict marker is left. Part one is committed as `3f678d6`.

### Conflicts

In all 14 files the main branch's rule stays, and the two hold it as well. In the ten `rls` files I took the main branch's statements and expected values, ran them, and changed only the two people's values. "Nobody" rules stay: the two reach the row now, and the guard refuses them (42501 or 22023) where they had 0 rows before.

### Database (same migration, `20261227000000_35_full_rights.sql`)

| Module | What was missing | Now |
| --- | --- | --- |
| QC checklists (review M-2) | `guard_qc_templates` skipped its checks for the two; `use_qc_template` answered false | The same checks and the same button as a Team Lead |
| Content | They could not own the post they file; the page did not name them for QC | They may own a post and a social account, and are named among who can do its QC |
| Hiring | The Founder | `private.runs_hiring` |
| Ads | Caps, budgets, owner, archive, time zone | `can_set_ad_limits`, `ad_account_rules` and both column lines, now required to be found |
| Handing over | The Founder could not receive what the Founder may hold | A project, its approval, a task's review, a candidate; a Studio item both |
| Performance reviews | Part one's submitter rule | Its half that set the reviewer is gone: `performance_reviews_flow` does it. The two are still let through when they share in the reviewer's place |

SEO, client reports, KPI targets and weights, the admin pages and the audit log needed nothing: they ask `is_top()` or a function this migration already changed. The parts for "may be merged before or after" are gone, because everything is there.

### Web

- **Buttons that were hidden:** content (new post, accounts, QC, owner and designer, marking a post wrong, checklists), ads (enter an account, priority mark), hiring for the Founder (raise, run, edit, add, book, start the joiner sheet), the audit log for the Business Head, "New joiner" in the command palette.
- **"Brief sent to the Team Leads"** on a proposal was shown to the Account Manager only, although the database lets the two write it. They see it now.
- **A button the database refused:** none is left that I know of. Filing a post would have been one, since whoever files it owns it.
- `src/lib/top.test.ts` asks nine more helpers for the two.

### Is anything left?

- **The query** (part one): 311 rows, 142 `false`. I read the ones that are new since part one. What stays `false` names somebody else on purpose: who is told, whose number a KPI is, the default recruiter, what HR and Talent may do.
- **Writing:** every column signed-in people may write (958 columns, 84 tables), on up to 6 rows a table, as all 14 roles. Someone has a write the two do not in `people_private` (HR's), and in `tracking_checks` and `ad_change_log`, where only the person who recorded an entry corrects it.
- **Reading:** 139 tables and views. Someone reads more rows than the two only in `people_private` and its view.

### Tests

- `access/03`: 205 statements (172 before), 413 tests. The 12 other roles answer the same with and without this migration, measured on two databases.
- `access/04`: 187 tests (123 before). New: content and QC of their own post, the client's answer, checklists, ads, SEO, hiring, client reports, KPI weights, people and roles, handing over, the admin pages, a review's correction as a new version.
- The only Portal Admin keeps the role, for the two as well (P4-T09). Three pins say so now.

### Commands and output

```
kdb.sh up t211                      135 migrations
all 165 test files, in short runs   164 ok
  auth/session_check 40 of 41: #10, the known stand-in gap
after the last change (social account owner), on a new database:
  access/03 413 ok, access/04 187 ok, triggers/content_items 170 ok
pnpm test                           205 files, 3049 passed
pnpm typecheck, lint, format:check  ok
clientconst.py, clientserver.py     found 0
linkscan.py                         9, see below
python spec/spec.py                 no further change
git diff --check                    clean
```

The 9 lines of `linkscan.py` are links whose class is a constant (`TEXT_LINK`, `LINK`, `link`), which the script cannot read. All nine constants are underlined.

Mutants, four, on the database only, all caught: the checklist guard skips the two (3 fail), the Founder does not run hiring (8), only the reviewer shares a review (12), an unfinished review about oneself is in the log (9).

### docs

docs/04 has one note ¹⁵ and the table's cells follow it. Notes 9 and 10 stood twice after the join; the newer text stays. Notes 11 to 14, 18 and 20 name the two where they name who writes. docs/02 (F21) and docs/09 (`/admin/audit`) follow.

### For the branches still to come

- **P4-T12**, `20261226220000_10_alert_window.sql` line 181: the Founder is in the list of roles that get no task from an alert. That was right while the Founder read tasks only.
- **P4-T10**, `20261226100000_33_home.sql` line 209: `v_reviews` names the Business Head and not the Founder, who reviews tasks now.

### Not done

- Browser tests were not run (CI). I searched their text for the old rights and found nothing to change; there is no new one for the modules above.
- Messages and hints that say "the Team Lead" or "Talent or the Business Head" for who does something are mostly unchanged. They are shown to people who may not do it.
- Still open for the user: the second person's approval (M-3), and the text of HR requests.

## Round 2, part three

On ff00d5ad, with the alert window (P4-T12) and the home (P4-T10) joined. Not committed.

### Database (same migration)

| Where | Now |
| --- | --- |
| `private.alert_facts` | The Founder may make a task from an alert, and may be the one it is given to. Before, the window offered none and `tasks` refused it. |
| `private.home_waiting` | Submitted tasks for the Founder as for the Business Head; for both also a task they worked on themselves, because the database lets them approve it. |

The home's own rule stays: a task that names another reviewer is under "Reviews waiting", not among the decisions. So the Founder's home gets submitted tasks that name the Founder, somebody the Founder covers for, or nobody. The other kinds asked `is_top()` or the deciding function already. `kpis/06_home` tries all 12 kinds as all 14 roles and finds no difference.

### The query on what came with these two

8 new functions name a role, no policy. Now 319 rows, 146 `false`. The new `false` ones need nothing: `home_tiles` and `home_facts` say which role's home shows which number, `home_deliverables` leaves out Sales Ops, `may_act_on_alert` leaves out the Portal Admin.

A number that belongs to another role's home (HR requests, candidates, QC waiting) is still not answered for the two at `/home/<number>`. That is the home's design (docs/04 notes 17a and b), and they reach the same records in the modules.

### Web

- **Alert window, home, inbox:** nothing to change. They show what the database answers, or ask helpers that know the two.
- **My profile** (`/settings/profile`): it told the two to send HR a request, but HR cannot change their record. It now says who can. The Founder is named among those who change other people's records.

### Tests

- `access/03`: three statements more (a note on an alert, a task from an alert, what waits for a decision): 208 statements, 419 tests. The other 12 roles answer the same with and without this migration.
- `access/04`: 9 tests more, 196: what waits on their home and what does not, approving it, a task from an alert for its owner or for themselves.
- `alerts/13_alert_tasks`: the Founder is one of the makers whose readers are compared. "Who files no tasks is not told" is now tried as the Head of Sales, who may act on that alert.
- `kpis/06_home`: two pins name the Founder too.

### Commands and output

```
kdb.sh up t211                       137 migrations
access/ (4), alerts/ (27), kpis/06_home, kpis/03, kpis/05, handover/ (3),
  threads/, 2 trigger files, the affected rls/ files     73 files, all ok
pnpm test                            210 files, 3148 passed
pnpm typecheck, lint, format:check   ok
clientconst.py, clientserver.py      found 0
linkscan.py                          15, all constants with an underline
```

Mutants, three, on the database only: no tasks on the Founder's home (caught), no task from an alert for the Founder (caught), a task they worked on is not named (survived at first, because my rows had no history; now 2 tests fail).

### Prepared for P5-loose-a

- If `private.writes_holidays()` exists, this migration adds the two there, and the message of `remove_holiday` names them. The policies on `holidays` had them already.
- **Tried** on a scratch copy: this branch plus the six migrations of `p5-loose-a` (1324be16), 143 migrations. It applies. The two add and remove a holiday, and may load holidays and contracts but not `people_private`. `access/03` 419, `access/04` 196 and `kpis/06_home` 51 pass.
- **Web, at the join:** `people/holidays/_lib/model.ts`, `keepsHolidays`: `role === "hr" || isTop(role)`.
- **Pins to change at the join:** `triggers/holidays` #1, #5, #6, #19, #24 and `imports/contracts_holidays` #1, #35, #36: the two hold it as well.
- In `contracts_holidays` #36 the Head of Sales then shows 1 for the GST rate. That is no new right: the test keeps each update, so the Founder has already set 12 and nothing changes any more. Give each person another number (`gst_rate = 10 + n`), and the refusal is back.

### Not done

- Browser tests were not run.
- I did not go through the web pages of P5-loose-a, apart from `keepsHolidays`.

## Round 3

On the open merge of `p5-loose-a` into a0bc353e. The merge is still open: nothing is committed, and no conflict marker is left.

### The second review

| Finding | Now |
| --- | --- |
| M-1 | `setup.make_person` asks `public.is_top()` too. Who covers for the Founder leaves the units to oversee with the Business Head, as before; the Founder in person gives them with the sheet. |
| L-1 | The notice also comes when somebody comes back as HR, Portal Admin, Business Head or Founder. When who covers for one of the two does any of it, both are told, with "who covers for ..." in the title. |
| L-2 | `service_role` may run `private.holds`; the answer there is false. |
| L-3 | The "Ask HR" form stays open. Without another HR person the page says who answers. **Added:** the two are then told of the request; before, nobody was. |
| Older one | `joiner_sheet_review` shows a sheet without an approver to HR and the two only. |
| Mutant "`holds` is true for stand-ins" | Caught by `access/03` and `access/04`. Both have an employee who covers for the Founder and one who covers for the Business Head, in everything. |

**The same mistake elsewhere?** I read every place that asks `private.approves_own` (17 lines, no policy). M-1 was the only one.

- **About the caller:** `accepts_milestones`, `can_decide_proposal`, `home_waiting`, `tech_milestones_flow`, `work_tasks_flow`.
- **About each person of a list, or the one who is named:** `content_item_reviewers`, `studio_item_reviewers`, `tech_project_people`, `can_approve_project`, `can_be_performance_reviewer`. They say who may be chosen and give the caller nothing.
- **About somebody else, and right:**
  - `setup.joiner_checks` asks about who wrote the sheet: "you cannot be the manager yourself, or pick someone who reports to you" would bar everyone on a sheet of the Business Head.
  - `tech_projects_track` lets the Founder be the approver of a proposal the Founder asked for. Who covers for the Founder may then decide it, as it already was with the Business Head.

### Holidays, contracts of existing clients, ending contracts, recurring work

- **Database:** `private.writes_holidays` and the message of `remove_holiday`. The part that asked whether the function exists is gone. `move_contract`, `contract_history` and the import needed nothing: they ask the policies and the column rules.
- **The query:** 320 rows, 147 `false`. New is `move_contract` only, which leaves out Finance.
- **Web:** `keepsHolidays` and `writesEveryTemplate` ask `isTop`. `contractWriter` has a third answer, "all": the two see one form with the dates, fees, GST rate and payment terms of a contract without a deal, and they end and pause contracts.

### Conflicts

All 11 files: the rule of `p5-loose-a` stays, and the two hold it as well. In `spec.py` the two stand for every sheet but `people_private.csv` already, so they are not listed again. `python spec/spec.py` was run. docs/04: a Holidays row, notes 15 and 21.

### Tests

- `access/03`: 213 statements, 429 tests, now also as the two stand-ins. Everyone but the two answers the same with and without this migration, measured on two databases. The stand-ins write their own daily update and leave, and nothing else in the list.
- `access/04`: 234 tests (38 more): covers, the review's steps for M-1 as the stand-in and as the Founder, coming back as HR or Portal Admin, a draft sheet by its number, the service role, holidays, contracts, own leave that has started, and an HR request without an HR person.
- **Pins, only the two people's values:** `triggers/holidays` (5), `triggers/contract_life` (3), `imports/contracts_holidays` (3), `rls/qa_p1t04b_probes` (1). The GST line of `contracts_holidays` gives each person another rate.

### Commands and output

```
kdb.sh up t211                       145 migrations
97 test files: access/, imports/, alerts/, all of rls/, schema/, kpis/06_home and 20,
  triggers/ (holidays, contract_life, contract_invoices, joiner_setup, people, billing,
  person_setup, sales, audit, audit_hardening), threads/01 and 05, delivery/06
                                     all pass; the 4 files with changed pins were run again
pnpm test                            223 files, 3501 passed
pnpm typecheck, lint, format:check   ok
import/handler.test.ts (Node shim)   33/33
clientconst.py, clientserver.py      found 0
linkscan.py                          15, all constants with an underline
git diff --check                     clean
```

Mutants, four, on the database only, all caught: `holds` is true for stand-ins (`access/03` 22, `access/04` 2), a stand-in's approval grants the units (1), nobody is told of what a stand-in does (2), a sheet without an approver is open (1).

### Not done

- Browser tests were not run. There is no new one for the form with both parts of a contract.
- The other `triggers/`, `kpis/`, `threads/`, `handover/`, `delivery/` and `integrations/` files were not run in this round.
- The counts of tables and columns (`rls/03`, `triggers/audit`, `audit_hardening`) were not touched; they pass as they are.
- **Still open for the user:** the second person's approval (M-3), and who reads the text of an HR request.

## User decisions of 27 December

The user answered the two open questions. Both are built in `20261227001000_35b_founder_columns.sql` and `20261227001100_35c_founder_decisions.sql`. `20261227000000_35_full_rights.sql` is closed and was not changed; its two TODO comments for these questions are still in it. The answers are in QUESTIONS.md (Q-44, Q-45) and docs/04 §3 note 15.

### 1. The Founder approves whom the Business Head makes HR

- One trigger on `people` (`people_55_hr_waits`) covers every way: People and roles, `set_person_role`, a joiner sheet, an import, bringing somebody back, a direct write, and a stand-in of either of the two. The person keeps the role they had; somebody new or back is an Employee.
- It uses `setup_requests` with a new kind, `hr_role`, and its page, notices and home entry. Only the Founder in person approves it, or refuses it with a reason. The Business Head can take it back, and hears the answer. It is withdrawn when the person gets another role or leaves.
- The person's page and People and roles say what the person is meanwhile, and what is waited for.
- While it waits, nobody but the Founder changes the person's sign-in email, nor that of an HR person who has not signed in yet. Otherwise the approval, or the role, could go to another account.
- Refused at once: somebody who left or leads a department or unit, and anybody while no Founder can sign in.
- Unchanged: who is HR stays HR, leaving that role needs no approval, and the Founder makes HR at once.

### 2. Only the Founder reads a request about the Business Head

- The form asks first who reads it. Everybody gets the choice but the two. Without a Founder who can sign in, the choice is off and the form says why.
- `hr_requests.founder_only` is read by the Founder in person and by who wrote it. The Founder's notice has no name and no text.
- It is left out of HR's and the Business Head's lists, home numbers, search and notices, and of KPI HR-05. Its audit entries are open to the Founder only, also after it was given to HR.
- Nobody changes the mark after sending. The Founder can give the request to HR after a warning (`give_request_to_hr`).

### Numbers

- `access/05_founder_decisions`: new, 113 tests, all 14 roles and the stand-ins of the Founder, the Business Head and HR.
- `access/03`: 216 statements, 435 tests. `access/04`: 236 tests. `kpis/06_home`: 59 tests.
- All 174 database test files were run on the private database (147 migrations). 173 pass; `auth/session_check` 10 fails there as before, because the private database is a stand-in for the sign-in service.
- Web: 3,511 tests in 223 files pass; typecheck, lint and format:check pass; `linkscan` 15 as before, `clientconst` and `clientserver` 0.
- Four mutants on the database only, all caught by `access/05`: the Business Head decides too (10 tests), the Business Head makes HR (38), both read a founder-only request (1), its audit entries are open (4).
- `e2e/f30-founder-only.spec.ts` (label e2e89): 3 tests that stand on their own, listed only. No page address was added.

Changed pins: `access/04` (HR became Portal Admin where the notice is tested), `triggers/joiner_setup` 2 and `triggers/panel_only` 13 (HR waits), `threads/10_security_r2` 9 (audit policy), `rls/03_policy_shape_t04` 31 (the two columns nobody updates), `delivery/qa_p1t12_r3_probes` 17 (`ask_for_hr_role` also writes notifications).

### To know, and not done

- **`web/src/types/database.ts` was edited by hand and must be regenerated** (`tools/gentypes.sh`).
- The browser tests were not run.
- The person who waits to become HR gets no notice.
- When requests to HR are switched off in Settings (HRMS), a request about the Business Head cannot be sent in the panel either.
- When several Founders can sign in, each of them reads such requests and may approve HR.

## P5-T01 fixes

The database half of the P5-T01 review (`P5-T01-security-db.md`). One new migration, `20261227002000_40_security_fixes.sql`, and two lines in `20261227001100_35c_founder_decisions.sql`, which was not merged yet.

- **M-1, the day of access.** `private.today()` is now India's day from the clock alone, whatever `settings.timezone` says. `person_has_access`, covers and places in a team use it, and the 15 functions that write or compare such days (`end_delegation`, `set_person_exit`, `guard_return` and so on). The review proposed the later of the setting's day and India's. That closes the way west only: a zone further east still ends access early. One fixed day cannot be moved either way, and nothing changes while the setting is Asia/Kolkata. Due times, reports and KPIs still follow the setting.
- **M-1, whoever is added as HR after their last day** is saved as an Employee.
- **Other settings.** All readers of `settings` were listed. Only `timezone` moved a border of access. `page_owners` decides who answers a page's remarks, not who reads them.
- **M-2, push and email.** The ceiling (60 and 40 an hour) counts what people write against people only. System items count system items, and those of priority high only one another. Critical items of a person keep their own limit of 5. Escalations of one rule and severity go out once per recipient, channel and hour, the newest for all. This is decided in `delivery.plan` and not by `group_key`, because the inbox makes one line of a group and would hide the other alerts.
- **L-1, audit log.** `before` and `after` are no longer granted to signed-in people. `config_changes` is a definer function with `can_see_audit_row`, `can_read_audit_content` and today's masks. The audit page filtered on `after->>key` for one setting or alert rule, which would have broken; it now asks the new `audit_config_entries` (the newest 500). `person_changes`, `brand_changes`, `contract_history`, `kpi_changes` and `lead_posts` were definer functions already, with their own checks.
- **L-2:** `people_private.documents_complete` is masked in the log, in old entries too.
- **L-3:** no planner statistics are kept of `founder_only`. The estimate of all rows of the table stays, as for every table: HR could compare it with what they see and guess a rough number. Accepted, in docs/04.
- **L-5:** 20 requests of one person can wait at a time, also in one statement and when one is reopened. A meeting has at most 50 people and 50 guests on every way a signed-in person has.
- **L-7:** `decide_joiner_setup` refuses when a sheet has no approver. **L-8:** a banned Founder is in `access/05`.
- **Left as it is:** who is on notice or on leave can be read from `people` (TODO(user question, 2026-12-27), docs/04 §6).

### Numbers

- Database: all 183 test files were run on 153 migrations, 182 pass; `auth/session_check` 10 is the known gap of the private database. After the last change of a test the 120 files of access/, delivery/, alerts/, threads/, handover/, rls/, auth/, calendar/, schema/ and the people, joiner and audit triggers were run again.
- `access/05` 126 tests (13 more: both ways of M-1; the zones Honolulu, Pago Pago and Kiritimati with leavers, a cover, a place in a team and a grant that ended yesterday; a banned Founder). `access/06_security_fixes` is new, 27 tests. `delivery/05_round3` 68 (9 more).
- Web: 3,566 tests in 225 files; typecheck, lint, format:check, `clientconst` and `clientserver` pass.
- Mutants, four, on the database only. Caught: the day follows the setting again (2 tests), a banned Founder counts (3), one ceiling for everything (6). Not caught: `config_changes` without `can_read_audit_content`, because `can_see_audit_row` in the same function refuses the same people.
- Changed pins: reads of `before` and `after` as a signed-in person go through `audit_images` (`access/04`, `rls/23`, `rls/27`, `threads/10`); `auth_hook` (India's day), `rls/02` (`private.today` may be called by signed-in people, it is only a date), `rls/03` (45 hidden columns), `rls/90` (the checksum of `person_has_access`), `triggers/audit` and `qa_p1t05` (the masked mark), `delivery/qa_p1t12_r3` (a person's critical item goes over the ceiling).

### Not done

- `web/src/types/database.ts` has `audit_config_entries` by hand; regenerate it.
- The browser tests were not run. PostgREST itself was not asked for an estimate.

## P5-T01, second look: R2-1 and R2-2

- **R2-1.** `delivery.escalation_told` is gone; `delivery.escalation_turn` decides for one escalation on one channel. In `20261227002000`, which was not merged.
  - A newer escalation counts only when it was sent, or can still go out: not read, not done, not given up, its alert not over.
  - A grouped one is held, not skipped, until an hour after the last one that was sent. Then the newest goes out for all that wait: "Escalated: ... 3 more alerts of Task blocked too long" (`delivery.escalation_title`, set in `delivery.claim`). One alone goes out as itself. When the message fails for good or is read before it goes, the next one takes its place.
  - Those that a sent message counted are skipped as `told_together`; one whose alert is over by its turn as `cleared`.
  - An alert of severity critical is never grouped or held. The ceilings did not change.
  - `delivery.held_back` lists the escalations that still wait at the digest, and those that only a number told of.
- **R2-2.** `access/06` counts the rows of `audit_config_entries` itself.
- **Tests.** `delivery/05_round3` 84 (the review's four cases, two waiting ones as one message, a message that fails for good, an alert that is over, the digest). delivery/, alerts/, notifications/ and `access/06` run on 153 migrations: 39 files, all pass. Three mutants on the database, all caught: a newer one that was read counts (5 tests), critical alerts are grouped (1), a grouped one is skipped within the hour (10).
- No function that can be called through the API changed, so the types stay as they are. The other test folders were not run again.

## R3-1 and R3-3 (coordinator, 27 December 2026)

- **R3-1:** `delivery.claim` takes critical items first, and an item that was looked at and still waits goes to the back of the queue. Before, a few hundred waiting escalations filled every run of 100 and nothing went out to anybody. `delivery/05_round3` claims 100 at a time with 250 waiting: the critical item of somebody else goes out in the first run, one message for the 250 within three runs.
- **R3-3:** a waiting escalation is looked at again after five minutes at most, so one whose alert became critical goes out then.
- **R3-2 is left:** a message that failed for good on every channel is in the inbox only, as before.
