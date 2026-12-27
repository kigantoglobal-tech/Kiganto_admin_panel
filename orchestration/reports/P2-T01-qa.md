# P2-T01 QA review, round 1 (Brands)

Reviewed: `e33f5a5...ef2ca70`, plus the coordinator's `259b3ce` (types) and `9bee981` (one pgTAP file), which arrived during the review.

## Verdict
FAIL. One new e2e test cannot pass (D1), and three forms change a chosen value without saying so (D2). The database part, the access rules and the alert rule are right.

## Defects

### D1. High: the last F7 access test fails every time in CI
`web/e2e/f07-brands.spec.ts`, "an employee on the brand reads it and changes nothing", expects the worker not to see `contact@e2e27.example` and to read "Not shown to you". The worker is a current **executor** on the brand (fixture row, then added again as executor by the members test). `can_see_brand_contacts` and docs/04 §6 show contact details to every member except an observer.

I ran the spec's own fixture SQL and writes on a private database, then read as the worker:
```
worker contacts/fees/edit|t|f|f|E2E27 Contact:contact@e2e27.example
```
The application is right and the test is wrong. The group is serial, so the axe test after it is also skipped.
Fix: expect the executor to see the email, and check "Not shown to you" with an observer. Do not change the access rule.

### D2. Medium: dropdowns go back to their first value after a save
`BrandForms.tsx`: React resets the form after each action, and a `<select>` returns to the value it had when it was first shown, not to `state.values`. Checked with a temporary component test (removed), 3 of 4 cases failed:

| Case | Chosen | Shown afterwards |
|---|---|---|
| Add a link, address refused | Platform "other" | "drive_folder" |
| Add a person, refused | Person and role "reviewer" | No person, role "executor" |
| Edit a link's platform, saved | "other" | "drive_folder" (the old one) |

Correcting the address and saving again stores the wrong platform or role with no warning. In the third case, the next save puts the old platform back. The health radios are fine.
Fix: remount the select when its value changes (a `key`) or control it, and add these three cases as tests. `NewTaskForm.tsx` and other older forms use the same pattern; I did not test them, and they are outside this task.

### D3. Low: a failed services read on `/brands` says "No services recorded"
`loadBrands` ignores `services.error` and `closed.error` (G-10). The brand header handles the same failure correctly.

### D4. Low: an alert in the strip leaves the current tab
The strip links to `/brands/<slug>?alert=<id>` without `tab`, so on Work, Links or History it opens Overview and drops anything typed. No alert window exists yet (a known P1-T13 gap), so nothing opens. The History tab's own links keep the tab.

### D5. Low: the 1 working day is not pinned
Changing `after_working_days` from 1 to 2 leaves all 24 tests passing, because the test looks 2 days later. The behaviour is right (below). Add a check just before and at 1 working day, across a weekend and a holiday.

### D6. Low: a wrong last day cannot be corrected
Once `to_date` is set, even to a future day, the form is gone and `endMember` refuses the row.

## Acceptance criteria
| Criterion | Result |
|---|---|
| F7 e2e | Fails on D1. The other tests were traced against fixtures, labels and roles with no further problem found; not run |
| History lists every event type | Met. F7 names six kinds: remark, decision, stage change, SOW version, member change, alert. `HISTORY_KINDS` has the same six and a unit test covers all. As the Account Manager, the fixture returned rows of each kind (1, 1, 1, 1, 3, 1). There is no database enum for these |
| Internal brand | Met. "Internal" shows in list and header, there is no contract line, and `?tab=billing` opens Overview. Billing stays off for internal brands even once it is built |

## Follow-ups in the row
| Follow-up | Result |
|---|---|
| F1 deep link: linked person, real route, account deleted | Met by reading. The fixture insert ran, and that person sees only `placeholder-fitness` |
| requireMe scan on the syntax tree | Met, with accept and catch cases. Five older loader files are listed as exceptions |
| One home-link name | Met: "K, Kiganto OS home" |
| Sign-out from another device | Written; the selectors match the shell and `/no-access`. Not run |
| Thin pages replaced, badge and requireMe() kept | Met |

## brand_health_red
Red brand raised Saturday 6 March 2027, 12:30 IST; Sunday off, Monday 8 March made a holiday:
```
Sat 12:30: eps=1 live=1 lvl=0
Sat 12:45: eps=1 live=1 lvl=0
Sun: eps=1 live=1 lvl=0
Mon holiday 17:30: eps=1 live=1 lvl=0
Tue 12:15: eps=1 live=1 lvl=0
Tue 12:30: eps=1 live=1 lvl=3
Tue 12:45: eps=1 live=1 lvl=3
amber: eps=1 live=0
red again: eps=2 live=1 lvl=0
green: eps=2 live=0
```
One alert per episode, resolved by itself, escalated after 1 working day.

## Other checks
- **"Work on this brand"**: old links with `from`/`to` open the Work tab, the section and its roles are unchanged, and `f-brand-work.spec.ts` still matches by reading.
- **Other specs** that open brand pages (`n-threads`, `q-threads-review`, `f17-access`): the selectors I traced still match.
- **Changed pins**: justified. The rule count goes from 15 to 16. In the brands column matrix, `health` alone now meets the reason constraint, and `health_since` is added. The system replaces a caller's `health_since`, and `clients_brands` tests that. Nothing was weakened.
- **UI, by reading**: empty, error and no-access states, labels, sentence case, IST dates and ThreadBadge are in place apart from D3 and D4. 375 px and axe are covered only by the e2e, which has not run.

## Commands
```
kdb.sh test (7 files)  -> files=7 tests=2883 failed_files=0
  alerts/01, 07, 09, qa_p1t13_probes; rls/qa_p1t04b_probes; schema/00_spec_columns; triggers/clients_brands
pnpm typecheck         -> 0 (again on 9bee981: 0)
pnpm lint              -> 0
pnpm format:check      -> 0
pnpm test              -> Test Files 94 passed (94), Tests 1325 passed (1325)
pnpm build             -> 0 (on 9bee981)
python spec/spec.py    -> no diff
```
Mutants, 3 run: no first responders (killed), paused brands left out (killed), escalation after 2 working days (survived, D5).

The 7 database files ran on `ef2ca70`; `clients_brands.test.sql` changed afterwards in `9bee981` and I did not rerun it. My F1 probe stopped at a search query I had written with a wrong column name, so its cleanup SQL was not run. Not run: any e2e, the full database suite (security review), any page in a browser. The private database is removed.

FAIL
