# Roles, reach and row level security

The access rules are enforced in Postgres with row level security (RLS) on every table. The UI hiding a button is a convenience, never the control. Every rule below has a pgTAP test in `supabase/tests/rls/` (BUILD_PLAN P1-T08).

## 1. Account types

| Role (`app_role`) | Who | Reach by default |
|---|---|---|
| `founder` | Founder | Everything, reading and writing (§3 note 15), except `people_private` content (sees `documents_complete` only) |
| `business_head` | Business Head | Everything, reading and writing (§3 note 15), except `people_private` |
| `digital_marketing_head` | Head of the Agency unit | Agency unit: its departments, brands with an Agency service, Agency people |
| `operations_head` | Operations Head | All four units that work for clients (Kiganto Agency, Studio, AI, Tech): their departments, tasks and projects, and the brands with a service of theirs (note ²³). Not Management and Shared functions |
| `sales_head` | Head of Sales | All opportunities, all brands (commercial view), sales, sales ops and account management people |
| `sales_exec` | Sales executive | Own opportunities and calls |
| `sales_ops` | Sales Operations / CRM coordinator | All opportunities (no contract fees), lead routing |
| `account_manager` | Account Manager | Own brands (`brands.account_manager_id`) and assigned opportunities |
| `team_lead` | Head of a department | Own department's people, tasks, projects; brands with a service of their department |
| `employee` | Everyone else | Own work; brands, projects and tasks they are a member of |
| `hr` | HR | All people records incl. `people_private`; `people_costs` (read and write, user decision 2026-12-23); leave, HR requests, joiner checklists; submitted-or-missing status of updates; performance reviews |
| `talent` | Talent Management | Requisitions, candidates, interviews |
| `finance` | Finance / accounts | Contracts, invoices, payments, `people_costs` |
| `portal_admin` | IT | Settings, integrations, imports, sync runs, audit log; **no** business records beyond names |

A person has one role. Extra reach comes from `access_grants` (unit, department, brand or project), `brand_members` and `project_members`.

## 2. Home page per role

What each number counts is in `private.home_facts`, and which role has it in `private.home_tiles()` (note ¹⁷).

Every home has the blocks of the prototype in its order (P5 L4, 2026-12-28; `components/home/WorkHome.tsx`): a title and one sentence on what the person sees, **Get started** as one line while a step is open, the line "daily update not submitted" while it is due, and the figures. Then, each only when the database gives the person something of it:

| Role | Blocks, from top to bottom |
|---|---|
| Founder, Business Head | "Company today": the four branches (people, monthly fees, brands, overdue tasks), monthly fees by branch of six months beside the alerts, pitch next, sales calls today and tomorrow |
| Digital Marketing Head, Operations Head, Team Lead, Head of Sales, Sales Ops, Account Manager, Employee | Brands with a button to every account (12 for an Employee or Account Manager, else 6), alerts. Whoever works in sales: calls today and tomorrow |
| Sales executive, HR, Talent, Finance | Alerts; the Sales executive also calls. No brands |
| All of these, then | Needs attention first (who leads work) or my work, beside the next meetings; decisions required or raised; what waits for my decision; department gaps (Founder, Business Head and the two heads); the scorecard, without a heading when a role has no KPI |
| Portal Admin | "Access administration": people who never signed in beside the newest changes of the audit log, alerts, scorecard |

Last, **More for you**: what the prototype does not have, one line for each matter with only the parts that are not 0. Which lines a role has: `ROLE_SECTIONS` in `components/home/tiles.ts`. The Founder and the Business Head also have the branches side by side there (alerts, brands by health, pipeline, the way to the scorecard), the two heads their departments. A user without a role cannot exist: `people.role` is required.

`role_profiles.home_page` chooses the layout. It never widens anything: a role pointed at another layout gets the blocks the database answers for the role.

**The figures and blocks of the prototype** (P5 L3, 2026-12-28; `20261228030000_50_home_figures`, `20261228031000_50_home_blocks`). No right is widened: they read as the person (RLS), and a part the role does not read is left out, not shown as 0.

| Block | Who | What it reads |
|---|---|---|
| Figures strip (`ROLE_FIGURES` in `components/home/tiles.ts`) | everybody, own set per role | Tiles of `private.home_tiles()`; each opens its list |
| Tasks "in scope" | Founder, Business Head: all. Digital Marketing Head, Operations Head, Team Lead: of their departments, and those they have, gave or review | `private.home_scope_tasks()`. Narrower than what a Team Lead can open (work of other departments for a brand of theirs) |
| Waiting for my review | roles that can approve a task | `private.home_task_reviews()`, the rule of `can_write_task`. The Head of Sales and HR have it for the people they check (note ²⁶); Sales, Sales Ops, Talent and Finance approve no task and have no such number |
| Ad spend today, monthly fees by branch and by month, pitch next | Founder, Business Head | Nobody else is answered, also when they read a part of it on another page |
| Brand card (`home_brands_cards`) | whoever can open the brand | Never a fee. Ads only for who reads the brand's ad accounts, posts only for who reads its content: Sales Ops have neither |
| Alerts | everybody | Every open alert they can open, not only their own |
| Departments (`departments_overview`, `department_team`; page `/departments`) | Founder, Business Head: all but Management. Digital Marketing Head, Operations Head, Team Lead: their own. Nobody else | Counts of tasks they can open. The daily update of a person only for whoever reads that person's updates: the Operations Head does not see those of Agency people who report to somebody else ("not shown") |
| Mapped employees | Portal Admin | Only whether a person has a sign-in, never the account |

## 3. Module access matrix

The Founder and the Business Head read this table in the panel, in plain words, under Admin, **Roles and visibility** (`/admin/roles`). Whoever changes a cell here changes it in `web/src/app/(app)/admin/roles/_lib/matrix.ts` too: a test compares the two. That page changes nothing.

R = read, W = write, O = own records only, S = scoped (own brands, own department, the units they oversee), — = none. Column fees, contact details and `pii` columns have their own column-level rules in §6.

