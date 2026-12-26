# P4-T10 review: home pages v2 (security and QA, one review)

Head reviewed: `6baad45` (own commits `3be9e09`, `8b3d522`, `79f083e`). Independent of the builder, nothing fixed. Database: private `t410r`, 131 migrations, taken down. Clock: Sunday 27 December 2026, 00:29 to 00:40 in India (still Saturday in UTC), so every number below was read across the India midnight and a weekend.

**Result: FAIL.** No access fault. Two Medium faults give wrong data (Q-1, Q-2), and one browser test will fail in GitHub (Q-3).

## Security

**No finding.**

| Probe | Result |
|---|---|
| 16 callers (14 roles, a person who left, a login without a person) x 59 numbers, `home_section` and `home_records` = 944 pairs; five stand-ins active, two of them for the Business Head | 682 pairs are not the caller's: no number, no 0, no row, no error text. 262 are: the number equals the list's total |
| Each of the 630 rows those lists gave, looked up in its own table as the same caller | 0 rows the caller cannot read, 0 without a name or an address |
| Amounts, by caller | Founder and Business Head (`changes`, `unit-pipeline`, `unit-revenue`), Head of Sales (`pipeline`), Finance (`invoices-unpaid`, `payments-month`). Digital Marketing Head and Team Lead get percent only (`ad-spend`, `capacity`). Nobody else |
| `anon` | 42501 on all four functions |
| Stand-ins | get no number of the role they cover; only `approvals` can grow (but see Q-2) |
| Candidates, joiner sheets, leave, HR requests, reviews | Talent and HR only, and in `approvals` only for whoever decides (a leave request also for the direct manager) |
| `home_kpis` | FND-04 of the company: value for Founder and Business Head, `hidden` and no value for HR, no row for the other 11. Scope `person` is not answered |
| Odd input: null, empty, 1,000,000 characters, `%`, quotes, 100,000 tile names, largest integers, wrong JSON | empty answer or 0; `home_kpis` with an object gives 22023 "cannot extract elements". Nothing about records |
| Owner's-rights functions | 7, each asks who is calling, `search_path` set, no execute for `public`, `anon` or `service_role`. `format('%I')` only on a name from `home_tiles()` |
| Pages | `requireMe()` in every loader, section and in `/home/[tile]`. Addresses go through `isTile` (own properties only), `readKey` and `recordHref` |

## QA

### Findings

**Q-1, Medium, wrong money for the Founder. The fee written on the contract is left out of "monthly fees booked".**
`supabase/migrations/20261226100000_33_home.sql:166-178` (`private.home_top_fees`), used at `:405-409`.
- Only the fees of the service lines count. The fee of the contract counts only when it has no line at all.
- The panel asks for the other way round: "Enter the fee on the contract first, then add its services" (`web/src/app/(app)/sales/[code]/_components/Contracts.tsx:328`). `docs/02` F4: the contract's fee is the price; the lines count when it has none, or when they add up to more.
- Steps and result:

| Active client contract | Shown on the Founder's home |
|---|---|
| Fee Rs 3,00,000 a month, a Social media and a Video line without a fee of their own | Agency +1 line, Studio +1 line, **+Rs 0**, "1 without an amount" in each; the list says "No fee recorded", which is not true |
| Fee Rs 5,00,000 a month; Social media line Rs 1,00,000, AI agents line with only a one-time fee | Agency +Rs 1,00,000, AI Studio 1 line without money. **Rs 4,00,000 is nowhere, and nothing says so** |

- Fix: for each running contract compare its fee with the sum of its running lines. When the fee is higher, count the difference too: in the unit when all lines are of one unit, else under "Outside the four units" as "not split by service". "No fee recorded" only when neither the contract nor the line has one. Add both contracts above to `06_home`, and say the rule in `docs/04` note 17 (d).

