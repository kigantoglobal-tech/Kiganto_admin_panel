# P2-T11 security and QA review, round 1

Commit de7e4af on p2-t11 (parent ce74309, train-2). Reviewer did not build it and changed nothing but this file. Private database `t211r` (kdb), one at a time, removed. Scratch files outside the worktree.

**Result: FAIL.** Nobody else gained anything, and the exclusions hold against direct tries. Three Medium findings need a fix or a decision: the Business Head reads their own unfinished performance review through the audit log (M-1); on p1-foundation as it is now, the migration lets the two past the rules of the QC checklists (M-2); either of the two can make a second account with the HR role alone and read `people_private` with it (M-3).

## How it was checked

- One database from train-2 without the migration (111 files): catalogue, function texts and probe answers saved. Then the migration was applied to the same database and everything was read again.
- Own probe, not the builder's 172 statements: for every table of `public`, up to 5 rows, every column authenticated may update, with a changed value, null and **every** value of every enum; inserts as a copy of the row and with only the needed columns; one delete per table; one select per table. 6,153 statements, each as 21 callers: the 14 roles, a Founder and a Business Head who left, a banned Business Head, two employees with a cover from the Business Head and from the Founder (one also with access grants), anon, service_role. The Digital Marketing Head and HR also held covers of the two. 129,213 answers before and the same number after.
- About 90 aimed tries as the two (section Security, 2).
- The migration on p1-foundation at b3f0514 (hiring, SEO, ads, content, handover; 121 files) in a scratch copy, with eight test files.
- Four mutants, on the database only.

---

# Security

## 1. Did anyone else gain anything? No

| Compared | Without | With | Different |
|---|---|---|---|
| Policies | 355 | 355 | 44 altered, no name, command or role list changed; every change adds `is_top()` or `holds(...)` (read one by one) |
| Functions (own schemas) | 956 | 958 | 67 changed, 2 new (`private.holds`, `private.manager_fits`); all 67 read as a diff |
| Function owners, grants, security definer, search_path | 980 lines | 982 | only the two new functions; neither is open to anon |
| Table and column grants, RLS flags, constraints, views, schemas, publication | same | same | none |
| Triggers | 506 | 506 | one: `guard_account_manager` on opportunities (the Founder added) |

Probe answers: the 12 other roles, the people who left, the banned person, the covers, anon and service_role differ in **no** permission. What differs is wording (two messages now name the Founder) and 23 lines on `delegations`, which come from my own rows having random ids; the policies and the functions behind that table did not change. service_role is not hurt by `private.holds` being closed to it: every guard that asks it returns first for service_role, and its 6,153 answers are identical.

On p1-foundation, the rights table of `handover/02` test 13 and the failing lines of ads, hiring, SEO and content (section QA, 3) also differ only for the first two people.

## 2. The exclusions

| Tried as the Business Head and the Founder | Answer |
|---|---|
| `people_private`: table, `person_private`, audit log | refused; the log holds masked values. Saving and the import: refused by the function texts and by the builder's tests, which pass |
| Files and remarks on a person or a joiner sheet | not visible; HR sees them |
| Change or delete in the audit log; delete in any table | refused, all 21 callers |
| A daily update for someone else | refused |
| Accepted by, approved by, decided by, paid, external id, first sign-in, KPI snapshot, a review or handoff in another name | refused, or the database writes the caller |
| Insert a SOW as signed or approved, a contract as active, a budget plan or a task as approved, a payment as cancelled | refused as for the role that owns it |
| Own leave (approve, file as approved, cancel once started), own HR request, own access request, own review (start, change, re-point another one to oneself), being one's own reviewer | refused |
| Own leave through a cover: the Digital Marketing Head covers the Business Head's approvals | refused |
| Become or make a Founder or Business Head: insert, update, `set_person_role`, joiner sheet and Create | refused (the import writes through the same policy); only the Founder through `set_person_role` |
| Business Head changes, exits, demotes or renames the Founder, or another Business Head | 0 rows or refused |
| Business Head changes every allowed domain | works, as for the Portal Admin; it stops first sign-ins only. A Founder who has signed in once is not locked out, because the link and the hook are not asked again |
| On p1-foundation: remove the last Portal Admin | refused |

