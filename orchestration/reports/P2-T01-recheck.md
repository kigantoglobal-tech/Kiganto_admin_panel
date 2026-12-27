# P2-T01 re-check, round 2 (Brands): security and QA together

Reviewed: `git diff 9bee981...ed8ca3e` without what the p1-foundation merge brought in, plus `ee65e31` (two lines in `f07-brands.spec.ts`), which was committed while I was reviewing. The verdict is for `ee65e31`. Database checks ran on a private kdb (stand-in auth). No e2e was run and no page was opened in a browser.

**Result: all ten findings are closed. No High or Medium is open; 3 new Low. CI must still show the F7 spec green, above all the axe test.**

## Findings of round 1

| Finding | State |
|---|---|
| D1 executor and contact details | Closed. The spec expects the executor to see the email and an observer to read "Not shown to you". The access rule did not change |
| D2 dropdowns | Closed. All three cases have a test |
| D3 failed services read | Closed on the list and in the header, also when closed contracts cannot be read |
| D4 alert link leaves the tab | Closed. Tab and Work dates are kept and URL-encoded; the path is still the brand's own |
| D5 1 working day not pinned | Closed: Saturday, Sunday, a Monday holiday, one minute before, and on time |
| D6 wrong last day | Closed, see below |
| L-1 unreadable reason | Closed for spaces, tabs, line breaks, no-break and zero-width spaces; see N-2 |
| L-2 direct update | Closed: 500 characters, a new reason for a new colour, none kept for green |
| L-3 forged `health_since` | Closed. The mutant that survived in round 1 is now killed |
| L-4 requireMe scan | Closed for the five shapes I listed. The nine older loaders are pinned by name, and so are the pages outside `(app)`. The remaining limits are written in the file |

## Found and already fixed: the F7 spec failed at the last-day step
At `ed8ca3e`, `latest.getByLabel("Last day")` matched two elements, because the correction form's own name ("Correct ...'s last day on the brand") also contains the words. Playwright refuses that, so the test would have failed on every try and the four after it, axe included, would have been skipped. I confirmed the two matches (FORM and INPUT) with the installed Playwright's own label function on the rendered form. `ee65e31` asks for the exact label, which only the input has.

## "Correct last day"
- **Who:** the page shows it to the same people as "End" and "Add a person", and `brand_members_update` decides. I tried a direct extension and a reopening of an ended row as all 14 roles on Demo Foods: only the Founder, Business Head, Head of Sales and the brand's Account Manager changed it. The same four could add the person again.
- **Heads and Team Leads:** all were refused, since this brand has no live contract line of their area in the seed. By reading, with one they could correct only people of that area, never themselves. `imports/brand_uploads` (that policy's tests) passed.
- **Reopening:** the form always sends a date, so it cannot clear the last day. A direct write can, by the same four people; that was already so before this task.
- **History:** the row's id, person and start date are not touched by the action. `audit_log` keeps the old and the new day; see N-1 for the History tab.
- **Two people at once:** the change applies only while the stored day is the one shown; otherwise it says nothing was changed.

## Health trigger
- Direct amber to red: the same four roles only. Finance got 42501; the others changed 0 rows.
- The owner and `service_role` are also refused when a new colour keeps the old reason.
- Green stores no reason. Green to red without a reason is refused.
- Changing another column on a red brand works and does not move `health_since`.

## The two e2e specs: the 1 is explained, and nothing leaks now
I replayed both specs' own fixture SQL, in order, in a rolled-back transaction.

| Order | Checklist items (7 expected) |
|---|---|
| F7 with the old shared label, then F27 | **1** |
| F27 again (a retry) | **8** |
| F7 with `e2e31`, then F27, then F27 again | 7, 7 |

These are CI's numbers. No joining date is involved. F7's two brands stay after cleanup and still name its Account Manager. `setup.nothing_to_hand_over` therefore says there is something to hand over, so the change to employee is not treated as a joiner's correction and adds only the one role item. The builder's replay probably had no brands left.

With its own label, F7 left no alerts, notifications, members or decisions behind, and raised its alert for its own brand only. What stays is two people and two brands with `e2e31` ids. The only other spec that uses `e2e27` is `f27-new-person`.

## The axe test (by reading only)
I found nothing that should fail: links and disclosure labels are 24 px high or have enough space around them, closed forms are not checked, and the sideways table can be focused. Colour contrast and real sizes need CI.

## Migrations
- Empty database: all 73 migrations applied, then the seeds.
- Seeds already present: I removed this migration's objects and applied it again in a rolled-back transaction. All 6 brands got `health_since` and the 3 reasons stayed.

## New, all Low
- **N-1 A correction can hide a gap.** Moving a past last day to a future day gives access back and makes the History tab show one unbroken membership. Only people who could add the person again can do it, and `audit_log` keeps both days. If unwanted, limit a correction to today or earlier and use "Add a person" for a return.
- **N-2 Some invisible characters still count as a reason**, for example U+200C, U+200D, U+2060, U+00AD and U+2800. It takes a deliberate paste by someone who may edit the brand.
- **N-3 One more check before staging.** A brand that already has an amber or red reason over 500 characters passes the migration, but every later change to that brand is refused until the reason is shortened. Add to the three counts in the build report: `select count(*) from brands where health in ('amber','red') and char_length(health_reason) > 500;`

## Commands
```
kdb.sh up          -> ready: 73 migrations
kdb.sh test        -> files=5 tests=2675 failed_files=0
  triggers/clients_brands 59, alerts/09_client_rules 28, imports/brand_uploads 44,
  schema/00_spec_columns 2508, rls/qa_p1t04b_probes 36
pnpm typecheck     -> 0
vitest (brands, require-me.test.ts) -> Test Files 9 passed (9), Tests 137 passed (137)
```
Mutant, 1 run: a caller's `health_since` kept on insert: killed (1 test). Restored, 59 of 59 passed.

Not run: any e2e, the full database and web suites, lint, format, build (CI). The private database is removed.

PASS