**Q-2, Medium, wrong count. "Waiting for my decision" leaves out things the person can decide.** Same file, `:251-256` and `:285-288`.
The page says "What you can decide now, for yourself or for someone you cover for".
- (a) **Joiner sheets and joiner set-up requests of a colleague you cover for.** The query asks `approver_id = me` only, and row security hides the rows from a stand-in. With the Operations Head covering the Business Head's approvals, `joiner_sheet_review` answers `can_decide=true for Bharat T.`, and their home has no joiner; with nothing else waiting it says "Nothing waits for your decision." Same for a set-up request of the Account Manager covered by the Digital Marketing Head (`setup_request_card`: `can_decide=true`). The windows opened by `?joiner_approval=` and `?setup_request=` work for them.
- (b) **Milestones.** Shown only to Team Leads and Account Managers; `accepts_milestones` also says yes to the Business Head and the head over the department. When the Team Lead owns the project and it has no client brand, only the heads and the Business Head can accept it: it is on nobody's home.
- Fix: (a) a small owner's-rights helper that lists what `can_decide` allows, as `access_requests_overview` does, and names a joiner to a stand-in only as `joiner_sheet_review` does; (b) take the role condition out for the two heads, and for the Business Head at least when nobody else can accept. Test both with a cover, and with a project the lead owns.

**Q-3, Medium, the browser test will fail in GitHub.** `web/e2e/f01-homes.spec.ts`, Founder test: `[data-unit="tech"] [data-unit-kpi]` `toHaveCount(2)`. `79f083e` switched TEC-04 on, and `home_kpis` returns a row for it also when nothing was measured (checked: 3 rows for Tech). Fix: 3.

**Low**

| # | Where | What | Fix |
|---|---|---|---|
| Q-4 | `33_home.sql:293-295` | Handoffs are counted for the department's lead and for their stand-in without asking whether they can accept. An employee who covers the Team Lead has "Handoffs to accept 1", but accepting changes 0 rows; a Team Lead who asked for the handoff themselves is refused with 42501 | The conditions of `can_write_handoff`: role, not my own request |
| Q-5 | `:434-436` | A brand that improves from red to amber is listed as "Brands turned amber or red" in the critical colour (done through the API as the Account Manager) | Read the colour before from the audit log, or name the part "Health changed to amber or red" |
| Q-6 | `:442-446` | A lost deal of an internal brand counts; a won one does not | The same `coalesce(b.kind, 'client') = 'client'` |
| Q-7 | `:688`, `:712` | A SOW without a deal opens the brand page, which has no SOW to approve; only imports make them | Leave the link out, or show it |
| Q-8 | `:352`, `:516` with `home_rows` | "Overloaded" and the ad accounts are sorted by id and by reading time, not by how far over they are | Sort by amount |
| Q-9 | `home/[tile]/page.tsx:76` | `?from=99999999999` is more than the database's integer: "could not be loaded" instead of "no records this far down" | Cap it at 1,000,000 |
| Q-10 | `tiles.ts`, `keyWords` | `/home/unit-alerts?key=constructor` has the title "Open alerts by unit: function Object() { [native code] }" | `Object.hasOwn` |
| Q-11 | `components/home/data.ts`, `loadBoardRows` | People times 7 days in one read; the API gives at most 1,000 rows, so from about 143 people the update numbers would be lower than their lists, without a "+". Older code; the link to the exact list is new | Take the numbers from `home_section('{board,board-missing-7d}')` |
| Q-12 | `06_home.test.sql` | Two of my four mutants live: a won deal still in stage payment in the unit pipeline; "deals lost" over 8 days instead of 7 | One fixture each |
| Q-13 | `data.ts` (`homeRpc`), `brand-data.ts` | The casts "until database.ts is regenerated" are still there; it was, in `36bcc71` | Call the functions directly |

Not of this task: `docs/04` has note 9 twice; the main branch has it too.

### Numbers against my own count

Not with the builder's queries: I put records on the edges into the database and compared all numbers of all 14 roles before and after with what I had worked out by hand. Everything not named under the findings was exact, and no other number moved.