| Module | Founder¹⁵ | BH¹⁵ | DMH | Ops | Sales head | Sales | Sales ops | AM | TL | Emp | HR | Talent | Finance | Admin |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Home dashboards¹⁷ | R | R | S | S | S | O | S | S | S | O | S | S | S | S |
| Brands | RW | RW | S, assign⁴ | S, assign⁴ | RW | — | R | S W | S, assign⁴ | S | — | — | R | — |
| Sales pipeline | RW | RW | — | — | RW | O W | RW | S W | brief only | — | — | — | R | — |
| Contracts and fees | RW | RW | — | — | RW | — | — | S | — | — | — | — | RW | — |
| Pitches²⁴ | RW | RW | — | — | R, own W | — | — | S, own W | — | — | — | — | R | — |
| SOW⁷ | RW, approve | RW, approve | S | S | R | — | — | S W | S W | S | — | — | R | — |
| Invoices and payments | RW | RW | — | — | R | — | — | S, mark sent⁶ | — | — | — | — | RW | — |
| Tasks and projects²⁶ | RW | RW | S W | S W | S W | O | O | S W | S W | O W | — | — | — | — |
| Checking tasks²⁶ | RW, approve | RW, approve | S decide | S decide | S decide | — | — | S decide | S decide | — | S decide | — | — | — |
| Content¹², ads¹¹, SEO¹⁰, influencer, studio⁸ | RW | RW | S W | S | R | — | — | S | S W | S W | — | — | — | — |
| Client reports¹³ | RW, send | RW, send | S, send | S | R | — | R | S W, send | S W | S | — | — | R | — |
| Daily updates²² | R, O W | R, O W | S | S | S | O W | O W | O W, brand lines⁵ | S | O W | submitted or missing | O W | O W | — |
| Weekly summaries | RW | RW | S | S | S | — | — | — | S W | — | — | — | — | — |
| People directory¹⁸ | RW | RW | R | R | R | R | R | R | R | R | RW | R | R | R |
| People private | flag only | — | — | — | — | — | — | — | — | — | RW | — | — | — |
| People costs | RW | RW | — | — | — | — | — | — | — | — | RW¹ | — | RW | — |
| KPIs and targets²⁵ | RW | RW | S | S | S | O | O | O | S W targets | O | R, no money⁹ | O | O | O |
| Holidays | RW | RW | R | R | R | R | R | R | R | R | RW | R | R | R |
| Performance reviews²⁰ | RW, not their own | RW, not their own | S | — | S | O | O | O | S W | O | RW | O | O | — |
| Leave, HR requests | RW, not their own | RW, not their own | — | — | — | O | O | O | S decide | O | RW | O | O | — |
| Hiring¹⁴ | RW, approve | RW, approve | — | — | — | — | — | — | S W | — | R, offer answer and joining | RW | — | — |
| Decisions | RW | RW | raise | raise | raise | — | — | raise | raise | — | — | — | — | — |
| Remarks | on what they can see, plus threads they are in | | | | | | | | | | | | | |
| Chats between people²⁷ | those they are in, and no others | | | | | | | | | | | | | |
| Alerts | R all | R all | S | S | S | O | O | O | S | O | S | S | S | integration only |
| Settings, alert thresholds¹⁶ | RW | RW | — | — | — | — | — | — | — | — | — | — | — | RW (no business thresholds) |
| Integrations, imports, sync runs | RW², import all but `people_private` | RW², import all but `people_private` | import brand members³ | import brand members³ | import brands, brand members³, contracts²¹ | — | — | import brand members³ | import brand members³ | — | import people, people costs¹, holidays | — | import billing, people costs | RW² |
| Google Sheets, live | connect, choose, stop; start their own | connect, choose, stop; start their own | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | start and stop a tab that acts for them | connect, choose, stop; start their own |
| Audit log¹⁶ | R | R | — | — | — | — | — | — | — | — | — | — | — | R |

¹ User decision, 2026-12-23: "HR may upload `people_costs.csv` and may read `people_costs`, for now. Finance keeps both rights." HR writes people costs as Finance does (insert, update; P1-T18 round 2).

² Connections are set up by the Portal Admin, the Founder and the Business Head (note 15); the three read their health and the sync runs. Nobody reads a token in the panel, whatever their role: it is in Supabase Vault, and the panel says only whether one is stored; a run's saved place and Vault name are hidden from everyone too (P3-T01).

   The Portal Admin may upload any import sheet, but every row is written as the uploader, through these same rules, so it loads only the reference sheets it may write (allowed email domains, business units, departments, sectors, services); business sheets are refused row by row (§1: no business records). The page therefore offers the Portal Admin those five sheets only, and every other role the sheets whose rows it may write (P5, `offers` in the import function). `templates/import/README.md` lists who can load each sheet (P1-T07, P1-T18 QA O-1).

³ User decision, 2026-12-24: the Business Head and the leads and heads (Digital Marketing Head, Operations Head, Head of Sales, Account Manager, Team Lead) may upload `brands.csv` and `brand_members.csv` at go-live, instead of typing the brands into the panel by hand; the Founder, who writes brands, is included (since note 15 the Founder and the Business Head load every sheet but `people_private.csv`). The Business Head fills the files privately, and in the panel each person still sees only the brands they are on. Upload only: no write right is widened. Every row is written as the uploader, through the same rules as the panel (note ²), so each role loads only the rows it may already write and every other row is refused with its row number and reason; one refused row writes nothing. The Founder, the Business Head and the Head of Sales load both files; the Account Manager loads the members of its own brands but no brands (only those three create a brand or set its Account Manager); the Digital Marketing Head, the Operations Head and the Team Lead load no brand, and load members in their own area (note ⁴; the Operations Head in all four units).

⁴ User decision, 2026-12-24 (second message), narrowed after the first security and QA reviews (P1-T24 round 2, architect decisions 2026-12-24): the Operations Head, the Digital Marketing Head and the Team Lead assign people to brands in their own area, in the panel and by uploading `brand_members.csv`; they never create or edit brands. **The Operations Head's area is all four units that work for clients, by role** (user decision, 28 Dec 2026: "the Operations Head can do it for all of them; a Team Lead does it for their own branch"): every unit of `private.operations_unit_ids()` (note ²³), and any other they head. For the other two it is the home or led one only. For none of them is it ever a read grant (`access_grants`) or a stand-in turn (delegation), so whoever covers for an Operations Head assigns nobody by it. The Digital Marketing Head works in the units they head (`business_units.head_person_id`) plus their home unit unless it is Management; the Team Lead in its home department plus the departments it leads (`departments.lead_person_id`). The person and a live contract line of the brand (contract draft, active or paused; line not ended) must be in the same unit (Operations Head, Digital Marketing Head) or the same department (Team Lead; the row names that department). None of the three assigns themselves, the Founder or the Business Head, or names a member as `account_manager` (the brand's AM is set on the brand by the Head of Sales or the Business Head). Anything outside the area is refused. Contracts come first: a brand with no live contract line of their unit or department is refused with "No live contract line of your unit or department on this brand yet. Ask the Business Head to add this person, or add the contract first.", so at go-live, before contracts are entered, the Business Head loads the members. An assignment is ended with `to_date`, never deleted. The Founder and the Business Head keep full rights on brands and members; the Head of Sales and the Account Manager are unchanged; no `brands` write is widened (helper `can_edit_brand_members`, P1-T24). The brand page asks `brand_team_choices` whom an Operations Head, a Digital Marketing Head or a Team Lead may add and whose time they may end, and offers only that.

⁵ User decision, 2026-12-24 ("brand lines only"): the Account Manager is the bridge between sales, the company and the brand. For each brand they manage (`brands.account_manager_id`), they see who is assigned (`brand_members`, current and past), every task's status and history on the brand (already in "Tasks and projects S W"), and, per person and day, the daily update lines logged to that brand: the linked task, the hours, the person and `work_date`, and whether the day's update was submitted ("Update not submitted" when it was not, G-10). They never see the rest of the daily update: not `completed`, `in_progress`, `pending`, `blocker`, `next_step`, `dept_fields`, `submitted_at` or `is_late`, not lines for other brands, not lines with no brand. This is a read-only, brand-scoped path, the `security definer` function `public.brand_work_lines(brand, from, to)` (P1-T26); the `daily_updates` and `daily_update_items` policies are not widened. It serves the brand's AM, the Founder and the Business Head only; the Head of Sales, other AMs, Team Leads, employees and every other role get nothing from it. A line on a task the AM cannot read shows without the task. Days with no update owed (day off, holiday, approved leave, before joining) read "No update due", without the reason. The lines come from the author's daily update form (P5, 2026-12-27): only the author writes them, on a task they can read or a client they work on (`can_log_daily_item`); the task and the client of a line never change, so its hours can be corrected, or the line taken off, after they have left the client.