## 3. Findings

### M-1 (Medium): the Business Head reads their own unfinished performance review in the audit log
- Where: `supabase/migrations/20261227000000_35_full_rights.sql:461-466` (`audit_log_select`, `can_see_audit_row`, `can_read_audit_content`).
- docs/04 §6 lets the person read a review after it is submitted, and `can_see_performance_review_row` leaves the two out for their own. The audit log keeps the whole row (`performance_reviews` has no masked column), and nothing holds back the reader's own.
- Steps: the Founder starts a review of the Business Head (draft, score 2.5, "Draft: weak on delivery"). As the Business Head: `select count(*) from performance_reviews where id = ...` gives 0; `select after from audit_log where record_id = ...` gives the score and the text.
- It is new for the Business Head. The Founder has the same path, and since this branch the Founder can have a reviewer too.
- Fix: in `can_read_audit_content` refuse a `performance_reviews` row whose `person_id` (before or after) is the caller and whose status in that image is not submitted or acknowledged, and add the table to the list in `audit_log_select`. Add a test.

### M-2 (Medium, at the merge): these two pass the QC checklist rules on p1-foundation
- Where: `...35_full_rights.sql:143-145` opens `qc_templates` to them. `private.guard_qc_templates` (P3-T05, `20261226180000_33_content.sql`) checks only when the caller is a Team Lead and otherwise returns, because it counts on the policy to refuse.
- The report lists this as "still to add". P3-T05 has been merged since (6e465c0), so it belongs in this migration now.
- Steps on p1-foundation plus this migration, as the Business Head: `update qc_templates set active = false` on the only checklist in use: done ("without a checklist in use no QC can pass" is the rule it skips). `insert ... (name '', applies_to 'nonsense', items '{"x":1}')`: done; the Team Lead gets 22023.
- There too: `use_qc_template` answers false to both, and neither can own a post. `access/03` has 9 failing lines of 347 (3 for the two, 5 for the others, which by its text come from P3-T05's own rules, 1 for a duplicate key).
- Fix: rebase on p1-foundation and patch `guard_qc_templates`, `use_qc_template`, the owner and designer roles in `guard_content_items` and `guard_social_accounts`, and `content_item_reviewers`, as the report describes; add the refusals above to `access/04`.

### M-3 (Medium, needs a decision): a second account with the HR role, by one person alone
- Where: `...35_full_rights.sql:249` (`people_insert`), `:380` (`create_joiner` without a second person), `:447` (`allowed_email_domains`).
- Steps as the Business Head, no one else involved: add a domain; insert a person with role `hr` and an address of one's own; sign in with it. That account read a personal phone number and approved the Business Head's own leave. Nobody is notified; only the audit log shows it. Changing the work email of an HR person who has not signed in yet does the same.
- Before, it took HR (to add the person) and one of the two (to give the role). Giving an existing employee the HR role was possible before, so trust was always part of this. Being able to do it alone is new, and it makes "stays with HR" and "someone else decides" a matter of the log.
- Options: (a) someone made HR by one of the two waits for the other one's approval (the approval path exists); (b) keep it, tell the Founder, the Business Head and every HR person whenever someone becomes HR, and write it in note 15. I advise (a) for the Business Head and (b) for the Founder.

### Low
- **L-1, a joiner sheet names the wrong decider.** `...35_full_rights.sql:380-388`, `setup.make_person`. HR sends a sheet, the Business Head declines it with a note, the Founder presses Create: the row then says created, approver Business Head, note "no", decided now. On a sheet one of the two creates, no approver is written. The audit log is right. Fix: when `is_top()`, set `approver_id = me` and clear the old note.
- **L-2, a review written by one of the two carries the reviewer's name.** `:351`. After the Business Head submits, or later changes, the Team Lead's review, `reviewer_id` is still the Team Lead; only `updated_by` differs. The employee is told someone else wrote it. Fix: set the reviewer to who submits, or show who submitted.
- **L-3, a manager who has left is accepted.** `private.manager_fits` (`:261`) does not ask `person_has_access`. Tried: the Digital Marketing Head was put under a Founder who had left. P4-T09's page checks it; the People page's update does not.
- **L-4, two gaps in the tests.** Mutant 2 (the Business Head may start and write their own review) and mutant 4 (`reviews` rows in the audit log no longer checked) pass every file I ran. For the first the update guard still holds, but starting a review has only the policy. Add: neither of the two starts a review of themselves.
- **L-5, information.** On this branch both can write another person's name into `content_items.qc_passed_by`, as the Team Lead always could.

## 4. HR requests

- The form (`PeopleForms.tsx`, hint of "What do you need?") says "HR, the Business Head and the Founder read this. Never write salary ...". It stands at the field, before sending, and is clear. The list says the same.
- **A complaint about one of them does reach them.** Tried: "I want to complain about ... the Business Head" was read by the Business Head, who then marked it answered. Nobody else decided. This is the open user question. Until it is answered I advise: say on the form where to take a complaint about one of the two ("If it is about the Business Head or the Founder, talk to HR in person"), and let HR alone close a request.
- Requests written before this migration were written under "Only HR reads this". They open to both on the day it runs. If real ones exist by then, tell people first or close the old ones to them.
- HR is told of a new request; the two are not. That is fine as long as HR answers.

## 5. The exemptions from "maker is not the approver"

| Exempt | Meant by "all the approvals" | What is recorded |
|---|---|---|
| SOW, budget plan | yes (Q-15 for the SOW) | writer, approver, time by the database |
| Task (approve, cancel, re-date, reassign) | yes | events with the caller, approved_at |
| Handoff | yes | accepted_by: only the caller |
| Milestone, project proposal | yes | accepted_by by the database |
| Content, creator, creative and Studio reviews | yes | the reviewer is the caller; `approved_by_id` |
| Joiner sheet, setup request | yes; also in place of the person asked | "Decided by X for Y" in the note; Create does not (L-1) |
| Requisition (P4-T07) | yes, already so there | approver; the Founder is told |
| Another person's performance review | yes | not truthful to the employee (L-2) |

Kept for both: own leave, HR request, access request, performance review, a setup request about oneself.

## Mutants

| # | Change | Caught by |
|---|---|---|
| 1 | `people_update` without "never a Founder's or Business Head's row" | access/04, 4 lines; rls/10, 9 |
| 2 | Business Head writes their own review (`can_write_performance_review`) | **nothing** in access/03, access/04, rls/20, 24, 31, triggers/people |
| 3 | HR may decide a setup request | triggers/joiner_setup 1 line |
| 4 | `reviews` not checked in `can_read_audit_content` | **nothing** in access/04, rls/23, 26, qa_p1t04b, threads/10 |

Restored after each; the texts were compared with the saved ones and are identical.

---

# QA

## 1. The technique

- **Second run:** stops at the first function ("does not contain ...") and changes nothing. Same texts before and after.
- **On p1-foundation as it is now** (b3f0514): it applies, and picks up `runs_hiring`, `can_set_ad_limits` and `ad_account_rules`. The content functions are the gap (M-2).
- **Without those modules:** applies on train-2 (parts are skipped with `to_regprocedure`).
- **A later migration that re-creates one of the 67 functions from an old copy** takes the rights away without a word; only `access/03`, `access/04` and the pins say so. Keep both files in every branch's list.
- **A branch with an earlier number merged later** is fine on a new database, where this file runs last and patches or stops. On a database that has already run this file, the late one runs after it and undoes its lines. Before the first real deployment this does not matter; afterwards such a branch needs a new number.
- `replace` changes every place where the text stands. I read all 67 results: no unwanted second place.

## 2. Findings

- **Q-1 (Low): the Founder cannot write a task template for the whole company.** The policies `task_templates_insert` and `_update` (`20261222172909_03_rls_work.sql:107`) name `business_head` only, and `can_lead_department` (`:172`) needs a department. Founder 42501, Business Head done. The table in the report says both write templates. Fix: `holds()` without a role, or `is_top()`, in both policies.
- **Q-2 (Low): a plain refusal was lost for everyone.** The migration changed the text "only HR cancels leave that has started" (`:315`), but `people/_lib/schema.ts:198` still looks for the old one, so the person reads "You cannot make this change." `actions.test.ts:122` feeds the old text and stays green. Change the pattern and the test, and the answer ("so HR, the Business Head or the Founder changes it").
- **Q-3 (Low): wrong words on HR requests.** `PeopleTabs.tsx:250-255`: with no HR person in the company the Business Head and the Founder read "You are the only HR person here ... Ask the Business Head." And a company's only HR person still cannot ask, though these two can answer now.
- **Q-4 (Low): "Audit log" is in the Business Head's menu and has no page**, on this branch or on p1-foundation. The Founder and the Portal Admin have had the same dead link. Leave it out for the Business Head until the page exists.
- **Q-5 (information):** the "never been run" and "nothing is committed" lines and the merge numbers of the report are out of date.

## 3. The merge

A trial merge with p1-foundation has 14 conflicts: docs/02, 04, 06; `rls/16`, `21`, `27`, `28`, `29`, `31`, `qa_p1t04b_probes`; `schema/00_spec_columns`; `templates/import/README.md`; `people/[id]/page.tsx`; `lib/nav.ts`.

Tests of p1-foundation with this migration (only the two people's answers differ in every line):

| File | Lines to change | Report said |
|---|---|---|
| triggers/ads | 7 (7-9, 11-14) | the same |
| triggers/hiring | 12 (12, 13, 38, 57-60, 66, 67, 84, 115, 169) | the same |
| triggers/seo | 18 (1, 3-6, 26-31, 48-54) | the same |
| triggers/content_items | 6 (7, 8, 9, 18, 19, 105) | not numbered |
| handover/02 | 3 (13, 20, 24) | "to test after the merge" |
| handover/01, 03 | 0 | |

The web lines the report lists for ads, hiring and content are all still to be made on p1-foundation. Without them the Founder sees no hiring buttons, and neither sees content or ads buttons.

## 4. Pages

Read for both roles: billing, sales, SOW, onboarding, people (directory, record, joiners, leave, HR requests, policies, private details), tasks, tech, projects, studio, influencers, SEO, imports, integrations, role profiles, promote, menu. Every access helper answers for both through `isTop`; the pickers for owner, reviewer and project owner include them; the joiner panel offers no private step and says HR adds it; the private tab refuses in plain words. No page answers "not found" by a wrong helper. Exceptions: Q-1 to Q-4.

## 5. The e2e spec (e2e41), line by line

Every form name, button, label, region and message was found in the components; f03, f13-studio and f20 use the same steps. The amounts (₹1,00,000 plus 18% = 118000) and the seeds (contract active since January, item in internal review with files and a worker, deal at the SOW step with a sent proposal) fit the rules. Cleanup covers what the pages write. Workers are 1 in CI, so its second Founder and Business Head do not meet other specs. The other specs that sign in as one of the two (f03, f09, f19, f21, f26, f27, n-threads, shell) assert nothing this changes. It has not been run by me either.

## 6. The changed pins

286 changed lines read across all 45 files (up to 9 or 13 a file, evenly spread): each follows from the decision, with the reason in the text. A script compared 334 lines that hold one answer per role: only the first two answers differ, no exception. The pins about the Founder and tasks (D13) are turned round, as the decision asks.

## 7. Numbers

```
kdb, train-2 + this:  access/03 347/347, access/04 94/94
kdb, p1-foundation + this: access/03 338/347, access/04 94/94, handover/01 83/83, /02 76/79, /03 11/11,
                      content_items 164/170, hiring 171/183, ads 75/82, seo 59/77
pnpm typecheck        ok
vitest run            165 files, 2482 passed (the file the report saw time out passed)
```

## Not checked

- The full pgTAP suite and any browser test (GitHub runs them); real Supabase Auth: the second account of M-3 was linked by hand, and the sign-in path was read, not run.
- My own probe on the p1-foundation copy; there I ran test files and read the texts.
- `lint`, `format:check`, the edge function tests and `spec.py`.
- Google Sheets sync, email and push texts.
- A table with a rule about a value my probe does not make (it changes one column at a time); the aimed tries cover the important pairs. `ad_metrics_daily`, `person_setup_steps` and `push_subscriptions` had no row, so only their select was tried.

FAIL
