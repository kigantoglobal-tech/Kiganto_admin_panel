# P2-T11 security and QA review, round 2 (last)

Read at 4bbb433e; the branch is now at bef1542c, which only underlines a link on the Studio item page (read, no effect here). The reviewer did not build it and changed nothing but this file. Private databases `t211x` and `t211y`, both removed. Scratch files outside the worktree.

**Result: FAIL, for one Medium with a one-line fix.** Someone who covers the Founder's approvals now also grants an Operations Head the units to oversee, which was the Business Head's decision before. Everything else holds: every finding of round 1 is closed, no other role gained a right, and the "never" list of note 15 held on every route tried.

## How it was checked

- One database with every migration but this one, filled with records of every kind: 158 of the rows are copies in the other statuses. Every statement was run as every caller. Then this migration was applied to the **same** database and everything was run again. Its 1,375 functions are then identical to those of a fresh build.
- 34,858 statements: all 122 tables and 17 views (read, columns nobody may read, delete, add, every column a signed-in person may write, every value of every enum), all 322 public functions, and the 208 statements of `access/03`.
- 34 callers: the 14 roles; a Founder and a Business Head who left, a banned Business Head; ten people covering for one of the two (all kinds together, only approvals, only alerts, only remarks, both; as employee, Team Lead, HR, Digital Marketing Head, sales, Account Manager, Finance); one with an ended and a future cover; anon, service_role, a login without a person, no claims, claims that say "founder", a dead session.
- **1,185,172 answers before and 1,185,172 after.** Besides yes or no: the rows read, what the audit log and the notifications got, and the row afterwards.
- The PC restarted during the first attempt, so both runs were made again on a new database.
- By hand: about 130 tries as the two (never list, notice, session), the statements behind 105 page buttons, three mutants, and the fix below tried on the database.

---

# Security

## 1. The findings of round 1

| Finding | Closed? | Seen |
|---|---|---|
| M-1 own unfinished review in the audit log | yes | 0 entries of a draft or cancelled one, by table, by `audit_images`, by number; files, verdicts and KPI numbers on it are closed too |
| M-2 QC checklists | yes | the only checklist in use cannot be switched off (42501), a nonsense one is refused (22023), `use_qc_template` works, both may own a post and an account |
| M-3 second account with the HR role | as decided: the other one is told | section 4. Whether it should need their approval is still open for the user |
| L-1 joiner sheet names the wrong decider | yes | `access/04`: the creator is the approver, the old "no" is gone |
| L-2 review carries the reviewer's name | yes | after the Business Head shares it, `reviewer_id` is the Business Head |
| L-3 a manager who has left | yes | 42501; HR as manager and a circle are refused too |
| L-4 two gaps in the tests | yes | tests in `access/04` |
| Q-1 company-wide template | yes | both save one |
| Q-2 plain refusal lost | yes | the page and its test use the present sentence |
| Q-3 words on HR requests | half | L-3 below |
| Q-4 "Audit log" without a page | yes | the page is there |

## 2. Did anyone else gain anything?

**Catalogue:** 46 policies altered (none added, removed or given to another role), 78 functions changed and 3 new, one trigger changed and 3 new. No grant, owner, column, constraint or view changed. All of it was read. The new functions are closed to anon.

**Answers:** 1,407 of the 1,115,456 answers of the 32 other callers differ.

| What | Count | Verdict |
|---|---|---|
| Wording of a refusal | 438 | as announced |
| Yes or no | 162 | below |
| An answer or its trace | 807 | 265 also differ between two runs on the same database (new ids, times); the rest is about whom one can choose, or about a joiner sheet the Business Head wrote |
| **Rows read from any table or view** | **0** | |

The 162: a Team Lead or Digital Marketing Head can now give a post, an account or a Studio item **to** one of the two; HR can name them as reviewer; HR can create the person from a sheet the Business Head filled; the code of a refusal changed where a task was meant for the Founder; and 48 are service_role (L-2). None is a right of the other role.

People who left, the banned one, the dead session, no claims and forged claims got nothing before and nothing after.

This probe had no joiner sheet that asks for units to oversee. That case was tried by hand, and it is the finding.

## 3. Findings

### M-1 (Medium): who covers the Founder also grants what the Business Head decides

