# P5-L3 Home data: build report

2026-12-28, branch `p5-l3` from p1-foundation 20104268. Brief: `tools/briefs_this_pc/look-home-kpis.md` §3, 3a, 3b, 3c, 5b and row L3 of §6. Database and data layer only; no page changed. No table, column or policy changed, so `spec/spec.py` is untouched. Not committed.

## 1. Files

| File | What |
|---|---|
| `supabase/migrations/20261228030000_50_home_figures.sql` | 12 new home tiles, their helpers, three patches (§4) |
| `supabase/migrations/20261228031000_50_home_blocks.sql` | 9 functions for the blocks, their helpers |
| `supabase/tests/kpis/06_home_blocks.test.sql` | new, 45 tests |
| `supabase/tests/kpis/06_home.test.sql` | independent count for each new tile, three pinned lists |
| `supabase/perf/94_page_statements.sql` | 10 statements and the 4 figure strips |
| `web/src/components/home/data.ts`, `data.test.ts` | loaders with types, `PITCH_WORDS` |
| `docs/04-roles-permissions.md` §2 | who gets which figure and block |
| **Outside my list:** `web/src/components/home/tiles.ts`, `tiles.test.ts` (L4's) | Words of the 12 tiles (without them `/home/<tile>` answers 404 and `tiles.test.ts` fails) and `ROLE_FIGURES`. Two blocks at the end of `TILES` and of the file, one constant `IN_SCOPE` |

**Migration numbers.** The brief's §6 gives L3 `040000-049999` and L2 `030000-039999`; my task text gave me `030000-039999`, which I used. L2 needs another range for its page keys (`040000-049999` is free).

## 2. What L4 calls

All loaders are in `components/home/data.ts` with their TypeScript types. Money is paise. `null` from a loader = could not be read. `"none"` = not of this role. A null inside a row = not known; the count beside it says how many: never show it as 0.

### 2a. Figures strip (§1b, §3 block 6) — `loadFigures(): HomeFigure[] | null`

One call of `home_section` with the tiles of `ROLE_FIGURES[role]`. Each cell: `{label, tile, key?, money?, hot?, value: number|null, missing: number}`; it links to `tileHref(tile, key)`.

| Role | Cells |
|---|---|
| Founder, Business Head | Active brands `brands-active` · Monthly billing `unit-revenue` (sum) · Ad spend today `spend-today` (sum) · Overdue `unit-overdue` · Blocked `scope-blocked` · Alerts `scope-alerts` · Decisions open `decisions-open` |
| Digital Marketing Head, Operations Head, Team Lead | Open tasks in scope `scope-open` · Brands in scope `scope-brands` · Overdue `scope-overdue` · Blocked `scope-blocked` · Alerts · Waiting for my review `my-review` |
| Account Manager, Employee | My open tasks `my-open` · My brands `scope-brands` · Overdue `my-overdue` · Blocked `my-blocked` · Alerts · Waiting for my review |
| Head of Sales, Sales Ops | the same without the last, "Brands in scope" |
| Sales executive, HR, Talent, Finance | My open tasks · Overdue · Blocked · Alerts |
| Portal Admin | Mapped employees `people-mapped:mapped` · Never signed in `people-setup:not_signed_in`. L4 adds Connections healthy (`loadIntegrations` + `healthSummary`, as `AdminHome` does) and Roles defined (`APP_ROLES.length`) |

Example (Founder): `{label: "Ad spend today", tile: "spend-today", money: true, value: null, missing: 46}` → "Not known, 46 accounts not read". With `missing > 0` and a value: the sum and "2 accounts not read". Parts of `spend-today`: `read`, `not_read`, `not_connected`, `other_currency`.

### 2b. Unit cards (§3b) — existing `loadSection`

`loadSection(["unit-people", "unit-revenue", "unit-brands", "unit-overdue"])`: `units` (id, code, name in order) and per tile `keys[<unit code>]` (`unit-brands`: `<code>:<health>`, add the parts up). `unit-people` is new: `{"agency": {"n": 25}, "studio": {"n": 6}, "ai_studio": {"n": 5}, "tech": {"n": 5}, "other": {"n": 19}}`.

### 2c. Blocks

| Loader | SQL | Prototype block | Returns |
|---|---|---|---|
| `loadHomeAlerts(rows = 8)` | `home_alerts(p_rows int) → jsonb` | 9 Alerts (P:1287, `alertBox`); Founder: 5 rows | `{total int, keys {severity: int}, rows [{id uuid, severity, state, rule_code, title, detail, path, at timestamptz, owner_id uuid, owner text}]}`; critical first, then the longest waiting |
| `loadHomeWork(rows = 6)` | `home_work(p_rows int) → jsonb` | 11 Needs attention first / My work, soonest first | `{mode "attention"\|"mine", total, blocked, overdue int, review int\|null, rows [{id, key, title, status, priority, due_at, overdue bool, blocked bool, review bool, assignee_id, assignee, department, brand, brand_slug}]}` |
| `loadHomeMeetings(rows = 6)` | `home_meetings(p_rows int) → jsonb` | 12 Coming up | `{total, rows [{id, title, kind, starts_at, ends_at, organizer_id, organizer, people int, location, meet_url, path}]}` |
| `loadHomeDecisions(rows = 4)` | `home_decisions(p_rows int) → jsonb` | 13 Decisions required / you raised | `{total, late, rows [{id, title, context, impact, required_by date, late bool, owner_id, raised_by, decider_id, decider, brand, brand_slug, can_decide bool, path}]}`; null for roles without decisions |
| `loadBrandCards({rows?, brandIds?})` | `home_brands_cards(p_rows int, p_brand_ids uuid[]) → jsonb` | 8 My brands (`brandCard`), `/brands` | `{total, rows [{id, slug, name, kind, status, health, health_at, category, account_manager_id, account_manager, units [code], links [{id, kind, label, url}], ads, content}]}`, see below |
| `loadFeeMonths(months = 6)` | `home_fee_months(p_months int) → table` | 7 Billing by unit, last six months | rows `(month date, as_of date, unit_code text, unit_name text, amount bigint, fees int, missing int, known bool, before_panel bool)` |
| `loadCrossSell(rows = 6)` | `home_cross_sell(p_rows int) → jsonb` | 7 Pitch next | `{total, rows [{brand_id, slug, name, monthly_fee bigint, fee_missing bool, takes [code], missing [code], ideas [text]}]}`; words in `PITCH_WORDS`, before them the branch's name |
| `loadDepartments()` | `departments_overview() → table` | 14 Department gaps, `/departments` | rows `(id, code, name, unit_code, unit_name, lead_id, lead_name, people int, open int, overdue int, blocked int, update_state text, last_update date, health text)` |
| `loadDepartmentTeam(id)` | `department_team(p_department_id uuid) → table` | `/departments`, team tables | rows `(person_id, name, role, designation, is_lead bool, brands int, open int, overdue int, blocked int, update_state text, last_update date, reads_work bool)` |

Example rows (fictional volume data):

```
alerts   {"at":"2026-04-22T16:05:39Z","path":"/tasks","owner":"Volume Person 6","state":"open","title":"Volume alert 11980","detail":"Volume detail","severity":"critical","rule_code":"task_overdue", ids}
work     {"mode":"attention","total":810,"review":85,"blocked":251,"overdue":640,"rows":[{"key":"VOL-1116","title":"Volume task 1116","due_at":"2026-12-16T06:05:39Z","status":"assigned","priority":"normal","overdue":true,"blocked":false,"review":false,"assignee":"Volume Person 29","department":"SEO","brand":null, ids}]}
meetings {"kind":"internal","path":"/calendar/f058f6d7-…","title":"Volume meeting 161","people":3,"starts_at":"…","ends_at":"…","organizer":"Volume Person 5","location":null,"meet_url":null, ids}
decision {"title":"Volume decision 300","late":true,"required_by":"2026-03-13","raised_by":"Volume Person 45","decider":"Bharat T.","brand":"Volume Brand 26","context":null,"impact":null,"can_decide":true,"path":"/decisions/aea4…", ids}
fees     {"month":"2026-12-01","as_of":"2026-12-28","unit_code":"agency","unit_name":"Kiganto Agency","amount":96000000,"fees":32,"missing":0,"known":true,"before_panel":false}
pitch    {"name":"Volume Brand 1","slug":"volume-brand-1","monthly_fee":10000000,"fee_missing":false,"takes":["agency","ai_studio"],"missing":["studio","tech"],"ideas":["studio:ad_creatives","tech:crm"], id}
dept     {"code":"social_media","name":"Social media","unit_code":"agency","unit_name":"Kiganto Agency","lead_name":"Isha T.","people":7,"open":369,"overdue":156,"blocked":58,"update_state":"due","last_update":"2026-12-27","health":"red", ids}
team     {"name":"Volume Person 2","role":"team_lead","is_lead":true,"brands":3,"open":84,"overdue":42,"blocked":16,"update_state":"due","last_update":"2026-12-27","reads_work":true, id}
card.ads      (test fixture) {"accounts":2,"spend_today":1800000,"spend_at":"…","not_read":1,"cap":null,"no_cap":1,"leads":null,"sales":{"accounts":2,"counted":1,"spend":1300000,"revenue":2770000,"roas":2.13}}
card.ads      (leads)        {"accounts":1,"spend_today":5000,"not_read":0,"cap":100000,"no_cap":0,"sales":null,"leads":{"accounts":1,"counted":1,"spend":210000,"leads":14,"cost":15000}}
card.content  {"planned":2,"published":1}
```

### 2d. What the page builder must know

- **Alerts twice.** Reading alerts through their policy is the dearest part of a home (up to 0.2 s). `loadHomeAlerts().total` and the figure "Alerts" are the same number.
- **Fee months.** `known = false`: "No data". `amount = null` with `known`: no fee recorded or nothing ran: no column, not 0. One row per month and branch; `other` (fees not split by branch, no name) comes only if some month has any. Footnote to print: each month as it stood on its last day, this month today; at today's fees (a changed fee and a pause that is over are not kept); `before_panel` months may lack contracts that had ended before the panel was opened. Title "Monthly fees", not "Billing": these are not invoices.
- **Brand card.** `ads: null` = the person does not read its ad accounts, or it has none: no line. `ads.spend_today: null` = accounts, but none read in the last 3 hours: say so. `cap: null` with `no_cap > 0`: say "no cap on 1 account". ROAS is of the last 7 whole days, not today; `counted` of `accounts` were read whole. `content: null` = not theirs to read. `health: null` = not reviewed (older than 8 days). Order: red, amber, not reviewed, green, then by name.
- **`update_state`**: `submitted`, `late`, `due` (still time today), `missing`, `off`, `leave`, `not_due`, `not_asked`, `not_shown` (I may not read that person's updates). `last_update` null with `not_shown` is not "never". A department without a lead: `lead_id` and `update_state` null, "To confirm".
- **Team `brands`** counts the brands the reader can open; `reads_work = false`: the counts are the tasks the reader can open.
- **Health of a department** is the rule overdue + blocked: 3 or more red, 1 or 2 amber. Write it under the table. It is not an alert.
- `/departments` lists 1 department for a Team Lead, 4 / 7 for the two heads, all but Management for the two; other roles get an empty list: no access.
- "Overdue" keeps the panel's rule (not approved, closed or cancelled). The prototype leaves submitted work out.

## 3. Decisions

1. **Scope of a head or Team Lead** = tasks of their departments, and those they have, gave or review (the prototype's `seeTask`). A Team Lead can open more (other departments' tasks for a brand of theirs); that is not work they answer for. The older tiles `team-*` still count all they can see.
2. **Waiting for my review** exists only for roles that can approve a task. The prototype also shows it to sales, HR, Talent and Finance, where the database never lets it be more than 0.
3. **Accounts not read are out of the ad spend sum** and counted, also when they have an older reading of today.
4. "Active brands" and "Pitch next" take client brands that are active or on notice, as the unit cards do. "Brands in scope" and the cards take every brand that has not left, our own included.
5. Pitch rule 3 of the prototype ("Ad campaign creatives") has no service of that name here: it holds when a brand takes the Studio and ads but neither creative design nor creator production.
6. Meetings: the next 7 days, as the number "My meetings". The prototype shows the Founder everybody's; here one's own.
7. The four rows of docs/04 "S" for the Operations Head include no daily updates of Agency people who report to the Digital Marketing Head: shown as `not_shown`, no right widened.

## 4. Changed beside the new functions

- **A fault fixed:** the lists behind My meetings, Blockers by age and Handoffs opened `/calendar/<id>/<id>` (a page that does not exist) since `20261227091000`. Checked before and after; pinned by a test.
- `private.home_waiting` takes its task part from the new `private.home_task_reviews()`; it decides for all tasks at once. `06_home` (every decision tried as every role) and a new comparison with `can_write_task` pass.
- `ads_accounts` and `ads_totals` ask what the caller reads once, by the same two sets as the policy of `ad_accounts`.
- `private.home_rows` reads the alerts of a page together. `private.home_top_fees` and `home_brand_units` now ask the wider helpers `home_fees_on(day)` and `home_brand_services()`; same answers.
- `private.menu_order` (p5-round4, `20261228010000`) is made here only if it is not there, with the same text. My two test files also pass with that branch's migration applied.

## 5. Tests and numbers

Private database (`kdb.sh`), fresh from this tree.

```
95 files that touch home_*, ads_accounts, grants or shapes:
kdb summary: files=95 tests=9596 failed_files=1     (auth/session_check #10, the known stand-in gap)
```
After that I changed `home_alerts` and `home_rows` only, and ran on a new database:
```
kdb summary: files=14 tests=1339 failed_files=0     (kpis/05, 06, 06_blocks; access/03, 04, 05, 07; rls/01, 02, 03, 90, 91, 93; helpers/00)
ok imports/golive 108, triggers/tasks_handoffs_p5 44, triggers/ads 82, schema/00_spec_columns 2817, triggers/contract_life 59
```
A first start of that last run failed on `function plan(integer) does not exist`: I had started it before the database was loaded. Those 14 files were repeated in full. The five in the second line ran at the end of the first run, when pgTAP (which `kdb.sh` creates last, after the seeds) was there, and were not repeated.

Mutants (4, all caught): fees without the check of the caller; own work reviewed; a reading 4 hours old counted as today; every daily update told to everybody.

Web: typecheck clean (`rpc` accepts the new names; the types in `database.ts` are still to be regenerated), lint 0 errors, format clean, unit tests: see §7.

**Speed**, year of data (`perf/93`, `94`), milliseconds, quickest of 3 runs with other databases working on the PC; founder, bh, dmh, oh, hos, exec, ops, am, tl, emp, hr, talent, fin, admin:

```
home block alerts           11 9 128 104 101 171 126 156 145 151 150 170 140 145
home block work             10 10 69 66 1 2 2 2 58 5 1 2 2 2
home block brand cards      44 43 60 63 37 13 21 51 45 42 11 15 23 8
home block fee months       8 8 · cross-sell 6 6 · decisions 6 · meetings 20 · departments 27 · team 26 (worst role)
home tile figures (strip)   54 54 233 194 114 155 125 178 275 151 162 175 133 3
home tile ad-spend          dmh 73        (301 before)
home tile approvals         355 364 532 334 175 238 41 177 215 226 250 242 46    (before, one run under another load: 475 508 1101 851 280 322 54 264 686 353 841 793 140)
```
Every new statement is under 300 ms for all 14 roles in its quickest run. That is not the quicker of 2 as `94` prints it: in single runs under load the alerts went over the goal (`home_alerts` up to 345, the tile `scope-alerts` with its list up to 872). To be measured once more on a quiet PC. **Over the goal: "Waiting for my decision"** (`approvals`), which was there before, for the Founder, Business Head, Digital Marketing Head and Operations Head. What is left is `access_requests_overview()` with 2,000 waiting access requests in the volume. Not touched: it is the function that decides those requests.

## 6. Open

- `approvals` counts at most 200 access requests, because `access_requests_overview()` stops there. Only a matter with more than 200 waiting; seen while measuring, not changed.
- Types: `web/src/types/database.ts` to be regenerated by the coordinator.
- `ADM-03` (connections by ad and social account) belongs to L5; the admin home has only the integration connections, because the Portal Admin reads no ad accounts.
- e2e: none written, no page changed. L4's `f01-homes` and `f19-homes` cover the pages.
- LOG.md not touched (coordinator).

## 7. Unit tests of the web

```
pnpm test --maxWorkers=2
 Test Files  254 passed (254)
      Tests  4016 passed (4016)
```
