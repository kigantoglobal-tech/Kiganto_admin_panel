# P2-T04 combined review, round 1

Head 484e200 (branch p2-t04), diff `063f807...HEAD`. Database results are from a private kdb (`t204r`, removed), not from the
real stack. All probes were rolled back or thrown away with it. Short names: **catalogue** = `supabase/migrations/20261226110000_06_triggers_catalogue.sql`,
**strip** = `web/src/app/(app)/brands/[slug]/_components/`.

| Severity | Count |
|---|---|
| High | 0 |
| Medium | 5 (S-1, S-2, Q-1, Q-2, Q-3) |
| Low | 9 |

# Security

## S-1 Medium: the lead of another department can correct a line

catalogue:562 (`can_correct`); the policy `monthly_deliverables_update` uses `can_edit_sow_item`.

- `can_edit_sow_item` accepts the lead of the line's owner department **or** of the service's own department. F6, the alert and
  the page's error text all name one: the department that delivers (`coalesce(owner_department_id, service.department_id)`).
- Steps: a line with service Social media and owner department Studio (the SOW form offers both fields). As the Social media Team
  Lead: `update monthly_deliverables set correction_qty = 2, correction_note = 'x'` for that line. Result: 1 row, and the strip offers the form.
  So the alert goes to the Studio lead and another lead can make it go away.
- The new test "not a line of another department" uses a line whose owner and service agree, so it does not see this.
- Fix: one helper, `coalesce(owner_department_id, service department) = any(my_department_ids())` for a Team Lead, in the policy's
  `using` and `with check` and in `can_correct`. Leave `can_edit_sow_item` as it is for editing the SOW. Test both leads.

## S-2 Medium: work can name a line of a draft SOW, and the brand page can then show another brand's line

catalogue:302-306 (`can_link_sow_item` has no status test); catalogue:532-535 (`standing` never compares the row's brand with the SOW's).

- A task, post or Studio item can name a line of a SOW nobody signed (everyone who may edit the work). Closing it opens a month row
  for the draft (0 planned, 1 delivered), shown on the strip. If the line is then taken off, the work counts nowhere and nobody is told.
- Reading across brands: close a task of brand 1 linked to a line of brand 1's draft; the Account Manager moves that draft to brand 2
  (allowed before signing) and changes the line. An employee of brand 1 who cannot open brand 2 (0 rows from `sow_items`) reads the new
  text through `brand_deliverables(brand 1)`. Seen: `BRAND2 SECRET:0/1`. No price is shown.
- The task forms do not offer draft lines, but the Data API takes them, and Studio's own list (build report, merge note 1) offers them.
- Fix: `s.status in ('signed', 'superseded')` in `can_link_sow_item`, and `s.brand_id = m.brand_id` in `standing`.

## What held

- Planned, delivered, month and `corrected_by`: no write by any of the 14 roles nor by three extra Team Leads (0 rows
  or 42501). Insert and delete: refused for all.
- Correction where owner and service agree: only the Team Leads of that department; not the Account Manager. Refused without a reason, below zero, with NaN.
  A former lead who became an employee or moved department: 0 rows. A lead who can no longer open the brand: 0 rows.
- Another brand's line, a line taken off, a random id: one and the same answer, `42501 sow_line`. An assignee cannot link their own task.
- `can_link_sow_item` says no to roles that cannot read the SOW. `sow_lines_to_link` and `brand_deliverables` hold no price, and neither do the error and the alert.
- Definer functions all have a fixed search path. Everything in schema `deliverables`, the scheduler and the rule function is postgres only; the job
  fails with 42501 for every role. Three new functions are granted, to `authenticated` only (see Q-1 for what that breaks).
- Alert: everyone told could open the brand; no client name and no line text in it.
- The audit log has each correction with the person and the values before and after; only the Founder could read those rows.

## Low

- S-3: a Team Lead with a department grant (`access_grants`) or an approvals delegation can correct too, and so can a former lead who stays in the department with
  the role `team_lead`. This is how `my_department_ids()` works everywhere, so it is not this task's fault. Say whether a grant should be enough here.
- S-4: no month is ever closed. A lead corrected a month nine months back by direct access (the page offers six months). It is named, dated and audited.

# QA

## Q-1 Medium: every write by the service role to tasks, posts and Studio items now fails

catalogue:310-321.

- `private.sow_line_link` runs as the caller and calls `can_link_sow_item`, which the service role may not execute. Postgres checks that right for the whole
  condition, so it fails **also when no line is named**.
- Steps: `set role service_role; update content_items set reach = 5 where id = ...` gives `42501 permission denied for function can_link_sow_item`. The same
  for a plain insert into each of the three tables and an update of `tasks` (6 of 6 tries failed). With the trigger off, the task update works.
- No edge function on any branch writes these tables directly today, so nothing is broken yet. The Meta sync of reach and engagements will be.
- Fix: grant execute to `service_role` (without a person the function already checks the brand only), with a test for a plain update.

## Q-2 Medium: a replaced version keeps its plan in a month it was not in force

catalogue:227-238 (`open_brand` only adds and updates lines that are in force; nothing takes a plan back); strip `DeliverablesModel.ts` `periodText`, `lineStatus`.

- Steps, as the Account Manager: version 1 is in force and December is open. Version 2, approved on 28 November and signed by the client on 30 November, is marked as signed in
  December. Version 1 now ended on 30 November, but its December rows still say 12, 12 and 4 planned, beside version 2's 15. The nightly job does not repair it.