- **Where:** `supabase/migrations/20261227000000_35_full_rights.sql:441`, in `setup.make_person`: `case when private.approves_own(p_approver) and v_kind in ('department_lead', 'unit_head', 'scope_grant') then p_approver`.
- **Why:** when somebody covers, `p_approver` is the person they cover for (line 466), not the caller. So the Founder's extra right is used by the stand-in.
- **Steps:** HR sends a sheet for an Operations Head who is to oversee the Tech unit; it goes to the Founder. An employee who covers the Founder's approvals presses Approve (`decide_joiner_setup(id, true, null)`).
  - Without this migration: person created, `scope_grant` **pending**, asked of the Business Head, no access grant.
  - With it: `scope_grant` **approved**, approver the Founder, "Approved with the joiner sheet", and the access to the Tech unit is there.
- **Rule broken:** a cover gives what it gave before. The Business Head is neither asked nor told.
- **Fix:** `case when public.is_top() and private.approves_own(p_approver) and ...`. Tried: the stand-in's request is pending with the Business Head again, the Founder's own approval still grants at once, and `access/04` (196), `triggers/joiner_setup` (187) and `triggers/people` (109) pass.
- **Test to add:** the steps above, as the stand-in and as the Founder. No test holds this today: all three files pass with and without the fix.

### Low

- **L-1, two ways in without a notice.** `:537-542`. (a) The Business Head brings back an HR person or a Portal Admin who had left (`set_person_exit`): the role does not change, so nobody is told. (b) Someone who covers for one of the two approves HR's sheet for a new HR person: nobody is told, because `tell_the_other_one` returns when the caller is not one of the two. Both were possible before. Fix: also fire when `employment_status` leaves `exited`; for (b) tell the Founder and the Business Head when the caller covers for one of them.
- **L-2, service_role is refused in two places.** `:25` grants `private.holds` to `authenticated` only. `guard_qc_templates` and `leave_facts` run as the caller, so service_role now gets "permission denied for function holds" for every write on `qc_templates` (47 statements that worked or reached a constraint) and for `leave_facts`. No edge function does either today; the next one that does will fail with an unclear message. Fix: grant it to `service_role` too. It answers false there.
- **L-3, "Ask HR" is closed although two people can answer.** `web/src/app/(app)/people/_components/PeopleTabs.tsx:249-255`. Without another HR person the form is not shown, and the text says to ask the Business Head. Since this branch the Business Head and the Founder answer HR requests in the panel, so the form can stay open.

### Older, not from this branch (Low)

- `public.joiner_sheet_review` gives any signed-in person who has the id a joiner sheet that has **no approver**: a draft, or one HR created directly. Name, work email, phone, place and joining day. Cause: `me = js.approver_id` is null, so `not (... or null or ...)` does not refuse (`20261224400400_06_joiner_sender.sql:436`). Tried as a sales executive and an employee; the same without this migration. The id is random and not shown to them. Fix: `coalesce(me = js.approver_id, false)`.

## 4. The two themselves

| Tried as the Founder and the Business Head (my tries; the frozen states also in `access/04`) | Answer |
|---|---|
| Own leave: approve, decline, file as approved, lengthen, cancel once started, reopen, move another's approved leave to oneself | refused |
| Own HR request, own access request, by function and directly | refused |
| Own review: read a draft or a cancelled one (table, functions, home, log, files, verdicts), write, share, cancel, change reviewer or due day, start one by insert or function, move another's to oneself | refused or 0 rows |
| `people_private`: table, functions, write, import, files and remarks on a person or a joiner sheet | refused. The Founder's view gives only the flag; the Business Head's is empty |
| Change, add or delete in the audit log; delete in any table | refused; no delete worked for any signed-in caller |
| Daily update of someone else | refused |
| Shared review, signed SOW, cancelled payment, approved report, acknowledged review | closed |
| QC result, time of QC, client's approval, candidate's stage, offer or joining, requisition, report or budget status, sync status, typed directly or in a new row | refused, or the value is dropped (Studio approver, project approver) |
| Last Portal Admin: role, exit, exit date, by update, function and page | refused |
| Business Head demotes, moves, exits or renames the Founder, or makes a Founder or Business Head | refused or 0 rows. The Founder may do this to the Business Head, as before |
| Vault token | nobody reads it. Its reference name is readable by the two and the Portal Admin, as before |

**Covers.** Ten stand-ins: the same rows, rights and refusals as before. M-1 is the only difference.