⁶ 2026-12-25, coordinator's choice, told to the user (P2-T06 security review M-1): the Account Manager reads the invoices and payments of their own brands and marks an invoice sent. They may take "sent" back until the due date has passed (India time); after that only Finance does, because it would restart the unpaid alert (coordinator's decision, 2026-12-25, R-2). While it is not sent they may also correct its month, contract or brand. Adding an invoice, its amounts, voiding it or bringing it back, credit notes and payments are Finance's, the Business Head's and the Founder's (`private.writes_billing()`, note 15); where this note says Finance it means these three. Before this the row said "S W".

⁷ User decision, 2026-12-25 (Q-15): the Business Head and the Founder approve any SOW, one they wrote themselves included; nobody else approves one (function `approve_sow`). The amount of a deal is not approved by anyone. The SOW is read by delivery teams, so it holds no price: the approver sees the price and the contract's fee, pricing and term through `sow_approval_values`, which answers only those two. Keep prices out of the SOW file too, because everyone who reads the SOW can open its link.

⁸ User decisions, 2026-12-25 (P3-T08 round 2), Studio only. No read or write right is widened. (a) An item leaves internal review only when someone who has neither owned it since production started nor put in final files has approved its files as they are now: a Team Lead who works on an item needs another reviewer. The same people do not check its handover. The Business Head and the Founder may approve their own. New files, or going back to Changes, void the approval; from client review on only the lead changes the files, and nobody does once they are handed over. (b) The client's answer is recorded at client review by the brand's Account Manager, the Business Head, the Founder, or an active delegate who covers the Account Manager's approvals (F17), as far as the cover rules already allow it: only a reviewer who reads the brand's Studio items and did not work on this one. A cover gives no new read access: someone who covers approvals but does not read the brand cannot record it. It is optional before delivery, and the page says when it is missing. (c) The Account Manager and the Digital Marketing Head have the Studio menu link and see there what they could already read. The Business Head and the Founder write Studio work themselves and may own an item (note 15).

¹² P3-T05, 2026-12-26, content posts. No read or write right is widened. (a) QC is passed by a Team Lead who reads the brand's posts and has neither owned, designed nor changed what goes out, nor worked on the Studio item it uses (its owners since production began, and whoever put in its files); the page names them. The Business Head and the Founder write posts (note 15), may own one and may check their own. (b) The brand's Account Manager records the client's answer, as a review, and changes nothing else on a post (before, they could also edit its text and status). An active delegate for their approvals does the same, if they are a reviewer who did not work on the post; so do the Business Head and the Founder. TODO(user question, 2026-12-26): as decided for Studio (note 8). (c) Social accounts, their monthly plan and owner are entered by the Team Lead or the Digital Marketing Head, not by an employee, because the plan is what the employee is measured by. (d) Team Leads, the Business Head and the Founder write the QC checklists and choose the one in use; everyone reads them.