- The page shows "0 of 12 delivered" for a line that has no plan this month, with no sentence why. Docs F6: such a line is "shown with nothing planned".
- Two versions signed on the same day: the first was never in force, its row stays at 20, and once the month is over the page calls it "20 short".
- The alert is right in both cases.
- Fix: in `open_brand`, set `planned_qty` to 0 for this month's rows of the brand whose version is not in force on any day of the month (not when only the brand is paused);
  leave out of the strip those with nothing delivered and no correction. Test both cases.

## Q-3 Medium: several posts from one Studio item count as one

catalogue:129-137.

- Three published posts made from one Studio item, all on one line: 3 delivered. When the Studio item is marked delivered the count **drops to 1**. If it was delivered last month, this month's three posts count 0.
- Studio types include shoot, raw content and edit, where one item for several posts is normal. A line of 12 posts then looks behind, and the lead is alerted.
- Fix: a Studio item with posts on its line counts through its posts (each post once, in its own month); a Studio item without published posts counts itself. If one is really meant to count, the
  user should say so, and F6 should state it for several posts.

## Low

- Q-4 catalogue:327-338: work sent back and finished again keeps its first date. A post and a Studio item delivered in November, reopened and finished in December, count in November again; the
  comment above says the move to the end gets this moment. Decide which month it is, and say it in F6.
- Q-5 catalogue:327: a person who adds a post already `published` without a time gets no time, and the post never counts, without a message. Emptying the time does the same.
- Q-6 A brand paused for most of the month and resumed is asked for the paused days too (resumed on the 26th: 16.3 of 20 due, behind at once). F6 names only the SOW's days.
- Q-7 strip `DeliverablesModel.ts` `periodText`: a period that has not ended yet reads "This SOW ran from ... to ..." (from the 2nd to the 28th, seen on the 20th).
- Q-8 `tasks/_lib/data.ts` `loadSowLines`: when the lines cannot be loaded, the field is just missing. One sentence would do.
- Q-9 strip `Deliverables.tsx`: this month's lines are `h4` directly under the `h2`; the axe rules used here do not catch it. Also a missing count would show as 0 (`delivered_qty ?? 0`); the database always fills it in, so only a hand-made row can show it.
- Q-10 the note and the reason are compared through the web address when saving. Two long texts in Hindi (1,000 characters each) make an address of about 18,000 characters, which a gateway may refuse. Not tried.

## The decided change: brands on notice get a month too

It causes some trouble; plan for it:

1. It is in four places, not two: `deliverables.lines_of`, `deliverables.standing`, `noPlanText` on the page ("marked notice, so no month is opened"), and F6 with the build report's text.
2. **Nothing stores a brand's last day.** `sows.end_on` cannot change after signing, `contracts.end_on` is the only other date, and a brand can have several contracts. Name the source first.
3. That day must also cap what is due (`expected`), not only the opening of rows, or the last month is chased for the full quantity.
4. Today, setting a brand on notice clears its open alerts (3 of 3 in my run).

## Checked and right

| Subject | Result |
|---|---|
| Three kinds of work | each counts once when finished by the employee through the policies (0 to 3), and leaves the count when cancelled or reopened |
| Month edge | closed at 00:00:00 IST on the 1st: this month; one microsecond before: last month; 00:00 on the next 1st: not this month |
| Two sessions | two tasks of one line closed at once: 2; ten closings against ten runs of the job at once: 12 of 12, no error |
| Job | 19:00 UTC on 31 December is 1 January in India; opened 4 rows, then 0 and 0; started on the 4th after a missed 1st: 4 rows |
| Due by now | compared with my own day count over 6 periods and 37 days with 5 holidays, one on a Sunday: 0 differences |
| Several SOWs | two deals of one brand each keep their own rows |
| Alert, January 2027 | nothing on the 15th or on the 16th at 08:00; 3 at 10:00; 0 the second time; level 1 on Monday the 18th, level 2 on the 20th; cleared when the brand went on notice, and on 1 February |
| Department without a lead | the Account Manager gets it (the builder's test, read and run) |
| `column_guard_rules()` | compared line by line with 20261224300200, the version it replaces (no migration between them redefines it): only the two `monthly_deliverables` rows and their comment differ |
| Pins in the 14 role files | 42 lines changed; the statement now sets the correction, all 42 expected results are the same as before. The refusal to type the count is in `triggers/deliverables`. `rls/12`, `27`, `29`, `qa_p1t04b`, `work_tasks` and the rule count 30: intended |
| Pages, by reading | `requireMe()` in every section, loader and action; refused saves keep the text; old forms are refused and offer the new values; buttons are off while saving; no access, error and "no signed SOW" are told apart; people who cannot read a line see "Hidden from you"; an assignee gets no form |
| `web/e2e/f06-deliverables.spec.ts`, by reading | labels, options, texts and fixtures match the pages and seeds; label e2e34 only; it cleans up the month rows before the lines. No fault found |

## Output

```
kdb test, 28 files (the 25 changed ones, rls/01, 02, 03): files=28 tests=7886 failed_files=0
pnpm typecheck: passes   pnpm lint: no findings   pnpm format:check: all files match
pnpm test: Test Files 127 passed (127)   Tests 1820 passed (1820)
python spec/spec.py in a scratch copy: no diff
clientconst.py: found 0
linkscan.py: 1, src/components/home/AdminHome.tsx:39 (not changed by this task)
```

| Mutant | Result |
|---|---|
| Moving work to another brand keeps the link | killed (1) |
| The place work left is not recounted | killed (9) |
| The lead may type the count | killed (1) |
| An owner who cannot open the brand keeps the alert | killed (2) |

## Not checked

- The browser test was not run and no page was opened in a browser, so 375 px and the accessible names are by reading only.
- `kdb.sh all` and `pnpm build` (the builder ran both; CI runs them again).
- The job under a real scheduler, and anything on the real Supabase stack.
- The merge with the Studio, onboarding and other branches.

FAIL