**The notice.** Sent for (my tries and `access/04`): someone added by hand or by upsert, `set_person_role`, the People and roles page; the sign-in email changed; a domain added, renamed or **imported**. Not sent for a refused change. The sender cannot read, close or delete it, nor change the other one's settings. The receiver can switch off its push and email, never the notice in the panel; what is held back by the hourly email limit is in the next digest.

**`private.holds`.** Inside a security definer function inside another function it follows the caller. After a demotion, an exit or a ban in the same session it is false at once. No claims, an unknown login or claims that say "founder" give false. `private.approves_own` looks at the role only, so it stays true for someone who has left. Every caller checks access first, and people who left are not in the lists of reviewers.

**Later files.** None sorts after this migration, here or on any other local branch. No function that is patched in place by any migration is created again from an old text later. `dupfn.py`: 11 known pairs, all before this file. The review texts are masked in the log on this base, so the fault the build report found in P4-T05 is gone.

## 5. Mutants (on the database only)

| Change | Caught by |
|---|---|
| `holds` is also true for who covers for one of the two | **not** by `access/02`, `03`, `04`, `triggers/people`, `triggers/joiner_setup`, `rls/22`; only `kpis/06_home` (2) |
| `approves_own` also for the Digital Marketing Head | `access/04` (1), `triggers/tech_approval` (2) |
| The two cancel their own started leave | `triggers/people` (1); not `access/04` |

---

# QA

## 1. Buttons and pages against the database

Every place in the web that names a role was listed and read, and the statements behind 105 buttons were run as both, in all modules: sales, onboarding, billing, brands, tasks, blockers, handoffs, tech, content, ads, SEO, influencers, Studio, reports, people, reviews, hiring, decisions, KPIs, settings, alert rules, role profiles, integrations, imports, updates, handing over, cover, access and alerts.

- **No button is refused because of a role.** What failed was a value rule that binds everyone (a disqualified lead needs its reason, the reminder comes before the cut-off), or a wrong value in my own statement. Six I did not get through to the end for that reason: brand health, disqualifying a lead, closing Meta leads, marking a wrong post, a settings value and KPI weights. None of the six was refused for the role. Settings and weights are held by `access/03`, the two lead steps by `triggers/lead_intake`; brand health and marking a wrong post I did not see succeed.
- **No allowed button is missing,** except L-3.
- Where somebody else may and the two may not, it is right: another's change log entry of an ad account (they write the result), other people's own settings, daily updates and meetings, and remarks that are HR's.
- The menu: both have every entry that anyone has (`top.test.ts`).
- No-access states: "Private details are for HR only" names both. Own records, records of the other one and people who left each have their sentence.

Words (information): the Business Head's profile says "The Founder changes your record", but only role, place, manager and last day have a page; the build report says so. Messages such as "only HR assigns a policy" are read only by people who may not.

## 2. The changed pins

- By script: 376 lines that hold one answer per role, in all changed files. **Only the first two answers differ, in all of them.** The other lines the script stopped at were read: a changed way of writing, or a list of names.
- By reading: about 200 labels and values against note 15. All follow. Reached rows that a guard then refuses say so.
- Some labels are clumsy ("after it: nobody ... (P2-T11: the Founder and the Business Head too)" means refused too). Not worth a round.

## 3. What `access/03` and `access/04` would miss

1. **Covers.** No line in either file has a stand-in. That is why M-1 and the first mutant pass. Add a few stand-ins of the two to `access/03`, or a short block to `access/04`: a sheet with units to oversee, a SOW, a requisition, leave, the audit log.
2. **Reading.** `access/03` asks who writes; who reads is held in `rls/` only.
3. service_role on a table whose guard asks `holds` (L-2).
4. Cancelling one's own started leave (third mutant).

## 4. Tests

```
fresh database, 137 migrations:  access/03 419 of 419, access/04 196 of 196
with the fix of M-1:             access/04 196, triggers/joiner_setup 187, triggers/people 109, all pass
```

GitHub's run on bef1542c is green according to the coordinator (17,437 database tests and all browser tests). I did not look at it myself.

## Not checked

- The full suites, lint, typecheck and the web's unit tests: GitHub runs them.
- Real Supabase Auth, the sending of email and push, storage on the real stack.
- Importing a person with the HR role: my file had wrong columns. The trigger sits on the table, and an imported domain was told.
- A sheet with units to oversee is the one combination my own rows lacked; others may exist that need two linked records in a special state.
- `alert_window` and new tasks have changing ids and times in their answers. For the other callers I read the changed lines instead of comparing: only the Founder as owner of a task is new.

FAIL