⁹ 2026-12-26, coordinator's choice, told to the user (P4-T01 review M-5): HR reads every scorecard except the KPIs made of money, because HR reads no deals, contracts or ad accounts. Money is a KPI in rupees (`kpi_definitions.unit = 'inr'`: FND-04, SAL-06, ADS-03, ADS-04) or a ratio of two amounts (ADS-02, ADS-05). The rule covers the number, its breakdown, its records and its target (`can_see_kpi`), and since P4-T04 the remarks on it: a remark on a KPI is read by whoever reads that KPI. Rates and counts stay: HR needs them for appraisals.
¹⁰ SEO (P3-T06), no reach changed. Within the W of this row, the columns the spec gives to the Team Lead (`@tl`) are not the Employee's, and the database refuses them: adding or changing a website and its Google properties, a keyword's target, priority and tracking, an issue's severity, priority, month, owner and due date. The Employee adds keywords and issues, sets the page a keyword should lead to, and an issue's text, status and days. The Business Head and the Founder write as the Team Lead does (note 15). The numbers and how a source was read are the sync's only. The Portal Admin sets up the two connections and sees no website (§1).
¹¹ Ads (P3-T04, 2026-12-26, builder's default, to be confirmed by the user). No read or write right is widened. (a) The people of this row's W enter ad accounts, record changes and tracking checks and plan launches. The daily cap, monthly budget, ROAS floor, cost targets, objective and owner of an account, and archiving it, are only the Team Lead's, the Digital Marketing Head's and the two's of note 15: raising the cap also ends the alert about it. The column guard enforces it. The time zone is typed when the account is entered, corrected by the same people until the first read, and by nobody after it: then it is the platform's. (b) The Portal Admin enters no ad accounts: they are business records (§1). They get one alert for a connection whose accounts are disconnected, with a count and no brand. (c) Who reads an ad account also sees its share of the brand's approved budget plan of the month, as the account's budget.
¹³ P3-T09. Whoever can open the brand reads its reports, and who got them (names and channels, never an address). "W" is the summary of a monthly draft. "Send" is approve, send and correct. Everything else on a report is the system's: nobody writes a number, a state or "sent" by hand. The Founder and the Business Head write and send (note 15).
¹⁴ Defaults of P4-T07, 2026-12-26, to be confirmed by the user. (a) **Requisitions:** Team Leads raise them for their department, Talent, the Business Head and the Founder for any. Where this note names the Business Head, the Founder does the same (note 15). The Founder or the Business Head approves, their own too, and nobody else (user decision, 2026-12-26); the page and the history show who raised it and who last changed the department, role or reason, and the Founder is told when the Business Head approves their own. After approval Talent and the Business Head open, hold, fill or cancel. (b) **Candidates:** Talent and the Business Head change the details and move a candidate through every step (only HR or the Business Head says someone joined); the hiring Team Lead adds one and moves them up to the interviews or out; HR records the answer to the offer and the joining. (c) **Interviewers** are only people this row already lets see the candidate: Founder, Business Head, HR, Talent, the department's Team Lead. An employee does not interview in the panel, because they would then see personal data nobody gave them. (d) **Feedback** is each interviewer's own, sent once. Everyone who sees the candidate reads it, except an interviewer who has not sent theirs yet. (e) **The meeting** of an interview carries the role and no name, agenda, outcome or guest, because the managers of everyone on it can read a meeting; its place does not name the candidate either. Whoever may book for a candidate calls it off, whoever booked it. An interviewer on approved leave is shown as busy, never as on leave. Talent sees every interview on the Hiring page; the Calendar shows a person only the meetings they may read. (f) No candidate is named in a notification, an alert, the search or the audit log.

¹⁸ 2026-12-26, P4-T09: the Founder and the Business Head write a person's role, unit, department, manager and last working day through Admin, People and roles, HR within its limits; the table is in §7. The other fields of the record are HR's and theirs. Nobody changes their own. HR takes an exit back only for the roles it may give, because coming back gives everything the post gives (review M-2).
²⁰ Performance reviews (P4-T05). Who reads one is §6. Nobody starts, writes, shares, corrects or cancels a review of themselves, whatever their role.

| State | Who reads it | What may happen |
|---|---|---|
| Draft | Its reviewer, the managers above the person, HR, the Founder, the Business Head | Its reviewer and HR write it, and a Team Lead above the person; only the reviewer shares it. HR changes the reviewer and the due day, and cancels it. The reviewer may drop a correction they opened |
| Shared (`submitted`) | The same, and the person | The person acknowledges it with a comment. Nothing else changes, for anyone |
| Acknowledged | The same | Nothing changes |
| Cancelled | As a draft | Nothing changes; a new review for the period can be started |

- A shared or acknowledged review is corrected with a new version, by its reviewer. When that reviewer has left or is not above the person any more, the manager of today who may review them can do it.
- **The Founder and the Business Head** do for every review but their own what this table gives to HR and to the reviewer (note 15). Whoever of them shares one is its reviewer from then on, so the person reads who wrote it.
- **Reviewer** can be a Digital Marketing Head, Head of Sales or Team Lead above the person, HR for its own reports, and (Q-43, its default) the Business Head and the Founder for whoever reports to them directly. Whoever has no such reviewer above them, for example only the Operations Head, is reviewed by the Business Head: TODO(user question, 2026-12-27). A reviewer who is not above the person any more still reads what they were named on. In a draft of theirs, a correction included, that is also the KPI numbers of its own period made after the person moved, money included; they need them to finish it. Never those of another period.
- **Direct writes** follow the same rules as the pages: the person, the period and the version of a review never change, a period is a quarter or a half year written one way, only HR changes the due day, and a review without a score and a text, with a goal without a date, or a correction without a reason is not shared.
- **KPI numbers.** `kpi_snapshot` cannot be read from the table. `performance_review_kpis(id)` gives it to whoever reads the review; HR gets only the name of a KPI made of money (note 9).
- **One place:** `private.runs_reviews()` says who starts, hands over and cancels reviews. It includes the Founder and the Business Head (note 15). The service role reads reviews and cannot write them.

¹⁶ P4-T11, 2026-12-26, builder's defaults, to be confirmed by the user. No right to change or read a record is widened. (a) **Values:** a signed-in person's settings value is checked in the database (`private.setting_rule`, trigger `values_check`) against the type and limits of its key; a key without a rule keeps the shape of its value. The daily update reminder is at least 15 minutes before the cut-off, office hours last at least 4 hours, a weekly summary that is due on a Sunday is due by 23:30, the day the panel was opened is a day from 2020 to a year ahead or empty (it decides from when updates are owed, so only the Founder and the Business Head change it, never HR or the Portal Admin), a time zone is that of a place and is asked about once more, whole numbers are digits only, and a more serious issue or defect never gets more time than a less serious one. Alert thresholds have limits by their unit (`alerts.param_limit`): 1 to 365 days, 60 working days, 720 hours, the 28th of a month, 1,000 percent. Nobody signed in changes the key of a setting, or the code, name or schedule of a rule: they belong to the release. (b) **Last change:** `/admin/settings` and `/admin/alert-rules` show the Founder, the Business Head and the Portal Admin who changed a key or a rule last, and when (`settings_overview`, `alert_rules_state`). Earlier changes come from the audit log (`config_changes`, the newest five of each) and are shown only to who reads it. (c) **Open alerts** of a rule are counted for the Founder and the Business Head; the Portal Admin gets the count of the integration rules only. (d) **Audit log:** `/admin/audit` only reads. Which entries there are is what `audit_log_select` gives; what they held comes from `audit_images`, which hides every column that is hidden today, in entries from before it was hidden too (the log itself is never rewritten); a link to a record is there only when the person can read that record now. `audit_coverage` names the hidden and the unrecorded columns, never their values, and only to who reads the log. The web asks one function who that is (`admin/audit/_lib/access.ts`).

¹⁵ User decision, 2026-12-25 (P2-T11): "business head has all the approvals and all the accesses and all the rights"; the Business Head and the Founder can do anything. They write every module above through the same policies, guards, history, notifications, version checks and money rules as the roles that write it, on every brand, department and project.

- **All the approvals.** They approve and decide whatever someone else may: SOWs, budget plans, content, creators and studio items, tasks, handoffs, milestones and proposals of AI and Tech projects, leave, access requests, joiner sheets and setup requests, requisitions and client reports, also in place of the person who was asked. Rules of the kind "whoever did the work does not approve it" do not hold them back: their own SOW, budget plan, content, studio item (the review and its handover check), task, handoff, milestone, project proposal, joiner sheet or setup request is theirs to approve. The database records who did: whoever of them creates a joiner sheet is its approver, and whoever shares a review is its reviewer.
- **A cover gives nothing of this.** Who covers for one of them decides what they decided before, as their stand-in; whatever the other one of the two decided goes on being asked of that one.
- **The other one is told** (`role_changed`) when one of them adds a sign-in email domain, makes someone Portal Admin, Business Head or Founder, or brings such a person back, and when the Founder makes someone HR; both are told when somebody does it who covers for one of them; the entry is in the audit log.
- **HR only with the Founder's approval** (user decision, 2026-12-27, Q-44). However the Business Head, or somebody who covers for either of the two, makes a person HR (role change, joiner sheet, import, bringing somebody back, a direct write), the person keeps the role they had; somebody new or back is an Employee. A `setup_requests` row of the kind `hr_role` waits, and the Founder is told at once. Only the Founder in person approves it, or refuses it with a reason; nobody who covers for them can. The Business Head can take it back and hears the answer. It ends by itself when the person gets another role or leaves. While it waits, the sign-in email of the person does not change, nor that of an HR person who has not signed in yet. Without a Founder who can sign in, nobody is made HR. Somebody added after their last day is an Employee too. When the Founder makes someone HR it counts at once. Who was HR before stays HR, and leaving that role needs no approval.
- **Never:** their own leave, HR request, access request or performance review; `people_private` (HR's alone, and with it the files and remarks on a person or a joiner sheet; a person they add has no private details until HR adds them); other people's daily updates; the audit log, which they read and nobody changes, and where a review about themselves that is not shared stays closed to them; deleting anything (G-02); values the system computes or syncs (KPI measurements, synced rows, counts, times, who accepted); a token of an integration, which nobody reads. Only the Founder makes someone Founder or Business Head, or changes the record of one (§7). Nobody changes the work email of a person who signs in already, because sign-in links by it.
- **Frozen stays frozen.** A signed SOW, a cancelled payment, a shared review, an approved task's due date and the like are closed to them too; the correction is the one that exists for everyone (a new SOW version, a new payment, a new version of the review). And what nobody does by hand, they do not either: a candidate's stage, a client's approval of a post, a passed QC and the state of a client report come only from the step that everyone uses, with its checks.
- **In the database** the rule is `private.holds(roles)` for the caller and `private.approves_own(person)` for a person; `isTop()` in the web. A new module asks these and does not list the two roles again.
- **New to read:** the text of an HR request, which was between the person and HR before, and who has acknowledged which policy.
- **A request about the Business Head is the Founder's alone** (user decision, 2026-12-27, Q-45). Whoever writes to HR, but the two, chooses first who reads it. `hr_requests.founder_only` is read by the Founder in person and by who wrote it: not HR, the Business Head, the Portal Admin or anybody who covers for one of them. It is in no list, count, search, alert or KPI of theirs (HR-05 leaves it out), its audit entries are open to the Founder only, and an unknown request and a closed one give the same answer. Requests to HR have no remarks. The choice cannot be changed after sending; only the Founder can give the request to HR, after a warning, and then HR and the Business Head read it. Its audit entries stay the Founder's. Without a Founder who can sign in, the form says so and does not send it. Requests from before keep their readers.

¹⁷ Builder's defaults of P4-T10, 2026-12-26, to be confirmed by the user. (a) A number on a home counts only records its reader may open (RLS), and clicking it lists exactly those (`/home/<number>`). A number of another role is not answered, not as 0 either, and its list is closed by address too. (b) No right is widened; the homes show less than the matrix allows: amounts of money only to the Founder, the Business Head, the Head of Sales (pipeline) and Finance (billing); leave, HR requests, joiners and people on notice only to HR; candidates only to Talent. (c) What waits for my decision is everything the database lets the person decide now, for themself or for someone they cover for (F17), by the function or policy that decides each kind, never by a rule of the home (`private.home_waiting`; `06_home` tries every decision as every role). A leave request is therefore on the home of everyone above the person who may decide it, and a draft budget plan on both who may approve it. Two things are told apart: a decision asked of the other of Founder and Business Head is a line of its own, and a task that names another reviewer waits for that reviewer and is counted under Reviews waiting. (d) Pipeline by unit follows the services a deal asks for, and a deal for two units is in both with its whole expected value. Monthly fees booked are those of running client contracts, each the higher of its own fee and its running lines (docs/02 F4): a line's fee is with its unit; what the contract costs above its lines is with the unit when all its lines are of that unit, else outside the units as "not split by service", so no rupee is lost or counted twice. One-time fees are not added. (e) "The last 7 days" is today and the 6 days before it, for the Founder and the Business Head.
²¹ P5, 2026-12-27. `contracts.csv` and `contract_services.csv` load the contracts of clients from before the panel (docs/02 F25), for those who write contracts in the panel: the Head of Sales, the Business Head and the Founder. No right is widened: every row is written as the uploader. Two things differ while the file is loaded: such a contract comes in with the status it has now, because it has no deal to become active through, and with the GST rate and payment terms it has, which in the panel Finance sets, or one of the two of note 15. Outside an import a new contract still starts as a draft with 18 percent and 7 days. A contract without a deal is corrected on the brand's Billing tab by the same people who write contracts: the Head of Sales, Finance for its number, GST rate and payment terms, and the Business Head and the Founder for all of it. Any contract is ended, paused, resumed or reopened there by the Head of Sales, the Business Head and the Founder; whoever reads the contract reads when, why and by whom (`contract_history`). What those clients have signed (`sows.csv`, `sow_items.csv`; docs/02 F6) counts without another approval, so only who approves a SOW (note ⁷) loads it, adds lines, ends it or takes it back: the Business Head and the Founder (`private.loads_sows`; the coordinator's decision, TODO(user question, 2026-12-27)). The Head of Sales reads it. Only a scope signed by the day its contract was loaded is taken, none while a deal of the client is between SOW and active or has a SOW in force, and nobody changes a signed one by hand.

²² P5, 2026-12-27. Everyone but the Portal Admin may write their own daily update, the Founder, the Business Head and the heads included; the Founder and the Business Head need not (Q-12). The Portal Admin writes none, so none is asked: `people.daily_update_required` is never true for that role, whoever ticks it, and the policies refuse one by a direct call (`private.writes_daily_updates`). What somebody wrote before they got the role stays readable. The board, the reminder, the alert and KPI TL-04 read the same column.

²³ User decision, 27 Dec 2026 (Q-35): the Operations Head oversees all four units, and nobody adds a grant for it. The role gives, for every unit in use but Management and Shared functions, exactly what a row in `access_grants` for that unit gives an Operations Head, reading and writing: `private.operations_unit_ids()` is asked by `private.unit_ids()` (what I reach), `private.unit_holders()` (who reaches a record) and `kpi.overseers()` (the role's own KPIs). So the ad spend and ad budgets of the Agency, creators' fees and client calls come with the work; contracts and fees, bills, deals, hiring, private data, HR requests, reviews and other people's daily updates do not. Since 28 Dec 2026 the role also assigns people to brands in these units, which a grant never gives (note ⁴). A unit added later is overseen from its first day, one no longer in use is not. Old grants go on working. Whoever covers for an Operations Head gets the units that person heads, as before, not these.

²⁴ P5 A1, 28 Dec 2026, default until the user answers: a pitch (docs/02 F3) is logged by the Founder, the Business Head, the Head of Sales and the brand's own Account Manager, in their own name. It is part of the commercial side of a brand, so it is read by who reads the brand's fees (row Contracts and fees; the rule of `can_see_brand_fees`): these four and Finance. Sales Operations read no fees and no pitches. On **Brands**: the Founder, the Business Head, the Head of Sales and Finance see the cross-sell matrix, the pitch log and the billing rules for every client brand, an Account Manager for the brands they manage; Finance logs nothing. Sales Operations see in the matrix which of the four branches work for a brand, which stands on its card too, and the billing rules, no fee, no service and no pitch. Nobody else has these blocks. It is changed by who logged it, as long as they may still log one on that brand, and by the Founder and the Business Head. What was offered, to whom and by whom never changes, and nobody deletes one.

²⁵ User decisions, 28 Dec 2026 (Q-47, Q-48).
- **An employee** reads the KPIs of their own work and none of the department. The Portal Admin reads their own five, counts only: no client record opens behind them.
- **The score of a person** is seen by three roles only. The Founder: everybody's (the Founder has none). The Business Head: the same without a Business Head's. HR: the same without a Business Head's and an HR person's, so not a colleague's either. **The person does not see their own**, and no Team Lead, head of a department, manager, Portal Admin or stand-in sees one: the rule reads `people.role`, so a cover, a grant or being the manager gives nothing.
- **It is in no table**, so nothing else can show it: no export, alert, digest, notification, audit entry, KPI value, target or remark. `performance_scores()` answers null to everybody else, and `performance_people()` has no column, order or count that hints at it.
- **The sums it is made of** (closure, on time, updates, quality of the last 30 finished days) are as closed as the score, because the formula is known: `performance_people()` gives them only where `private.reads_score_of()` is true, else null. A Team Lead, a head or the Head of Sales sees of their people the open and overdue tasks, today's update and the review; the Business Head and HR see no more of each other. An employee's own KPIs EMP-01 to EMP-04, by month or quarter, stay on their scorecard, for whoever may open that.
- **Open and overdue tasks** there are null, shown as "not visible to you", unless I read that person's work (`can_see_person_work`): HR has no row Tasks.

²⁶ User decision, 28 Dec 2026 (Q-48): everybody gets their regular work as tasks (docs/02 F8), also the roles with "—" or "O" here. They open and hand in the tasks given to them, and file none. A Team Lead sets up recurring work for the people of the departments they lead; only the Business Head and the Founder for the whole company or for every Account Manager (`guard_task_templates`, asked again every night). A list for the whole company is read by who gets it, by who reads the tasks of one of them, and by the Business Head and the Founder; one of a department by the department. **Who checks** (user decision, 28 Dec 2026): the nearest Team Lead or unit head, else the Team Lead of the department; the Head of Sales the people of the departments Sales and Sales Operations; HR those of Talent; the Business Head the rest, and the Founder the Business Head. The rule is one list, role and department code (`private.task_check_rule`). By it the Head of Sales and HR read the tasks of exactly these people and decide on them once they are handed in: start the review, approve, ask for changes, close what is approved. They change nothing else on them, never check their own (these go to the Business Head) nor those of somebody with the same role, and HR reads no other tasks but, as before, those given to them and of whoever reports to them. Whoever covers their approvals (F17) does the same, but for the tasks of the person who is away, and writes no notes on them either. When people move or leave, open tasks get the checker who is right then (`private.renew_checkers`). HR may move people, so also into Talent; the audit log has it and the person is told.

   **The Head of Sales gives tasks** (user decision, 31 Dec 2026, Q-50; `20261231010000_06_sales_head_tasks`). "They change nothing else" above holds for HR and for every cover; the Head of Sales has this besides:
   - **Giving:** to anybody who works here, the same people as the Business Head, with a client or a project they can see, also from an alert, a remark, a decision or a live sheet that acts for them. The task stands in the department of whoever gets it (`private.task_fits`), because its lead reads and changes that list; for somebody without a department in one of their branch. A due time that is over already is refused.
   - **What they gave, to whomever:** the words, the client, the project, the reviewer, the due time, the priority, the effort, who does it, and cancelling with a reason. In another team the steps, the evidence and the decision are not theirs. The blockers of such a task they change and resolve, also in another team: whoever gave the work helps it on.
   - **What somebody else gave to the people of Sales and Sales Operations** (the Business Head, recurring work): as a Team Lead in their department, while the task stands in one of the two; it is not moved out of them. A task of these people in another department: the check only.
   - **Work that was handed in once** (`private.was_handed_in`): its person and its due time stay for good, in every team, because they count in that person's score. The history of the task decides, not its status: it holds after it was sent back, approved, closed, or cancelled and opened again. The Business Head and the Founder may still change them.
   - **To another person:** when the Head of Sales, the Business Head or the Founder gives a task that stands in the department of its person to somebody else, department and branch follow the new person, on the page, in a sheet and by a direct call. A department chosen in the same change stays. A reviewer who may not check the new person is replaced by the one who should (`private.checker_after_move`). A Team Lead moves no task out of their department.
   - **Closing** a task of a sales person that was never handed in: they may, as a Team Lead in their department.
   - **Not more:** projects are read, not written, as before; reading is unchanged (`tasks_select`), so a task they gave opens neither another task of that person, nor a department, a client or a project, for either of the two. They approve only the people they check, never their own. The lists of recurring work and the CSV file of tasks are as before. Whoever covers for them gives and changes nothing.
   - **Their score:** these tasks count for the person who gets them like every other (user decision, 31 Dec 2026).
   - **Handoffs to Sales and Sales Operations** (user decision, 31 Dec 2026; `20261231011000_08_sales_head_handoffs`): the Head of Sales reads and answers them as a Team Lead those to a department they lead (docs/02 F9), for people of these two departments. The two departments come from `private.task_check_rule`. They do not ask for handoffs, and answer none they asked for. **A stand-in** has what the stand-in of a Team Lead has: whoever covers the approvals reads them; a Team Lead or a unit head among them also answers.

²⁷ User decision, 31 Dec 2026 (Q-51): only the people in a chat read it, **not even the Founder**; note 15 gives nothing here. Every policy of `chats`, `chat_members` and `chat_messages` asks `private.my_chat_ids()`, which knows no role. Chats and members are written only by functions (`start_direct_chat`, `start_group_chat`, `rename_chat`, `add_to_chat`, `remove_from_chat`, `leave_chat`, `hand_over_chat`), messages by their author. The three tables are in `audit.excluded_tables()`; the service role has no right on them; the entry of a chat's file in the audit log is shown to nobody. Who has read or muted a chat, and what a removed message said, is read by nobody who is signed in. Whoever runs the database itself can read it, as every table: that is access to the server, not to the panel.

## 4. How RLS is written

### Helper functions

All are `security definer` with `search_path = public` and `stable`. They live in `supabase/migrations/*_rls_helpers.sql`.

| Function | Returns |
|---|---|
| `current_person_id()` | The signed-in person's id, or null when exited |
| `my_role()` | Their `app_role` |
| `is_top()` | Founder or Business Head |
| `private.holds(roles)` | One of these roles, or Founder or Business Head, who hold every right (§3 note 15) |
| `can_decide_access_request(person_id)`, `private.decides_leave_of(person_id)` | Who decides a person's access requests and leave (§7) |
| `private.approves_own(person_id)` | True for the Founder and the Business Head: they approve work of their own |
| `in_line_of(person_id)` | True if I am that person or above them in the `manager_id` chain (recursive, depth 6) |
| `my_unit_ids()`, `my_department_ids()` | Home plus granted, plus led (`departments.lead_person_id`), plus delegated; for the Operations Head also every unit that works for clients (`private.operations_unit_ids()`, note ²³) |
| `can_see_brand(brand_id)` | top, or sales_head, or AM of the brand, or member, or the brand has a contract service whose department is mine, or DMH and the brand has an Agency service, or granted |
| `can_see_project(project_id)`, `can_see_task(task_id)`, `can_see_opportunity(id)` | Same pattern |
| `can_see_record(record_type, record_id)` | Dispatcher used by threads, alerts, notifications, attachments |
| `can_see_kpi_scope(scope_type, scope_id)`, `can_see_kpi(code, scope_type, scope_id)` | True if I may see that scorecard; and this KPI on it (HR: none made of money, §3 note 9) |
| `kpi_scorecards()`, `kpi_scorecard(scope_type, scope_id, finished, code)` | What `/kpis` reads: the scorecards I may open and whether I set targets for them; one of them, where a KPI not shown to me comes without any figure |
| `performance_people()` | The Performance page: everybody whose scorecard I may open, but me, the Founder and the Portal Admin: today's update and the review; open and overdue tasks where I read their work; the sums of their rates only where I may read their score |
| `performance_scores()`, `private.reads_score_of(id, role)` | The one score per person, for the Founder, the Business Head and HR; null for everybody else (§3 note 25) |
| `private.runs_reviews()`, `performance_review_facts(ids)` | Who starts and cancels performance reviews; and what I may do with each one I read (§3 note 20) |
| `delegated_to_me(person_id, what)` | Active delegation from that person to me covering `what` |

### Policy pattern

Each table gets `select`, `insert`, `update` policies. There is **no `delete` policy anywhere**: cancelling is an update, and only `service_role` (migrations, jobs) can delete.

```sql
-- example: tasks (shortened)
create policy tasks_select on public.tasks for select to authenticated
  using ( (select public.my_role()) in ('founder', 'business_head')
          or assignee_id in (select private.reach_line_people())
          or brand_id in (select private.reach_delivery_brands()) );
create policy tasks_insert on public.tasks for insert to authenticated
  with check ( public.can_assign_in(department_id, brand_id) or assignee_id = public.current_person_id() );
create policy tasks_update on public.tasks for update to authenticated
  using ( public.can_see_task(id) )
  with check ( public.task_update_allowed(id) );  -- assignee: status/progress fields only; TL/AM: all
```

**A read policy never starts with a function of the row.** Postgres asks the policy before most filters, so `can_see_x(row)` runs for every row of the table: at 14,000 daily updates or 7,000 remarks a page passes the 8 seconds of the hosted database. In this order:

1. What the caller reaches, worked out once per statement: `(select public.my_role()) in (..)`, `x_id in (select private.reach_..())`.
2. A record that hangs on another asks the parent under the parent's own policy: `x_id in (select private.visible_..())` for parents of a few hundred rows, `exists (select 1 from public.parent p where p.id = child.x_id)` for parents that grow. The child can then not say something else than the parent. Two policies cannot ask each other: one side needs a definer set (`private.reach_line_meetings()`, `private.reach_alerts_for_remarks()`).
3. A function of the row last, for the rows no set can say.

The functions per row stay: write rules and `can_see_record` use them. `rls/90_perf` refuses a policy that starts with one, unless the table is named there with the reason. `rls/91_read_speed` holds each policy to its function, for every role and the odd cases: change both together. Measure with `supabase/perf/93_volume.sql` and `94_page_statements.sql` (goal 300 ms a statement).

Column-level limits (for example an assignee may change `status` and `deliverable_url` but not `due_at`) are enforced in a `before update` trigger that compares OLD and NEW against the caller's role. The trigger raises `insufficient_privilege` with a readable message that the UI shows. One exception: the Team Lead or head who got a recurring task as the lead of its department gives it to somebody else, and names the reviewer, until the work starts (`can_hand_on_task`).

### Realtime

- **Postgres Changes** respect RLS for `authenticated` subscribers, so a person only receives rows they can select.
- The UI subscribes to:
  - `notifications` filtered by `recipient_id`;
  - `thread_messages` and `message_reactions` filtered by `thread_id` for open remark windows and docked mini windows;
  - `alerts` changes for badges.
- **Typing indicators and presence** use **private Broadcast channels**, authorised by RLS policies on `realtime.messages`:

```sql
create policy thread_channel_read on realtime.messages for select to authenticated
  using ( realtime.topic() like 'thread:%'
          and public.can_read_thread( (split_part(realtime.topic(), ':', 2))::uuid ) );
```

- **Live pages (Q-49)** use `live:<page>`, to receive only (`live_topic_select`, `can_join_live_topic`). A role may listen to the pages of its menu (`private.live_pages`; `web/src/components/live/pages.test.ts` compares the two). The message is empty: it says that something on pages of that kind changed, not what, who, or whether the listener may read it; the page then reads again under RLS. Tables where the time of a change alone would say something are left out: requests to HR, performance reviews, total scores, private details and costs of people, remarks.
- **Latest changes** (`public.latest_changes`) answers the Founder and the Business Head only. It leaves the same tables out, and gives no value of a record but its new status.

Channels are created with `config: { private: true }`. Public channels are not used anywhere.

### The day of access and the audit log (P5-T01)

- **The day that access is counted in is India's**, from the clock alone (`private.today()`): a last working day, a cover, a place in a brand's team. `settings.timezone` moves due times, reports and what is shown, never access, because whoever may change it could bring back yesterday. It is the only setting that a border of access hung on. A grant ends at a point in time.
- **What an audit entry held** (`before`, `after`) is read through functions that ask `can_read_audit_content` and hide what is hidden today: `audit_images`, `config_changes` (settings and alert rules), and `audit_config_entries` for the entries of one key. Signed-in people read only the other columns of `audit_log`. `person_changes`, `brand_changes`, `contract_history` and `kpi_changes` give single named values to whoever may open the person, brand, contract or KPI.
- **`people_private` is masked in the log as a whole**, `documents_complete` too: the Founder reads that mark on the record, the Business Head not at all.
- **Known and accepted:** PostgREST answers `count=planned` with the planner's estimate, for every table. For requests to HR it knows how many rows there are, not how many are the Founder's alone (no statistics are kept of `founder_only`).

## 5. Things that are never allowed

- A "switch user" or impersonation control in production. "View as" is not built either, on staging or anywhere else: to see what a role sees, give a test account that role on staging.
- Reading `people_private` from any role but HR (Founder sees `documents_complete` through a view).
- Exposing the `service_role` key to the browser, or using it in Next.js server code that acts on a user's behalf. Server code uses the user's session.
- Storing passwords, OTPs, card, bank, PAN or Aadhaar numbers anywhere.
- An RLS policy using `user_metadata` from the JWT. Users can edit it. Role comes from `people.role`.

## 6. Column visibility

| Data | Visible to |
|---|---|
| Contract and proposal fees (`monthly_fee`, `value`), and whether they are below the billing minimum | Founder, BH, Head of Sales, Finance, the brand's AM. Delivery teams see service names only (view `contract_services_public`) |
| Client contact email and phone | Brand members except `observer` role, AM, Head of Sales |
| Lead contact email and phone, and what the prospect wrote in a form | Founder, BH, Head of Sales, Sales Ops, the lead's owner, the deal's AM. A lead's owner and AM are also told that a deal they may not see has the same email, phone or company, and nothing more about it; whoever tries out many numbers that way learns only that a match exists, and the changes are in the audit log (accepted, 2026-12-26) |
| Numbers that said STOP on WhatsApp (`whatsapp_stops`) | Nobody reads the list. Whoever reads a contact sees that its number said STOP, and when, not which other brand it is on |
| Creator contact fields | Influencer department, DMH |
| `people.work_phone` | Everyone signed in (needed for WhatsApp alerts); personal phone in `people_private` |
| Daily update content | Author, line managers, Founder, BH. HR gets `submitted_at` and `is_late` only (view `daily_update_status`). The brand's AM gets only the lines logged to their brands (task, hours), never the text or the times (function `brand_work_lines`, §3 note 5) |
| Performance review | Employee after submit, reviewer, line managers, HR, Founder, BH. Its KPI numbers the same people, HR without money (§3 note 20). In the audit log its texts, score and numbers are masked for every reader |
| `people_costs` | Founder, BH, Finance, HR (user decision 2026-12-23, §3 note 1) |
| Request to HR | Who wrote it, HR, Founder, BH. One about the Business Head: who wrote it and the Founder in person only, its audit entries the Founder only (§3 note 15) |
| Candidate email | Founder, BH, HR, Talent; not the hiring Team Lead |
| Candidate name, stage and reasons, interviews and feedback | Founder, BH, HR, Talent, the department's Team Lead (§3 note 9). Cleared 12 months after closing when they were not hired (Q-30) |
| Who is away | The person's team (the same department, the others under the same manager, their direct manager, everyone below them) and HR, Founder, BH: the name and the days of approved leave, about a month back at most, never the kind or the reason (function `team_away`, P4-T06) |
| On notice, on leave (`people.employment_status`) | On the People pages: HR, Founder, BH. Everyone else sees such a person as active. This is a rule of the pages: by a direct call to the API anyone signed in can still read the status, `exit_on` and `probation_ends_on` (TODO(user question, 2026-12-27): should it be closed there too?) (coordinator's decision, 2026-12-26, P4-T06 review S-4) |
| `kpi_measurements.source_record_ids` | Nobody directly. `kpi_measurement_records(id)` gives a reader of the measurement the records they may open anyway; `kpi_measurement_record_page(id, from, limit)` also their names and how many others there are |
| The score of a person (`performance_scores()`) | Founder, Business Head, HR, each by their own role; never one's own (§3 note 25). It is in no table. `kpi.people_work`, the sums behind it: nobody directly |
| Who set a KPI's target or weight, and when | Whoever reads that KPI on that scorecard (function `kpi_changes`); the audit log itself is read by the Founder and the Business Head (and in part the Portal Admin) |
| `milestones.accepted_at`, `accepted_by` | Read like the milestone; written only by the database when the project's lead side or the brand's AM accepts it, never by whoever handed it in or has owned the project since (Business Head and Founder excepted) |

These are implemented as **views with `security_invoker = true`**, plus column grants. The base table is not selectable by roles that may only see the view.

## 7. New people and role changes

Access is never granted by hand for a role's normal reach. Adding a person with a role (F27) gives them exactly the rows that role, unit and department allow, because every policy reads `people.role`, `unit_id`, `department_id` and `manager_id` live. Changing those columns changes access at once. Only reach beyond the role (an employee added to a brand) needs `access_grants` or `brand_members`. The role profile's joiner checklist reminds the right person to add them.

**Changing people** (Admin, People and roles; P4-T09). Role, unit, department, manager and last working day:

| Who | Whom | Limits |
|---|---|---|
| Founder | everyone but themselves | none |
| Business Head | everyone below the Founder and the Business Head, but themselves | never makes a Founder or Business Head; makes HR only with the Founder's approval (§3 note 15) |
| HR | the same people as the Business Head | roles only between employee, sales executive and talent; the manager only of those three, chosen from the managing posts and never themselves or someone below them; never moves a Team Lead to another department or a unit head to another unit; after an exit brings back only those three roles |
| Portal Admin | reads the page | changes nobody (§1) |

**Who decides leave and access requests** (Q-19, user decision, 2026-12-27; docs/02 F17 and F21):

| | Access request | Leave |
|---|---|---|
| As a rule | the Team Lead of the department, or who covers their approvals; everybody above the person in the line; the Business Head and the Founder | everybody above the person in the line; HR, the Business Head and the Founder |
| The Team Lead is away and nobody stands in | the Business Head or HR (and the Founder); a direct manager. Nobody else above the Team Lead | the same, also when somebody stands in: a cover never opens leave |
| Somebody in HR asks | their line, never another HR person | the same |

- Nobody decides their own, nor that of a person they were chosen to cover for (the Founder and the Business Head excepted).
- HR reads an access request only while it waits in that time, and afterwards those HR decided themself: who asks, the name of the client or project, why, and until when. No client or project opens to HR by it, and an HR person ends only access they gave themself.
- **Not by one's own act.** An HR person whose own change took away what made somebody led does not decide that person's access requests on the days it is missing: the Team Lead set on leave or their access ended, leave of the Team Lead that HR filed or moved, the person's department, manager or role changed so that nobody leads them, a stand-in's cover ended. It is judged when the change is made, for that day and the later days it reaches; a change that only moves somebody from one Team Lead who is here to another counts for nothing. Leave the Team Lead asked for, or that the Business Head or the Founder approved, is not such an act. It ends when the place is filled again, whoever fills it. An act that changed nothing on its own day counts as soon as it is all that keeps the Team Lead away: HR sets a Team Lead on leave who is on leave of their own, and that leave is cancelled; or somebody new comes to the team of a Team Lead whom HR set on leave. With any other reason beside it, nobody in HR is held back for that. A Team Lead who has left is no such act towards people who come later: their department has no Team Lead, and HR decides. Another HR person or the Business Head decides meanwhile, and the page says why the button is missing. Kept in `private.place_emptied`.
- **When HR decided in a Team Lead's place**, the Team Lead and every Business Head are told who decided what, and what the Team Lead was asked stays open. A Team Lead who can no longer open the request reads only that HR decided one they were asked about, without the person or the client, and what they were asked is closed.
- Whoever covers for somebody in HR decides no access request.
- Whoever is above the Team Lead goes on reading these requests, and may end access that was given, as before.

**Who leads a department and who heads a unit** (Admin, People and roles, **Who leads what**; P5). The Founder and the Business Head set it, HR and the Portal Admin read it. No right is new: the tables let only those two write `lead_person_id` and `head_person_id`.

- A lead works here, in that department, and is no employee, sales executive or Portal Admin. A unit is headed by the Business Head, an Operations Head, or the Digital Marketing Head of that unit. The New joiner panel is stricter: a Team Lead for their own department, a Digital Marketing Head for a unit. Handover asks the same question (`private.lead_misfit`).
- The new lead gets the department's handoffs, approvals, alerts, recurring work and KPIs at once. Open work, the people who report to them and the role stay with the former one, and Handover moves them. Both are told.
- A department without a lead, or with one who left or no longer fits, is shown as a problem in words. A unit has a head "where one exists": without one its alerts go on to the Business Head.

For everyone: a department belongs to its unit, a manager works here and does not report to the person, however many levels below, and the last Founder and the last Portal Admin who can sign in keep their role and access. An Operations Head oversees the four units by role (§3 note 23); Management, Shared functions or one of their departments can be opened to them by the Business Head or the Founder, and that ends with the role. Each change shows who made it and when; who is on notice is hidden from the Portal Admin (§6), and access from HR.

**Handing over work** (F24, `/handover`) gives nobody a right: every record moves as a single change by the same person would. HR therefore moves people, joiner items, candidates, performance reviews and covers, and sees only the number of tasks, brands and deals.

HR, the Business Head and the Founder create people and joiner sheets; what the last two create needs no further approval, except that the Founder approves whoever becomes HR (§3 note 15). HR cannot by itself grant reach that belongs to others. In the New joiner panel such reach becomes `setup_requests`, approved by: the Business Head (department lead), the Founder (unit head), the Head of Sales (brands to a new Account Manager), the brand's Account Manager or the department's Team Lead (brands and projects to join), and Sales Operations (lead routing). Approval runs a `security definer` function that applies exactly that one change and audits it.

**Google Sheets (F28, Q-49).** `sheet_files`, `sheet_tabs` and `sheet_rows` are read by the Founder, the Business Head, the Portal Admin and the person a tab acts for (their own tabs only; the rows only while they have the role with which they took the tab over). A question about a row shows only records that whoever asks may see in the panel at that moment. A client, or whatever else a record points to, that the person of the tab may not open is not named in their sheet. Nobody signed in reads the cells, the row ids or who a file is shared with. Nobody writes the tables by hand: the Founder, the Business Head and the Portal Admin connect, choose and take off through functions; only the person a tab acts for starts it; both can stop it. Every row is written as that person, so a sheet can do no more than they can. Google knows no rows and no columns: whoever can open a file reads all of it. So the workbooks are split by the roles of §3 and §6 (`SHEET_BOOKS` and `SHEET_READERS` in `spec/spec.py`, held against the row and column rules by `schema/03_sheet_examples`), the file of the team has no fees, prices, contacts or private data, and the page warns when a file is shared more widely than the panel would show it. What a project is worth stops a tab where others could read it, and the list of clients in a file of the team names only those of the Team Lead, Account Manager, sales executive or employee for whom it acts. A sheet never changes a role, a sign-in address, a manager or the lead of a team or branch (an empty one is filled by the first take-over of the Founder or the Business Head, listed and confirmed), makes no delegation and adds no sign-in domain; new people with a leading role, HR, Finance or Portal Admin come in only when the page named them and the person of the tab confirmed exactly these. Daily updates never come from a sheet: only the author hands one in, in the panel (user decision, 28 December 2026). The tables `work_sheets`, `work_sheet_columns` and `work_sheet_rows` of the older design are not used.

## 8. RLS test matrix (minimum)

For each of the 14 roles, seed one person and assert that the role:

1. sees exactly the brands, tasks and opportunities expected from the seed (counts);
2. cannot select `people_private` (except HR);
3. cannot update a task outside its scope;
4. cannot delete from any table;
5. receives Realtime rows only for records it can see;
6. cannot mention a person on a thread that person cannot see;
7. as an exited person, sees nothing.

The seed is `supabase/seed.sql` (fictional people and brands only).