| Number | Edges |
|---|---|
| Overdue tasks: by unit, department, team, my own | 1 second ago in; cancelled and closed out; blocked, submitted and draft in; no unit goes to "Outside the four units" |
| My tasks today, this week, open, waiting for approval | 23:59:59 in India is today; Monday 00:00 is not this week on a Sunday |
| Capacity | 65, 80, 95, 110, 125, 140 %: up to 100, above 100, above 120 |
| Open alerts by unit, my alerts | snoozed in, auto-resolved out, without a department outside the units |
| Client brands by unit and by health | two units, two contracts of one unit (once), internal, paused, onboarding, health 8 days and 1 minute old |
| Monthly fees by unit | contract that starts and ends today in; tomorrow, yesterday, paused and cancelled out; line from tomorrow and until yesterday out; internal out; odd paise add up exactly; Q-1 |
| Pipeline by unit | two services of one unit once, two units both, unknown service outside, won in stage payment out, nurture and internal out, no value said |
| Pipeline by stage, my leads, follow-ups, leads without an owner, SOWs not written | as above; follow-up today |
| Calls without an owner, my calls | day 6 23:59:59 in, day 7 00:00 out, cancelled out |
| Blockers by age | 2 days ago 00:00 and the second before; 7 days ago 00:00 and the second before |
| Decisions: mine, others', raised by me, waiting | by today is not late, by yesterday is; cancelled and decided out |
| Unpaid invoices | empty total = amount + GST (119 paise); 1180 less 333 + 7 TDS + 40 + 1 = 799; void and internal out |
| Payments this month | 334; the last day of last month out, the first of this month in |
| Renewals | today and in 30 days in, 31 days out, ended and internal out |
| Changes of the last 7 days | won 6 days ago 00:00 in, one second earlier out; signed 6 days ago in, 7 out; milestone 1 and 7 days ago in, today, 8 days and on hold out |
| Meetings, leave, handoffs, people changes, people to set up | tonight 23:59 in, day 7 out, over a second ago out; approved leave out; last day in 30 days in, probation in 31 out; someone who has not joined yet is not "never signed in" |

An empty company gives 0 and empty lists, all four units, no money and no error; client reports are left out. Records past a page: read page by page in `06_home`, passes. KPIs: not measured, incomplete (value and "Data incomplete"), several numbers, nothing due, hidden and still running are each said in words.

### Speed

30,000 more tasks, 600 more open alerts and 100 more blockers, best of 3: Founder units 19 ms, company 31, approvals 20, changes 8; Operations Head departments 34; Team Lead approvals 54, blockers 55; **Digital Marketing Head departments 722 ms**; every other section 40 ms or less. The 0.7 s is about 300 alerts of their unit, each asked by the access rule. Acceptable: the section loads on its own, and that many open alerts is not a normal day. Do not copy the access rule for it; look again above about 1,000 open alerts in one unit.

### Pages and browser tests, by reading

- Every number is a link whose name is its visible text ("3 Overdue tasks"). Words stand beside every colour. No tables; lists wrap. Sentence case, plain words, no emoji.
- Each section waits on its own and says "could not be loaded" by itself; empty, no-access and past-the-end states are there.
- `f01-homes` (label e2e69) line by line: records fit the pages, but for Q-3. If Q-1 is fixed, its "without an amount" on the Studio card still holds: its contract's fee is all on the Agency line.
- `f19-homes`: the Founder's part moved to `f01-homes`; the two changed counts follow the new layout. Overdue tasks and alerts by unit are still counted from the tables. Nothing weakened.

### What depends on the next tasks

- **P4-T05:** HR's "Appraisals" appears with the first review; its rows open the person, not the review.
- **P4-T11:** the limits behind "Overloaded", "Behind", "Near the cap" and "Renews soon" are alert settings; changing them there changes these numbers at once. The words "8 days", "3 hours" and "after the 15th" are fixed text.
- **P4-T12:** alert rows open the record, not the alert window.

### Commands

```
kdb test: ok kpis/06_home plan=40 ok=40 | ok rls/01_grants 35 | ok rls/02_policy_shape 16 | ok rls/03_policy_shape_t04 42
vitest (home, brands, kpis, page, client-values, client-server): 46 files, 525 passed, 1 failed
  failed: brands/[slug]/_components/CompetitorsBudgetPages.test.tsx "approves only the plan the person has read"
  (not of this task; alone: 16 passed. It depends on timing under load)
typecheck ok, eslint ok, prettier ok (files of this task)
clientconst.py found 0, clientserver.py found 0, linkscan.py 7, none in files of this task
```

Mutants (4, in the database only): blockers up to 3 days caught (#2); a record's name told without asking caught (#25); a won deal in the unit pipeline alive; lost deals over 8 days alive.

### Not checked

`kdb.sh all`, `pnpm build` and the browser tests (GitHub runs them); the pages in a real browser, so 375 px, contrast and focus are by reading; deliverables and ad spend only through `06_home`, which passed; the behaviour on a public holiday; PostgREST itself (all calls were made in the database as the signed-in role).

FAIL
