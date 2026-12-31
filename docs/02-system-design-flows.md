# System design: flows (v2)

This replaces v1 ([Claude Doc, rev 17](https://claude.ai/artifact/S5GdACjnUKQfDkR4pfQTBS)). It keeps every v1 flow and the SOW stage, and applies the corrections in [`01-review-and-benchmark.md`](01-review-and-benchmark.md). Table and column names are the ones in [`05-data-model.generated.md`](05-data-model.generated.md). Alert codes are in [`03a-alert-rules.generated.md`](03a-alert-rules.generated.md).

## Three rules (unchanged from v1)

1. **One source of truth.** Work, clients, deals and KPIs live in one database. Nobody keeps a private spreadsheet that a KPI depends on.
2. **Missing is shown as missing.** "Update not submitted" and "data incomplete" are never shown as zero or "no work".
3. **Every number can be traced.** Each KPI value stores the ids of the records it counted.

## Flow index

| # | Flow | Main roles | Phase |
|---|---|---|---|
| F1 | Sign-in, access and home page | everyone | 1 |
| F2 | Lead intake and routing | Sales Ops, Sales | 2 |
| F3 | Sales pipeline: 14 stages, lead to active | Sales, Account Manager, Head of Sales | 2 |
| F4 | Deal amounts and billing minimums | Head of Sales, Business Head | 2 |
| F5 | Client onboarding | Account Manager, Team Leads | 2 |
| F6 | SOW and monthly deliverables | Account Manager, Team Leads | 2 |
| F7 | Brand page and account management | Account Manager | 2 |
| F8 | Tasks, reviews and recurring work | everyone | 1 |
| F9 | Cross-department handoffs | Team Leads | 1 |
| F10 | Daily updates and weekly summaries | everyone, Team Leads | 1 |
| F11 | Content calendar and QC | Social, Studio | 3 |
| F12 | Performance ads | Ads team, Digital Marketing Head | 3 |
| F13 | SEO, influencer and Studio production | those departments | 3 |
| F14 | Client issues | Account Manager, Team Leads | 2 |
| F15 | Client reporting | Account Manager, system | 3 |
| F16 | Meetings and calendar | everyone | 2 |
| F17 | Access requests and delegation | employees, Team Leads | 1 |
| F18 | Remarks, alerts and notifications | everyone | 1 |
| F19 | KPIs, targets and performance reviews | Founder, Business Head, HR, Team Leads | 4 |
| F20 | Billing: invoices, payments, renewals | Account Manager, Finance | 2 |
| F21 | People: joiners, leave, HR requests, hiring | HR, Talent, Team Leads | 4 |
| F22 | Decisions register | Founder, Business Head | 1 |
| F23 | Competitors and budget planning | Account Manager, Ads | 3 |
| F24 | Handover when someone leaves or a brand changes hands | Team Leads, HR | 4 |
| F25 | Bringing existing sheets in (imports) | Portal Admin, HR, Account Managers | 1 |
| F26 | AI and Tech delivery | AI and Tech teams | 4 |
| F27 | Adding a person: everything set up from email and role | HR, system | 1 |
| F28 | Google Sheets, read live | Founder, Business Head, Portal Admin, the teams, system | 5 |

Each flow below lists: the trigger, the steps, the records written, the alerts, and the KPIs it feeds.

---

### F1. Sign-in, access and home page

- **Trigger:** a person opens the panel.
- **Steps:**
  1. "Sign in with Google". Only domains in `allowed_email_domains` are accepted, enforced by the Supabase **Before User Created** auth hook, which rejects other domains before an account is made.
  2. The hook also rejects anyone not in `people` with `employment_status` other than `exited`. HR adds the person first.
  3. On first sign-in `people.auth_user_id` is linked.
  4. The home page depends on `people.role` (see 04 §2).
  5. When HR sets someone to `exited`, `current_person_id()` returns null at once, so every RLS policy denies them. Their sessions are revoked by an edge function.
- **Records:** `people.auth_user_id`, `audit_log (sign_in)`.
- **Alerts:** none.
- **Correction vs v1:** removed "switch user". "View as" for the Portal Admin is not built; to see what a role sees, give a test account that role on staging.

### F2. Lead intake and routing

- **Trigger:** a new lead from the website form, a Meta lead form, Kiganto CRM, an import, or by hand.
- **Steps:**
  1. Create `opportunities` (stage `lead`). Duplicates are detected by email, phone and company name, and Sales Ops marks `duplicate_of`. Nothing is merged or dropped by itself. Someone who may not see the other deal learns only that there is one. A marked duplicate leaves the open deals and stays under All.
  2. Sales Ops assigns `owner_id` within 2 working hours (`owner_assigned_at`).
  3. The owner records first contact (`first_contacted_at`) within 4 working hours. Both times count from the lead's arrival (KPIs SOP-01, SAL-02) and are settings.
  4. Qualify, or mark disqualified with a reason: the deal is then lost with that reason. Opened again, it is to be qualified anew.
- **Who:** the queue on `/sales` is for Sales Ops, the Head of Sales, the Business Head and the Founder. A lead is given to a Sales executive or the Head of Sales.
- **Alerts:** `deal_stuck`.
- **KPIs:** SOP-01, SOP-02, SOP-03, SAL-01, SAL-02.
- **Integration:** if Kiganto CRM stays the lead system (Q-07), `crm_lead_id` links the two and the panel reads stage changes from it.

### F3. Sales pipeline (14 stages)

`lead → contacted → c1 → c2 → growth_plan → proposal → negotiation (optional) → pro_forma → payment → sow → onboarding → active`, with `lost` and `nurture` as exits and `review` for account reviews.

| Stage | Exit criteria recorded | Who | Gate |
|---|---|---|---|
| contacted | First contact logged | Sales | — |
| c1 | C1 call held, discovery form complete (`calls.notes_complete`) | Sales or AM | Call must have an owner (`call_unclaimed`) |
| c2 | C2 call held, form complete | AM | — |
| growth_plan | `growth_plans` row presented | AM, with Team Leads | `growth_plan_missing` after 3 days |
| proposal | Latest `proposals` version sent to the client | AM, Head of Sales | No approval; the Business Head and Founder are told the amount (F4) |
| negotiation | Changes logged as a new proposal version | AM | Optional |
| pro_forma | Pro forma invoice issued (`invoices.kind = pro_forma`) | AM, Finance | — |
| payment | Final invoice paid, sales deed signed (`contracts.signed_on`) | Finance, Head of Sales | `won_at` set |
| sow | SOW written with Team Leads, approved by the Business Head or Founder, then signed by the client (F5) | AM | **Cannot move to onboarding until the latest SOW version is approved and signed, and the fee, the pricing and the term of the deal's contract are the approved ones**, also when the deal comes back from nurture or lost. `sow_approval_waiting` and `sow_not_signed` after 3 days |
| onboarding | Checklist done (F5) | AM | **Cannot move to active until every checklist item is done or not applicable.** The SOW and the contract's fee, pricing and term are checked again |
| active | Brand live, SOW lines become monthly deliverables (F6) | system | — |

- A move goes from the stage the person saw: if someone else moved the deal meanwhile, nothing moves (`stage_changed`).
- Every stage change writes `opportunity_stage_history`, which drives conversion KPIs and days-in-stage.
- **Lost** needs `lost_reason`, and the stage it was lost at is kept.
- **How far the deals came** (`public.sales_funnel`): for each of the 12 steps from lead to active, how many deals reached it, how many are still there, parked or lost there, and the share lost of those decided. A deal counts up to the furthest step it ever reached. A deal whose history does not start at lead (loaded at a later step) is left out, and the answer says how many. Only the deals the reader may open.
- **Pitches** (`service_pitches`): when a service is offered to a brand, whoever offered it logs it: team, one service of that team or its work in general, day, note. It waits until it is accepted or declined; the database writes who said so and when. One waits at a time per brand and team, and per brand and service. The brand is a client, not one of our own; the day is not after today and not before the brand came to us (its first contract, or the day it was added when that is earlier). Logged by mistake: cancelled, never deleted. On **Brands**, a press on **Pitch** in the matrix logs it for today and the team's work in general; **Log a pitch with a note** below the log takes one service, another day and a note. A pitch makes no deal and no contract by itself. Who reads and writes: 04 §3, note 24.
- **Alerts:** `call_unclaimed`, `call_notes_missing`, `deal_stuck`, `growth_plan_missing`, `proposal_followup_due`, `sow_approval_waiting`, `sow_not_signed`.
- **KPIs:** SAL-03 to SAL-08, AM-01 to AM-05, AM-10.

### F4. Deal amounts and billing minimums

User decision, 2026-12-25 (Q-15): **the amount of a deal is never approved in the panel.**

- The Business Head and the Founder get a notification (`deal_amount`) when a deal first has an amount and each time the amount changes: once per real change, none for saving the same amount again. The deal's amount is the price of its latest proposal version. The link opens the deal with its remarks, where they can write one. Only those two are told, because others who see the deal may not see its price ([04 §6](04-roles-permissions.md)).
- They are also told when a price is taken out, and when a change of services alone puts the price below the minimum.
- **Contract:** a fee on the deal's contract that is not the approved price is told in the same way, and so is each later change of it. Monthly and one-time fees are compared separately, and an empty one counts as zero. Without a fee on the contract, its service lines count; they also count when they add up to more than the fee. Several contracts of a deal add up. Saving a contract is never blocked because of its amount. What happens to the SOW is in F5.
- **Contract pricing:** the pricing model and the performance terms count like the fee. A proposal states a fixed price, so a contract that earns on performance is told, and so is each later change of it. If the approver saw a contract, its pricing stays as they saw it.
- **Contract term:** until the deal is active, a start, end or number of months on the contract that is not the SOW's dates and the proposal's months is told in the same way, and so is each later change of it. An end and a number of months that mean the same are the same. A contract without an end or months has no length yet, so there is nothing to compare. Renewals after the deal is active are not told.
- **Minimums:** ₹35,000 a month per service category and ₹1,00,000 per deed (`settings.billing_rules`). A proposal or contract below either is flagged (`below_billing_rule`), never blocked. The flag is as hidden as the price.
- What is approved is the SOW (F5).
- Sales Ops adds proposal versions, never a price: the database refuses it.
- **Pricing models:**
  - retainer (`monthly_fee`);
  - project (`one_time_fee`, with milestones);
  - performance (`performance_terms`, e.g. a percentage of ad spend with a cap);
  - hybrid.
- **Performance terms** are entered on the contract form of a deal, and on the brand's Billing tab for a contract without a deal, once the model is performance or hybrid: the percentage (above 0, up to 100, two decimals), what it is a percentage of (ad spend or revenue) and the cap in rupees, stored in whole paise. They may be left empty; the contract and the SOW approval then say "not recorded yet". A retainer or a project has none. The database checks the form and the import alike (`private.performance_terms_problem`). Terms a file wrote in other words are kept and shown as they are.
- Internal brands (`kind = internal`) have no contract.

### F5. Client onboarding

- **Trigger:** the SOW is approved, then signed (user decision, 2026-12-25, Q-15).
  - The AM writes the SOW (file, start and end dates, one line per deliverable) and sends it for approval. The Business Head and the Founder are asked at once. Either of them approves it, their own included; nobody else can.
  - The approval covers the values the approver saw: the price of the latest proposal, the fee, the pricing and the term of the deal's contract, the file, the services and lines, and the dates. If any of them changes before signing, the approval is cleared and the SOW must be approved again. A contract added later at the approved price and term changes nothing.
  - After signing nothing in it changes. A change of scope or price is a new SOW version, approved and signed again; it then replaces the old one.
  - If the fee, the pricing or the term of the contract changes after signing, the SOW stays signed, but the deal does not go to onboarding, or from there to active, until they are the approved ones again or a new SOW version is approved and signed.
  - Once a contract was on the deal with that approval, taking it off, cancelling it or emptying its fee or length does not open the way: a contract at the approved fee and term is needed again, or a new SOW version. A deal that never had a contract is not held up by this.
  - Once the deal is active, its contract is renewed and re-dated as usual, and the term no longer counts.
  - Sending the same SOW for approval again asks nobody twice; after a change, or after an approval was taken back, they are asked again.
  - A new version that is not signed can be withdrawn (`superseded`). It is kept, and the signed version counts again.
  - A line added by mistake is taken off before signing (`sow_items.archived_at`). That clears the approval, and the line counts nowhere.
- **Steps:**
  1. Create `brands` (or link an existing one) and `brand_members`: the AM plus a Team Lead for each department in the SOW. The database does this when the deal moves to onboarding, once, whoever moves it.
     - A deal whose contract is on a brand uses that brand. Another existing brand is linked on the deal page before the move, by those who write both. A company with the name of an existing brand is not made a second time: the move is refused until the deal is linked. From the signed SOW on, only the Founder, the Business Head and the Head of Sales change the company name.
     - Without an Account Manager on the deal the move is refused. A department without a Team Lead shows as missing; nobody is guessed.
  2. Generate 10 `onboarding_items`: signed scope, commercials, contacts, goals, assets and access, owners assigned, timeline, reporting cadence, kickoff, final review. Each deal has its own ten. The owner is the AM and they are due in 7 days, until someone changes that; the kickoff has no day until it is planned.
     - The panel checks four from the records, and nobody ticks them: signed scope (the SOW), contacts (day to day, who approves creatives, who receives the daily report), assets and access (every platform connected or not needed, and the Drive folder), owners assigned.
     - A person ticks the others. A tick is refused while the records say otherwise: a contract at another fee or term, a kickoff still to come, a final review before the rest.
     - Not applicable needs a reason. An item opened again opens the final review too.
     - When the deal becomes active the brand does too, also a churned one, and the checklist is kept as it was. A paused brand or one in notice keeps its status.
     - A deal lost before it was ever active leaves its brand churned, unless another deal of the brand is not lost. A brand that was active keeps its status. The brand's History shows each change of status.
     - A new Account Manager on the brand takes over the open items. While the deal and the brand have different ones, the Head of Sales gets the alert.
     - A deal without a contract shows "No contract recorded" and is not stopped by it. TODO(user question, 2026-12-26): should it be?
  3. **Platform access.** Ask the client to grant **partner access** in Meta Business Manager and **manager-account access** in Google Ads (Kiganto's MCC). `ad_accounts.connection_status` goes from `request_sent` to `connected` when the sync can read the account. **Never ask for or store a client password.** Until the syncs exist, `platform_access` holds each platform's state (not requested, request sent, connected, not needed) with who and when; a person confirms the connection.
  4. Add `brand_links` (Drive folder, Ads Manager, analytics) and `brand_contacts` (who receives the daily report and who approves creatives).
  5. Kickoff meeting (F16) with a Meet link.
- **Alerts:** `onboarding_incomplete`, `ad_account_disconnected`. A Team Lead cannot open deals ([04 §3](04-roles-permissions.md)), so theirs is an alert of its own that opens the brand.
- **KPIs:** AM-06.

### F6. SOW and monthly deliverables

- A SOW has one `sow_items` line per deliverable per service, holding: quantity per month, owning department and person, timeline, exclusions, acceptance criteria, and the goal metric.
- On the 1st of each month a job creates a `monthly_deliverables` row per active SOW line, with `planned_qty` (P2-T04).
  - A line is active when its SOW version is signed and in force on a day of that month, and the brand is active, onboarding or on notice. A version is in force from the later of its start and its signing, to its end or the day before the next signed version takes over.
  - A brand on notice has months until its last day: the latest `end_on` of its running contracts (user decision, 2026-12-26). When none runs any more it is the latest end of those that ended. An open-ended running contract, or no contract with a date, means no last day: the months go on until the brand is churned. The last day also caps what is due in its month.
  - `planned_qty` is the quantity of a full month, never pro-rated. A SOW that starts, ends or is replaced during the month is only expected to deliver for the working days it ran; an old and a new version each keep their own row that month. Days on which the brand was paused are not due.
  - A SOW signed during the month, or a brand that becomes active, opens its rows at once. A version that turns out not to be in force on any day of the month, because the next one was signed for an earlier day, loses its plan for that month. The job runs every night at 00:30, so a missed night is made good; running it again changes nothing.
- `public.department_deliverables` gives the same lines and numbers for one team and month over all brands the reader may open. In a month in which a new version takes over, the old line is marked `replaced`: a sum of plans leaves it out, a sum of delivered work does not.
- `delivered_qty` is counted automatically from linked work, never typed:
  - content items published;
  - studio items delivered;
  - tasks closed with that `sow_item_id`.

  Each counts once, in the month (India time) it happened.
  - Work that is reopened, cancelled, linked to another line or moved to another brand no longer counts where it did. Finished again, it counts in the month it was finished **again**.
  - A studio item and the posts made from it on the same line count together: as many as there are published posts, and at least 1 once the item is delivered. Of the delivery date and the publishing dates the earliest ones count, each in its own month. So three posts from one item count 3; an item delivered in November with one post in December counts once, in November; with three posts in December it counts 1 in November and 2 in December.
  - Finished work without a date counts in no month; the brand page says so.
  - Work for a line that is not planned that month is shown with nothing planned.
- Work names a line of its own brand's signed SOW (`sow_item_id` on tasks, content and studio items), chosen by someone who may edit that work.
- The Team Lead of the department that delivers a line can correct the count, with a reason. The correction (`correction_qty`) is a number beside the count, shown as such, and stays when the count changes. It can be made for the running month and the one before; older months are closed. The department is the line's own, else its service's; the lead of the service's department does not correct a line another department delivers.
- A change to the scope makes a new SOW version (`superseded`), never an edit to a signed one.
- **A client from before the panel** has no deal, so what it signed is loaded from a file (`sows.csv`, then `sow_items.csv`; F25). Such a SOW is signed on the day the file says, without an approval and without a message, and `sows.imported_on` says when it was loaded.
  - Its deliverables count from the day of the load: no month before is opened, and in the month of the load only the days from then on are due. The brand page says so.
  - Two contracts of a client each have their own scope, side by side; one contract has one at a time.
  - **Who** (the coordinator's decision until the user says otherwise, TODO(user question, 2026-12-27)): only who approves a SOW loads it, adds lines, ends it or takes it back, because it counts without another approval: the Business Head and the Founder (`private.loads_sows`). The Head of Sales loads the contracts and reads the scopes.
  - It is refused while the client has a deal between SOW and active, or a deal's SOW in force. When a deal comes later, its page and the brand page say that the older scope still runs and is planned too, until it gets a last day.
  - On the brand page, under **This month**, it gets a last day, and one that is still ahead can be taken off again. For 30 days (TODO(user question, 2026-12-27)) it can be taken back as if it had never been loaded, while nothing was delivered on it (`end_loaded_sow`). A new scope is written on a deal and approved there.
  - It ends with its contract, on the last day that somebody decided, and rests while the contract is paused. SOWs of a deal do not (F20).
- **Alerts:** `deliverables_behind` (not in the month a scope was loaded from a file; from the 16th, more than 20% below the pro-rated plan: planned × working days run so far ÷ working days of the month). It goes on for a brand on notice until its last day. The Team Lead of the line's department has it; after 1 working day the Account Manager is told, after 3 the Digital Marketing Head or the Operations Head, whoever runs that department and can open the brand.
- **Brand page:** under Services and scope, "This month" shows planned against delivered for every line, the correction and what is behind, then the five months before, without prices. A brand without a signed SOW says so.

### F7. Brand page and account management

- **What the page holds:**
  - the open alerts, then the name with sector, client since, AM and health, the status and the thread badge;
  - five tabs, as in the prototype: Overview, Services and scope, Competitors and channels, Budget plan, History. Under Services and scope stand Work, Content, Ads, SEO, Influencers, Studio and Billing, under History the Reports. A part of a team the brand buys nothing from stays, apart from the others ("Not in the contract"); a part a role may not open is not shown (docs/04);
  - Overview: Quick access (the brand's links as buttons, one form for all usual platforms), health, services by unit with the monthly fee for who reads fees, the team, ads today, what was delivered this month, the last three invoices for who reads them, the open tasks; then client issues, contacts, account reviews and about the brand;
  - Services and scope: what the client bought, line by line from the signed SOW. A service of the contract without a line reads "Not recorded";
  - addresses from before still work: every `?tab=` of the old tabs, `?line=` (opens Services and scope) and `?tab=links` (opens the form of Quick access).
- **Health:**
  - the AM sets it weekly, and amber or red needs a reason;
  - `brand_health_red` alerts the Business Head and Founder;
  - a stale health call (over 8 days) shows a grey "not reviewed" tag.
- **Account reviews:**
  - one every `review_cadence_months` (default 3; 1 to 24, set under Edit the brand), held as a call with `kind = account_review`;
  - recorded on the brand's Overview by whoever may edit the brand: when it was held, the summary, the next step. It needs no deal, so it works for clients from before the panel. A time still to come is a planned review with a meeting (F16), never a held one; the database refuses that. One recorded by mistake is taken back (`cancelled`);
  - the next one is due (`brands.next_review_on`, set by the system) that many months after the last one held; before the first, after "client since";
  - `renewal_due` fires 30 days before renewal if no review was held in the last 60 days.
- **Creating and editing** (P2-T10):
  - the Founder, the Business Head and the Head of Sales add a brand and set its Account Manager, who must be an Account Manager who still works here; they and the brand's AM edit its name, notes and "client since";
  - the address (`slug`) is made from the name once and never changes, so old links still open a renamed brand;
  - contacts and links are archived, never deleted: they leave the lists, stay in History and can be brought back. The only day-to-day contact goes only with a successor, and the last contact only once that is confirmed.
- **History tab:** the monthly reports and the newest remarks beside the timeline: every remark, decision, stage change, SOW version, member change and alert on the brand, and every change of its health or Account Manager and every archived contact or link, newest first. This is the handover record the Script asked for (the 3-month history example).

### F8. Tasks, reviews and recurring work

- **Statuses** (from the blueprint): `draft → assigned → acknowledged → in_progress → (blocked) → submitted → under_review → (changes_requested → in_progress) → approved → closed`, and `cancelled`.
- **Required fields:**
  - every task needs a title, department, assignee, priority, effort and due date;
  - `blocked` needs a reason and the person who can unblock it;
  - `cancelled` needs a reason.
- **Review:** each decision writes `reviews`. Round 1 approved means first pass. `changes_requested` needs a note.
- **Who can assign:**
  - Team Leads, the AM on their brands, the Founder, Business Head and Operations Head;
  - the Head of Sales, to anybody (user decision, 31 Dec 2026, Q-50). The task stands in the department of whoever gets it, and the form chooses it with the person. Afterwards they change or cancel what they gave, and the tasks of Sales and Sales Operations; in another team the work and the decision on it are not theirs. They choose no due time that is over, and work that was handed in once keeps its person and its due time (04 §3, note 26);
  - employees can only create tasks for themselves or a handoff (F9).
- **Changing a task** ("Edit the task" on its page): title, outcome, client, project, assignee, reviewer, due time, priority and effort, for the people who may assign it, until it is approved. The history shows the old and the new assignee, reviewer, due time and priority.
  - The assignee changes none of this, unless they are the Business Head or the Founder. A reviewer from outside the department changes only the words, the due time, the priority and the effort.
  - The person is chosen from everybody one can see, by department, with a field that finds a name or a department.
  - Given to somebody of another department by the Founder, the Business Head or the Head of Sales, the task moves to the department of that person, with a checker who may check them.
  - Once the work is handed in, the person and the due time stay until the review is decided.
  - Another client takes the task off its SOW line, another project off its milestone.
  - Nobody gives a task to somebody who left. If the assignee has left or cannot open the client, the page says so to whoever can change it.
  - Two people who change different things both succeed; nobody saves over a newer value.
- **Where a task came from** is the system's, but for two things a person says when they file it: it follows from a decision that was made (F22), or it is a **process improvement** (KPI OPS-06).
- **Projects** of every department that delivers work are added and changed in the panel (`/projects`, New project).
  - **Who:** whoever may write the project (04 §3): the Founder, the Business Head, the Operations Head, the Digital Marketing Head and the Team Lead for their departments, the Account Manager for a brand of theirs. The form offers only those departments and brands (`new_project_departments`, `new_project_brands`).
  - **The five steps** (Q-33): Research, Strategy, Planning, Execution, Reporting. A new project starts with them as its first milestones, unless the tick is taken out. Under **Kiganto AI** and **Kiganto Tech** the tick is out at first: a proposal has no days yet. The names are the setting `project_steps`.
  - **Their due days:** every milestone needs one. With a start and a target end the form spreads the days evenly between them, for the person to check; without these it asks for each day.
  - The project and its steps are saved together or not at all (`create_project`).
  - **Changing it:** name, owner, dates, health, scope, members and the step on the project's page. AI and Tech projects have F26's steps and their page under `/tech`; the others go from planning to active to done, with a hold or a cancellation on the way.
  - For every project the database refuses amber or red without a reason, an end before the start, a password in the text, and an owner who does not deliver projects.
- **Milestones** of every project follow the same steps (the ones of F26): planned, in progress, handed in, then accepted or sent back. A planned one is not accepted at once. The Team Lead side or the brand's Account Manager accepts it, never whoever handed it in or has owned the project since then (the Business Head and the Founder excepted). The database writes when and by whom; the due day of an accepted milestone does not change. Until then whoever may change the project changes the name and the due day on its page; the audit log keeps the day before. For the KPIs a day that has passed still counts, so moving it makes no late milestone punctual.
- **Recurring work:** `task_templates` with an RRULE. A job at 00:15 creates the next tasks 7 days ahead, for example the monthly SEO report on the 25th or the weekly tracking check on Monday.
  - **Setting it up** (`/tasks?tab=templates`): every working day, every week on chosen days, or every month on one day or the last one. The form never shows an RRULE, and keeps one it cannot show.
  - **Who gets it** (`task_templates.gives_to`; user decision, 28 Dec 2026, Q-48: everybody gets their regular work as tasks):
    - **the lead** of the department, who does it or hands it on (below);
    - **one person**, of the department when one is named;
    - **everybody with a role**, in the department or in the whole company; each gets a task of their own;
    - **the Account Manager of each active client** (active or on notice, with a contract that is not over or paused): one task a client, with the client on it.
  - **Who sets it up:** a Team Lead for the departments they lead, so only for the people of these; the Business Head and the Founder for everybody. Only these two give work to the whole company or to every Account Manager. It is asked again every night: who left the department gets nothing more from its list.
  - **Who reads the list:** one with a department, everybody in it. One without: who gets it, who reads the tasks of somebody who gets it (their managers, the lead or head of their department, who checks them), the Business Head and the Founder (`private.reach_task_people`).
  - **Who gets none:** whoever has left, has not started, is gone by the due day, or is on approved leave on it, or has no working days. The lead gets the department's work also while away, because it is the department's. A role nobody has makes nothing, and the page says so.
  - **Who checks it** (`private.task_checker`): the nearest Team Lead or unit head above; else the Team Lead of the department, for somebody without one above; else the **Head of Sales** for the people of Sales and Sales Operations and **HR** for those of Talent, by their department; else the Business Head (user decision, 28 Dec 2026, Q-48). So the Business Head checks HR, Finance, the Account Managers, the unit heads and the Head of Sales. The Head of Sales and HR read these tasks and decide on them once they are handed in, on every task of these people and not only on recurring work; they change nothing else on them (04 §3, note 26). The Business Head is checked by the Founder; the Founder has nobody above and approves it themself. These two get none unless a list names them.
  - **The checker stays right** (`private.renew_checkers`): when somebody changes role, department or manager, or leaves, every open task they have or check whose named checker may not decide any more gets the right one in the same step (at most 200 tasks, those that wait first, so that the change of a person never takes too long), and the rest every night. The history of the task has it, and the new checker is told of what waits. A checker who still may decide stays, also one named by hand. Meanwhile, and while a checker covers for the person who has the task, it stands on the list of whoever else may decide.
  - **Checked in time:** closed in time means approved before the due time (EMP-01, a part of the score). In the list of others' tasks, each one that waits for its check says until when it counts, or that it is too late.
  - **Somebody a list names leaves:** Handover lists the recurring work that names them (F24). If nobody changed it, whoever may (the Team Lead of the department, else the Business Head or the Founder who wrote it) is told once, on the first night it makes nothing for them.
  - **Nothing twice:** one task for each day, place in the list and person or client. When the Account Manager of a client changes, the tasks made already stay with the former one.
  - **The starter list** (`templates/starter/task_templates.csv`, with the source of every line in its README): the regular work of every role. The Business Head or the Founder downloads it on the page, changes it and loads it under Imports. Nothing loads it by itself.
  - **Days off:** a daily task is made only on the working days of whoever gets it. A weekly or monthly one is always made, and is due on the next working day. A month without the day (31) is left out.
  - **What every task gets** (all optional): the client, the instructions (the task's description) and a due time in India. Without a time a task is due at the end of the working day. The time must be within the office hours when it is saved; if these change later, a time outside them moves to their start or end.
  - **First day:** no task is made for a day before it. Days that are over are never made up for, so a first day in the past changes nothing.
  - **The client:** whoever saves it names a client they may file tasks for and who has not left (`guard_task_templates`). Every night `private.recurring_client` asks again, now for whoever gets the tasks: the work goes on when its writer leaves. One client goes with the lead or one person, not with a role.
  - **When the client cannot be used** (left, paused, no contract any more, or the lead or the person does not have this client), and for days after the client's known last day, no task is made. The page says why. The lead gets one notification per stop, and so does the Business Head or the Founder if they wrote it. A client who goes on and stops again is a new stop. It goes on by itself when the client does.
  - **Handing it on:** the lead gets the tasks and gives one to somebody else ("Hand the task to somebody else"), with a reviewer, until the work starts. The due time stays. If they accepted it themselves first, somebody else approves it.
  - **A change** holds from the next night. Tasks already made, up to 7 days ahead, stay.
- **Messages** ([03 §6](03-remarks-alerts-notifications.md)): the new assignee when a task is given to them; the reviewer (else the department's lead, else whoever gave the task or the next one up who can approve it) when work is handed in; the assignee when changes are asked for, when it is approved, and 24 hours before it is due. New recurring tasks and imported ones come without a message.
- **Alerts:** `task_overdue`, `task_blocked`, `task_review_waiting`, `capacity_overload`.
- **KPIs:** TL-01 to TL-06, EMP-01 to EMP-05, and the department scorecards.

### F9. Cross-department handoffs

- **Trigger:** one department needs another (Ads needs creatives from Studio; Social needs a landing page from Tech).
- **Steps:**
  1. Request with brand, due date and brief.
  2. The receiving Team Lead accepts (a task is created for their person) or declines with a reason. Accepting asks for the person and the due time; the task gets the client, the receiving department and the words of the first remark, in the same step (`accept_handoff`). Without a person it is only accepted, and **Make the task** does the rest later. A handoff has one task, never two.
     - **For Sales and Sales Operations the Head of Sales answers** (user decision, 31 Dec 2026, Q-50), with the task for somebody of these two departments. Whoever asked, and whoever covers the approvals of the one who asked, never answers. A Team Lead or a unit head who covers for the Head of Sales answers too, as for a Team Lead. The Business Head and the Founder answer every handoff.
  3. Done is recorded with notes, links and the next action.
- **An ad to replace** (`handoffs.ad_creative_id`): a handoff to Studio can name the running ad it is about, one the asking person reads and of the brand on the handoff. The ad, the brand and Studio then stay on it. One request per ad is open at a time; after a decline or when it is done the ad can be asked for again. `public.ad_replacements` tells whoever reads the handoff which ad it is (name, form, picture, platform), also somebody in Studio who does not read the ad account: the list of handoffs, the handoff, the task made from it and the page of that task say it. It is closed on **Kiganto Studio** with **Replacement delivered**, which hands the new ad over, and not with "Mark done". When nobody needs it any more (the ad was stopped, the client left), either side closes it on the handoff's page with **No longer needed** and the reason (`end_ad_request`): the ad can then be asked for again. Said by the side that asked (who asked, their cover, the lead or a head of the asking department), the Business Head or the Founder, it counts neither for nor against accepting in time (`handoffs.not_needed`). Closed by Studio it is a decline, and also when the Operations Head, who runs both sides, closes one they did not ask for; if Studio had accepted it, it counts by the day it did. Studio does not ask itself. A tired ad is replaced within the working days of the setting `creative_replacement_working_days` (5; user decision, 28 Dec 2026).
  - **On `/studio`** the open requests stand first, with **Accept** for the receiving side. **Replacement delivered** closes one only with a finished item of the same brand: the item goes to the team that asked, as a handoff that carries it (F13), and then the request is done.
- **Alerts:** `handoff_not_accepted`. A department without a lead (or whose lead has left): for Sales and Sales Operations the Head of Sales, for the others the head of its unit gets it, else the Operations Head, else the Business Head.
- **KPIs:** BH-03, DMH-03, OPS-02, EMP-05.

### F10. Daily updates and weekly summaries

- **Daily update:** five fields (completed, in progress, pending, blocker or "no blocker", tomorrow), plus department fields (blueprint section 7), plus optional task, brand and hours lines.
  - A line is a task or a client, and the hours. Nobody has to add one; hours that are not given stay "not given". The form offers the tasks the person moved that day (one tap), their open tasks and the clients they work on. A line on a task counts for the client of the task. More than 0 and at most 24 hours in a line, at most 24 in a day, each task or client once.
  - The text and the lines are saved in one step (`public.save_daily_update`): both, or nothing. A form that was open while the update changed elsewhere is refused. The lines can be corrected as long as the update can, also after the person has left the client; a line that is taken off is kept in the database and counts nowhere.
  - Who reads the update reads its lines. The client's Account Manager reads only the lines of that client, on the brand's Work tab (04 §3, note 5). No KPI and no alert uses the hours.
  - One update a day: a reminder at 12:30, and the cut-off is 18:30 IST (Q-11). Both are settings; the reminder is at least 15 minutes before the cut-off (P4-T11).
  - People with `daily_update_required = false` (the Founder and the Business Head, Q-12) are exempt.
  - The Portal Admin delivers no work and writes none (04 §3): the role never owes one, is not reminded and raises no alert (`private.writes_daily_updates`).
  - Holidays and the person's non-working days are skipped.
  - **From when:** from the first working day after HR added the person, not before their joining date, also when they have never signed in (user decision, 2026-12-27; `work.in_panel_on`). The alert, the boards, the home page, the lines of a brand and the KPIs ask the same function. A Team Lead's weekly summary is owed from the first full week. A week is judged by who led the department when it was due (audit log), so a new Team Lead does not turn the missed weeks of the former one into "Not due".
  - **Not before the panel was opened** (`settings.panel_opened_on`): a day that is written down once, when somebody who is an Employee at that moment signs in for the first time. No later change of a role and no later sign-in moves it. The Founder and the Business Head can correct it, or enter go-live day beforehand, under Admin, Settings; each change is in the audit log. Empty means not open yet: nobody owes anything. So nobody has a missing update for the days between the load of the company and the opening. From the opening day on, whoever has not signed in counts as missing.
  - **The reminder** goes to everybody who owes an update. Who never signed in has no bell yet and gets it by email, on the first five working days on which they owe an update; after that only the alerts speak. `joiner_not_signed_in` tells HR about new joiners as before.
- **Weekly summary:** each Team Lead submits one by Monday 11:00, covering milestones, deliverables, client issues, blockers, next priorities and decisions needed.
- **Visibility:**
  - the author, their Team Lead and managers up the line, the Founder and the Business Head;
  - HR sees only submitted or missing, never the content.
- **Alerts:** `daily_update_missing`, `weekly_summary_missing`.
- **KPIs:** TL-04, EMP-04, FND-07, BH-02, OPS-05.

### F11. Content calendar and QC

- **Statuses:** `idea → brief → in_production → internal_review → (changes_requested) → client_review → approved → scheduled → published`.
- **QC gate:**
  - the reviewer fills the `qc_templates` checklist (Kiganto QC checklist and editing SOP, Q-21; a general 10-point list until then). One checklist is in use at a time; every point is yes, or "does not apply" where that is allowed. An answer counts only for the words the person read, so a list that changes meanwhile is answered again;
  - QC is done at internal review by a Team Lead who did not work on the post or on its Studio item (04 §3, note 12). Nothing goes to the client, is approved, scheduled or published before it. `qc_passed_at` is required before `scheduled` and `published`, enforced by a database trigger for every writer, not only in the UI;
  - another format, caption, account or creative (new files on its Studio item too) clears QC and the client's approval, and the post goes back to internal review. Another planned time or working title does not;
  - a post that went out without QC is said, not hidden: its link is recorded, the status waits, `qc_skipped` is raised, and the Team Lead does QC afterwards with a reason.
- Asking for changes is a review with a note; it moves the post to `changes_requested`. A passed QC is the internal review (SOC-03).
- Client approval is recorded by the AM (`client_approved_at`) while the post is at client review. The Team Lead may go on without it; the page then says it is missing. An internal brand has no client review.
- Before a post is scheduled it has its social account; a blog post, a page and a newsletter have none.
- Only the Team Lead and the Digital Marketing Head cancel a post, open it again, or take back that it was published. A post taken back goes to internal review, and QC is done again.
- Once a post is live, what went out and its planned time stay as recorded, for every writer.
- A post may name the SOW line it delivers (F6).
- After publishing, `published_url` is filled, and every night for 28 days the sync adds the post's figures, found by that link. A post nobody recorded is not brought in.
- **Social accounts** (`/agency/content/accounts`): the Team Lead or the Digital Marketing Head enters the handle, the planned posts a month and the owner; the sync finds the rest. A handle written in two ways is one account.
- **Alerts:** `posts_behind_plan` (per account and month: posts planned until yesterday, or the monthly plan since the account was entered if that is higher, against those of the month that went out; the month before is looked at for 7 more days), `qc_skipped`.
- **This month, planned against published** (`/agency/content`): the plan is that of the SOW lines counted in posts (F6), with what was delivered on them; a brand without such lines has the monthly plan of its social accounts, against the posts of the month that went out. Without either it says "No plan recorded". "Still to plan" is the plan less what is out, scheduled or in work.
- **Next step on a day card:** a step without a form (brief, production, send for review, to the client, mark as scheduled) is one button there; QC, approval, the client's answer and the link of the live post open the post.
- **KPIs:** SOC-01 to SOC-06.

### F12. Performance ads

- **Connect:** partner or manager access only (F5). One `ad_accounts` row per platform account, with daily cap, monthly budget, ROAS floor and CPL or CPA targets.
  - Entered on `/agency/ads/new` or the brand's Ads tab: platform, number (digits only), currency, time zone. It starts as `request_sent`; only the platform says that it is connected. The sync replaces the name, currency and time zone by the platform's own.
  - Once it was read, its platform, number and time zone stay. An account that is no longer used is archived, not deleted: it is not read any more, raises no alerts, and keeps its figures. Brought back, it is read again from 35 days back, and shows no sums until that is done.
  - Caps, budget and targets are in rupees. An account in another currency has none, and its money is not shown.
  - **Monthly budget:** the account's own; when it is empty, the platform's share of the brand's approved budget plan of the month (F23, channel "Meta" or "Google"), as long as the brand has one account there.
- **Pages:** `/agency/ads`, `/agency/ads/meta` and `/agency/ads/google`, `/agency/ads/[id]` and the brand's Ads tab: today against the cap, the month against its pace, yesterday, the last 7 and 30 days and the month.
  - **Today:** one line a brand, or an account on the page of a platform. An account counts only when it is connected and was read in the last 3 hours; the others are counted out in words. Spend is added over both platforms, results and ratios stand beside each other. "Near cap" and "Over cap" follow the limits of `ad_spend_cap`; "Low ROAS" is a sales account under its floor over the last 7 whole days, because the sales of today are counted late.
  - **Spend, last 14 days**, of an account or of a brand's accounts together, with today so far and the cap. A day that was not read for every account is a gap.
  - Results by hour and by place are not read yet; the page says so.
  - An account that is not connected says what to do. The panel cannot reconnect one; a payment problem leads to the brand's client issues.
  - Ratios are sum over sum. Platforms and currencies are never added together. ROAS and cost per purchase count sales accounts only, cost per lead the lead accounts.
  - A period counts whole days in the account's own time zone. When a day of it was not read, there is no sum, and the page says why (G-10).
- **Sync:**
  - hourly: today's spend and metrics;
  - nightly: the last days again, because conversions arrive late (Meta 7 days, Google 31).
- **Cap protection:** `ad_spend_cap` fires at 85% and 100% of the daily cap. The panel **does not pause campaigns by itself** in phase 3; it shows a direct link to the campaign in Ads Manager. Automatic pause is a phase 6 option (Q-25).
- **Change log:** every optimisation is recorded with what, why, the expected effect, and the result after 3 to 7 days. Only the person who recorded a change can correct it; everyone who works on the account can add the result.
- **Tracking QA:** a weekly check of pixel, CAPI and events on priority campaigns: who checked when, what works, and when the next one is due (7 days later). The Team Lead marks the priority campaigns.
- **Creative fatigue:** computed from 7-day frequency and the week-on-week CTR change, and sent as a replacement brief to Studio (F9): **Ask Studio to replace** in the row of the tired ad, with the day it is needed by. The agreed day is filled in: 5 working days after today (user decision, 28 Dec 2026; **Settings**, Time to replace a tired ad; `ad_replacement_due()`), and the person may choose another. The row then says when Studio was asked. Heads ask in the name of Performance ads, everybody else in that of their own department.
- **Alerts:** `ad_spend_cap`, `roas_below_floor`, `budget_pacing_off`, `ad_account_disconnected`, `creative_fatigue`, `tracking_check_due`, `integration_stale`.
- **KPIs:** ADS-01 to ADS-07.
- **API notes:**
  - since 12 Jan 2026 Meta no longer returns the 7-day-view and 28-day-view attribution windows, so the panel uses 7-day click and 1-day view (Q-26);
  - Google Ads uses the MCC as `login-customer-id` (08).

### F13. SEO, influencer and Studio production

- **SEO:**
  - Search Console and GA4 sync daily (Search Console lags about 2 days);
  - a keyword list with target positions;
  - technical issues agreed for the month and closed, each with an owner, a status and a due date.
  - **Built (P3-T06):** `/agency/seo` (websites, keywords, issues) and the SEO tab of a brand.
    - Every number is for the 28 days up to the last day that has data, with that date beside it, and is compared with the 28 days before once the history is long enough and most of those days have data. A day without data is missing, never 0 ("24 of 28 days have data"). The position is weighted by impressions; 1 is the top, so 3 after 8 is shown as better.
    - A website has its Google properties on one brand only, and its Search Console property must be its own (or that of a part of it, such as `www.`): one service account reads every client, so a wrong property would show another client's numbers. Google Analytics is asked only for visits to that website, so a wrong number shows nothing.
    - Taking a property off, or changing it, empties that source's numbers (Google Analytics' also when the website's address changes); the page asks first. The sync reads up to 16 months again for the property that is entered. Anything older is gone.
    - A client who comes back as a new brand: take the properties off the old brand's website, then add the website to the new brand.
    - A keyword's position is Search Console's average of the last 7 days that have data; it is typed by hand only on a website without Search Console. A keyword that Google has not shown for more than a week has no position ("Not found since 1 May"): it is not at target, and SEO-04 does not count it as visible. A keyword is taken off the list, never deleted.
    - An issue has its fixed day exactly while its status is fixed.
    - The next action of a website is its oldest open issue marked as priority. Search Console and Google Analytics open from the property entered on the website, else from the brand's saved links.
  - KPIs SEO-01 to SEO-06.
- **Influencer:**
  - a creator database across the 28 sectors (Q-16), with an outreach log;
  - the list is in order of views per follower, engagement, review score and number of campaigns; the page says the rule. A creator with a missing number is "Not rated" and comes after the others; one marked do not use comes last. "Top in sector" needs three rated creators and is shown only to who reads the whole database;
  - each campaign goes `shortlisted → submitted → accepted → contracted → content_due → content_received → approved → live → paid`;
  - disclosure and usage-rights expiry are tracked.
  - KPIs INF-01 to INF-06.
- **Studio:**
  - each item is tagged with one of the 28 Studio categories (Q-17);
  - stages run `brief → scheduled → shoot_generate → edit → internal_review → client_review → changes → delivered`;
  - the brief must be ready before the shoot date;
  - client review and delivery need an internal approval of the current files by someone who neither owned the item nor put in the files (04 §3, note 8);
  - the client's answer is recorded by the Account Manager; it is optional before delivery, and the page says when it is missing;
  - handover means files named, organised and shared;
  - the board shows who updated an item last;
  - `/studio` opens on the month: output by service and packages by brand, from the SOW lines Studio delivers (`department_deliverables`). Different units are never added up. There is no "+1": finished items count by themselves, and a Team Lead corrects a wrong count on the brand's page.
  - KPIs STU-01 to STU-06.
- **Alert:** `studio_item_late`.

### F14. Client issues

- **Trigger:** a client raises a query or complaint (call, email, WhatsApp, meeting).
- The AM logs it with a severity. `due_at` comes from the SLA for that severity (`settings.client_issue_sla`, default critical 2 h, high 4 h, medium 1 working day (10 hours), low 2 working days (20 hours); Q-13, confirmed).
- It is responded to, then resolved. The person it is assigned to is told.
- Reopening an answered issue starts a new response time from that moment; the times of the round before stay in its history.
- Reopening a cancelled issue that was never answered undoes the cancelling: it keeps its due time, and its alert goes on where it was.
- Once `due_at` has passed, changing the severity or the time it was raised cannot give the issue more time. The time it was raised is never later than when it was logged.
- **Alerts:** `client_issue_raised` at once when it is written down or opened again (the one who answers, the Business Head, the Founder); `client_issue_sla` takes its place when the answer is late.
- **KPIs:** AM-07, DMH-06, TL-07.

### F15. Client reporting

- **Daily report at 10:30 in the morning** (Q-10), for brands whose contacts have `receives_daily_report`:
  - yesterday's spend, results, CPL or ROAS by platform, and top creatives;
  - sent by email, and by WhatsApp template to opted-in contacts.
  - A missing send after 15 minutes raises `client_report_not_sent`.
- **Monthly report:**
  - the system drafts it (metrics, against goals in the SOW, against last month);
  - the AM writes the interpretation and actions in `summary`;
  - it is sent by the 5th.
- Every report is a `client_reports` row with `sent_at`, and one `client_report_deliveries` row per contact and channel.
- **KPIs:** DMH-04, SOC-05, SEO-06.

As built (P3-T09):

- **The daily report is on** for a client brand (onboarding, active or notice; never internal, paused or left) when at least one contact is marked "Gets the daily report" and an ad account of the brand was read before. The time is `settings.client_daily_report_time`, India time. It always holds the day before. The day's reports are opened for two hours after that time: a contact ticked before 12:30 can still get one the same day, a later one gets the first the next day.
- **Late or missing numbers.** The main source is the platform with the most spend in the last 28 days. While it was not read to the end of the day, in the ad account's own time zone, the report waits and the Account Manager gets the alert, which says what it waits for. Another platform that is late is in the report as "Not available yet". A missing number is never 0. An ad account that is not in rupees has counts but no amounts. A report that still waits at 21:00 (the start of the quiet hours) is not sent any more.
- **An ad account in the west** is over later: a day in Los Angeles ends at 13:30 in India (12:30 in summer), so its report goes out after that, every day. While the time zone of an account is not known, a day counts as over 24 hours after it was over in India. An account we lost holds the report up until the access is back or the account is archived (P3-T04); an archived one counts nowhere.
- **What the client reads** is written once, by the database, into `client_reports.data`. The email, the WhatsApp message and the page in the panel show exactly that. No link into the panel, no file: the email holds the whole report. The only employee named is the Account Manager.
- **Once only:** one report per brand and day, one message per address. When it is not known whether a message went out (no answer from the service, or a gateway's 502 or 504), it is not repeated by itself; the page says so and a person decides.
- **Sending switched off** (`LIVE_CALLS` not set): nothing leaves. The report is "Not sent: sending is switched off", and its page shows what would have been sent and to whom.
- **Monthly:** a draft per client brand opens on the 1st to the 5th at 06:11, due on the 5th at the end of the working day. The numbers are read again every morning until the 10th. The Account Manager, a Team Lead of the brand, the Digital Marketing Head, the Business Head and the Founder write the summary. It saves by itself within 5 seconds; an old page never writes over newer text. All of these except the Team Lead **approve** (numbers and text are fixed then), **send** and **correct**. A corrected report goes out marked as corrected; the first time it was sent stays, for the KPIs.
  - A client from before the panel gets its first draft for the month in which its first loaded contract was there by the 15th; with a contract typed in the panel it was here already (confirmed by the user, 2026-12-27). The panel knows nothing about the months before.
- **Who gets the monthly report** (TODO(user question, 2026-12-26)): by email, the day-to-day contact, whoever signs off scope and spend, and the contacts of the daily report.
- **WhatsApp** only to a contact whose agreement is recorded with its date. A STOP belongs to the number: it switches WhatsApp off on every brand, also for a contact with that number that is typed in later, and each of them shows "Said STOP on WhatsApp on ...". It holds until the same person writes START, or a new agreement dated after it is recorded on a contact (then for that contact). Any short reply that begins with "stop" counts. When a contact's number changes, the agreement has to be given again.

### F16. Meetings and calendar

- Every meeting has a time, participants and a **Google Meet link**, created through the Calendar API on the organiser's calendar.
- Client calls link to the opportunity or brand.
- **A planned call is in the calendar.** Planning a call on a deal, or an account review on a brand, books its meeting in the same step (`public.save_call`, `calls.meeting_id`): a client call with whoever plans it as organiser and whoever takes it as a required participant. The client is not invited. Without Google Calendar the meeting is there without a Meet link. A call whose time is over gets none.
  - One call has one meeting. Moving, cancelling or handing over the call does the same to the meeting, and moving or cancelling the meeting, here or in Google Calendar, does the same to the call. A held call closes its meeting; held before its time, it frees that time. A cancelled meeting is final, so a call planned anew gets a new one.
  - **Somebody who may no longer change the call** (they planned it and lost the deal) can still cancel their meeting, or move it in Google Calendar. The call then stays planned as it was and is no longer tied to that meeting. Whoever has the call, else the deal's owner, and the Account Manager are told that it needs a new meeting; the Head of Sales when none of them can change it, or the Business Head when the Head of Sales has no login. Saving the call books one. For a change made in Google Calendar the organiser decides.
  - **A no-show call** keeps its meeting where it was. Handing it over changes the people on the meeting. When the meeting is moved to a time still to come, the call is planned again.
  - **The organiser has left:** moving the call or giving it to somebody else on its form books a new meeting with the same people, and whoever saves it is the organiser. Nobody can change the event of somebody who left in Google Calendar, so the page says that the old one is still there (`meetings.gcal_error = organiser_left`). Guests are added again by hand. When that person has access again and can sign in, the next run of the sync (at most 15 minutes) takes the mark off and sends every meeting of theirs that is still to come as it stands now, also a cancellation.
  - Its meeting stays a client call on the same deal or brand, and while it has one the call keeps its deal, brand and type.
- **Conflicts:** when a required participant has two overlapping meetings (including from Google Calendar sync), `meeting_conflict` alerts the person and both organisers before the meeting is saved. It can be saved anyway with a reason.
- **The Calendar page shows:** my meetings, my team's meetings (Team Leads), client calls this week (Head of Sales), shoots (Studio), and interviews (Talent).

### F17. Access requests and delegation

- **No access?** A page or record a person cannot see shows "You don't have access to Urban Threads · Request access". It never shows a blank page or a 404 that leaks nothing useful. Brand pages and project pages have it. The name is not shown: the panel says "this brand" or "this project".
- **The Operations Head** oversees all four units by role, without a grant (user decision, 27 Dec 2026, Q-35), and puts people of those units on brands (28 Dec 2026, docs/04 §3 note 4). The Founder or the Business Head can open Management, Shared functions or one of their departments on top.
- **The request** goes to the department Team Lead (or their delegate), who approves with an end date (30 days unless another is chosen, at most 90). That writes `access_grants`.
- **The Team Lead is away and nobody stands in** (Q-19, user decision, 2026-12-27): the Business Head or HR decides. Both are asked, the first decision counts, and what the others were asked is then done. When it was HR, the Team Lead and every Business Head read who decided what, and the Team Lead's own message stays open. An HR person whose own change made the place empty does not decide (docs/04 §7). "Away" is approved leave that covers today, "on leave" on the person's record, or no access any more; an Employee whose department has nobody who leads it is in the same place. Whoever is above the Team Lead does not decide in that time; the person's own direct manager still does. The person who asked reads "The Business Head or HR decides". Once a Team Lead or a stand-in is there, HR no longer sees what waits.
- **A request that waits while this changes** (a leave begins, somebody comes back or leaves) is put to whoever decides now: `access.ask_waiting()`, every hour.
- **Delegation:** before leave, a person or HR sets `delegations`. Approvals, remark assignments and alert ownership route to the delegate for the dates covered. The delegate sees "On behalf of Ravi" chips.
- **Alerts:** `access_request_pending`.

### F18. Remarks, alerts and notifications

Specified in full in [`03-remarks-alerts-notifications.md`](03-remarks-alerts-notifications.md).

### F19. KPIs, targets and performance reviews

1. The KPI catalogue (`spec/kpis.json`) is seeded into `kpi_definitions`, all inactive: 127 KPIs on the scorecards and 2 that left them.
   - **It is the prototype's** (user decision, 28 Dec 2026, Q-46): its names, its order (`sort`), its evidence source and its words for how often a KPI is looked at (`cadence_text`; `cadence` is the period it is counted in). What only the panel has stands after the prototype's own, each with a reason in `docs/06`.
   - **CPL / CPR** (ADS-03) is one KPI with each platform and kind of result apart, never added. **Budget pacing** also shows the last whole day against the daily caps.
   - **Off every scorecard** (`retired`): SOP-05, because Sales Operations writes no weekly summary, and ADS-04, now half of CPL / CPR. The definition and old numbers stay.
   - **No number yet:** ADM-04, access review completion. Nothing in the panel records such a review.
   - **An employee** (Q-47) has nine KPIs about their own work: tasks closed, in time and late, quality, daily updates, handoffs, remarks, open issues and blockers, and the health of the projects they work on. No number of the department.
2. The Founder or Business Head sets a weight, target and baseline (`kpi_targets`), then activates the KPI. **No target, no score.** The KPI shows as "tracking only".
   - **Where:** `/kpis?tab=targets`. A Team Lead sets targets there for their people and their department, not for themself, and no weights.
   - **A target** holds from a day on: from the running period at the earliest. One that already held in a finished period is not changed; a new one is added. A person's own target goes before the role's.
   - **Weights** belong to a role's KPIs or to a department's scorecard. The list adds up to 100, or is empty. They are saved together and hold from that day.
   - **Activating** needs a weight, a target and a baseline. A KPI that counts keeps a weight, and a target with its baseline for the running period; stop counting it first.
   - **A finished period keeps** its target, its weight and whether it counted. The database enforces all of this, and refuses a form that was filled in before somebody else's change.
   - A weight is shown, not multiplied: unlike KPIs are never added up to one score. The one exception is the score of a person, step 7.
3. **Nightly compute (01:00 IST):**
   - `kpi.compute(code, period)` writes `kpi_measurements` with numerator, denominator, value, target and `source_record_ids`;
   - `data_complete` is false when an input was missing or stale;
   - a past period keeps the due dates, statuses and people it had then. So a wrong due date noticed after its day, or a duplicate cancelled after its day, still counts as missed: the panel has no way to correct it yet (P4-T01).
4. **Click any KPI value** to see how it is measured, and from there `/kpis/<code>`: the formula, who fills each input, how the number splits, the last 12 periods, the records counted (links to those the reader may open, a count of the others) and who set what. A number from incomplete data says so and why; a period that is not over says "still running"; a KPI nobody could calculate yet says "Not measured yet".
   - **The period** goes with the click: from "Last finished period" one comes to that period's number and records, and the page offers both.
   - **Several numbers** (ROAS on Meta and on Google, say) are shown side by side, never added up, and not compared with a target.
   - **"Can still change until ..."**: some KPIs follow what began in the period to the end of the next one, for example the win rate of the leads of a month.
   - **After a change of role** the results of the last period stay on the scorecard, marked with the role they belong to, until the next period is over.
5. **Performance reviews** (`/people?tab=reviews`, and the Reviews tab of a person; who may do what: docs/04 §3 note 20).
   - **Start:** HR starts the reviews of a quarter that has begun, for everyone or for one person, with a day they are due. The reviewer is the nearest manager who may review; HR can name another one or cancel a draft. Whoever joined after the quarter, already has one, or has nobody above them who may review is skipped, and HR is told who. The period of a review never changes; for a wrong one HR cancels the draft and starts the right one.
   - **Write:** the reviewer gives a score (1 to 5, in halves), what went well, what to improve, and up to 10 goals with dates for the next period. The page saves the draft itself every few seconds. A save on an older text is refused. The person sees nothing of a draft, not even that there is one.
   - **Share** (`submitted`): a score and one of the two texts are needed, and a text and a date for every goal. The database freezes the KPI numbers of the period then: values, targets, weights, whether they counted, completeness, and every week or month of it. They never change afterwards, whatever the KPI pages say later. A draft shows them as they stand. The last week, month or quarter is worked out again every night until the next one is over, so a number can still change on the day the review is shared: the page says so before sharing, and the review keeps until which day.
   - **Acknowledge:** the person reads it and says so, once, with their own comment if they want. It means read, not agreed.
   - **Correct:** a shared review is never changed. The reviewer opens a new version with a reason, which the person reads. The person keeps seeing the shared version until the new one is shared, and both stay readable. The new version has the KPI numbers of the day it is shared.
   - **Another manager meanwhile:** the reviewer who was named may still finish the draft, and HR can hand it over; the list says so. A shared review is corrected by its reviewer, or by the manager of today when that reviewer can no longer review the person.
   - **Someone who left:** nothing is shared with them; HR cancels the draft.
   - The score is the reviewer's own judgement: nothing is worked out from the KPIs (G-11). Nobody gets a message about a review (docs/03 names none).
6. During the first two months of rollout, KPIs are reviewed monthly, then quarterly (blueprint).
7. **Performance** (`/kpis`, `performance_people()`): whoever has people in their scope sees them in one table: open and overdue tasks, today's update and the review. HR, who reads nobody's tasks, sees "not visible to you" there, never 0. A row opens in place with the person's scorecard. Whoever has nobody sees their own scorecard.
   - **The rates** (task closure, on time, daily updates, first-pass quality) are what the score is made of, so they stand beside it, for the same three roles and the same people, and nowhere else on the page. How somebody does in their KPIs stands on their scorecard. They are sums over sums of the last 30 finished days, worked out every night for people of every role by the rules of EMP-01 to EMP-04 (`kpi.people_work`).
   - **Not counted:** what fell due on leave, a day off, a holiday, before the joining day, on the day somebody was added or before the panel opened. A task belongs to whoever had it when it was due.
   - **The score** (Q-48) = 30% task closure + 30% on time + 20% daily updates + 20% quality. Whoever owes no daily updates is scored on the other three in the same proportion. With fewer than 5 tasks due, 5 updates due or 3 first reviews there is **no score, never 0**: so a role without tasks has none. Finance, HR, Talent, Sales, the Account Managers and the heads get theirs from recurring work (F8). The arrow compares it with the 30 days before.
   - **Who sees it:** the Founder, the Business Head and HR (docs/04 §3 note 25). For everybody else the table has neither the score nor its rates: `performance_people()` gives those sums only where `private.reads_score_of()` is true. It is worked out when they ask and stored nowhere; nobody types one, sets a target for it or hangs a remark on it.
   - It is not the score of a performance review, which the reviewer gives and the person reads (step 5).

### F20. Billing: invoices, payments, renewals

- **Source of truth (Q-08):**
  - Option A (recommended): **Finance Invoice** issues invoices and records payments, and the panel syncs them every 15 minutes (`invoices.source = finance_invoice`).
  - Option B: invoices are entered in the panel.
- **Monthly:** an invoice for every active client contract must be sent by the 5th, or `invoice_not_sent` fires.
- **Overdue:** if not paid after `due_on`, `invoice_unpaid` fires and escalates to the Business Head at 7 days and the Founder at 30.
- **Renewal:** 30 days before `renewal_on`, `renewal_due` fires if no recent review. Not for a contract whose end is decided.
- **Ending, pausing, reopening** a contract, from a deal or loaded, is done on the brand's **Billing** tab by the Business Head and the Head of Sales, always with a day and a reason (`move_contract`). A direct change of the status past it is refused. The tab says what changes before saving, and lists what happened, when, why and by whom.
  - **End:** a last day ahead leaves the contract running; the night after that day it becomes `ended` (`private.end_due_contracts()`). Today or an earlier day ends it at once, never before the start; a day that has passed is asked for once more. A planned end can be taken back; another end date typed on a form takes it back too, because the plan was for the day it named, and the form says so. What was planned keeps its reason through a pause. An end date alone, a term that runs out, never ends a contract: it waits to be renewed.
  - **After the end:** every invoice up to the month of the last day is asked for, whatever the brand's status is, no later one (one rule for the list, the alert, the home and KPI AM-09: `private.contract_billed`); nothing that was added, sent or paid changes. Fees count until the last day, and KPIs count the contract on the days it ran (`private.contract_ran`). Its last day is not changed by hand any more. Services without an end of their own stop with the contract. The signed SOW of a deal stays as it is; what was loaded from a file with the contract ends with it (F6). Whoever opened the brand only through these services no longer does.
  - **Pause:** from today or an earlier day. No invoice is asked for, also not this month's when it was not sent, no fee counts and no renewal is asked for. Access, deliverables and client reports go on. A contract that ends during a pause owes no invoice for that month; one whose last day is before the pause does.
  - **Reopen:** for 7 days after it ended (TODO(user question, 2026-12-27)), with a new end date or none. Later a new contract is needed.
  - **The brand's status does not change with it.** It is a decision of its own, under Edit the brand: on notice, deliverables stop after the last day of its contracts; paused or churned, they stop at once (F6), and contracts that run without a decided end are no longer invoiced. So the contracts are ended first.
  - Nobody is sent a message: no notification kind fits.
- Internal brands are excluded.

### F21. People: joiners, leave, HR requests, hiring

- **Joiner:**
  1. HR adds `people` and `people_private`; everything else is set up automatically (F27);
  2. the `employee_onboarding_items` checklist is created from the role profile: Google account, laptop, documents, intro, first tasks, role items;
  3. documents are due within 48 hours (`joining_documents_due`).
- **HR requests** are queries with an SLA: `settings.hr_request_sla_working_hours`, 20 working hours (two days) until it is decided (Q-09). The form asks first who reads it: HR, with the Business Head and the Founder, or, when it is about the Business Head, the Founder alone (Q-45; docs/04 §3 note 15). Only the Founder can give such a request to HR later. At most 20 requests of one person wait at a time. It is not in KPI HR-05.
- **A leave request** should be decided within `settings.leave_request_sla_working_hours`, 20 working hours (two days) until it is decided (Q-09); KPI HR-03 measures it.
- **Leave:** request, then the manager decides (or HR, the Business Head or the Founder); nobody decides their own, and nobody in HR that of somebody in HR. While the manager is a Team Lead who is away, the Business Head and HR are asked, and nobody above the Team Lead decides (Q-19, F17); this is so with a stand-in too, because a cover never opens anybody's leave. Approved leave shows as "Away" on the team calendar, without the kind or the reason, to the person's team (`team_away`). The panel stores no balances: those stay in HRMS (Q-09). `settings.people_requests_in_panel` turns leave or HR requests off here when HRMS takes them over.
- **Policies** are assigned by HR, the Business Head or the Founder and acknowledged by the person only.
- **Holidays** (`/people/holidays`): everyone reads the list by year. HR, the Business Head or the Founder adds, changes and removes days, or loads `holidays.csv` for a whole year. A holiday is no working day for anyone: no daily update is asked for, and due times, SLAs, alert steps and KPIs that count working time skip it. Due times that are already set do not move. A holiday that has passed stays as it is; one that was added by mistake can be taken off for 7 days after adding it (`holidays.added_at`), and the day then counts as a working day again. A removed one is marked, never deleted; nobody reads it and nothing counts it.
- **Hiring** (`/hiring`, for Talent, HR, the department's Team Lead, the Founder and the Business Head):
  1. a Team Lead raises a requisition (Talent, the Business Head and the Founder may too); `capacity_overload` for 2 weeks pre-fills one with the department, the usual role and how many people are overloaded, never who;
  2. the Founder or Business Head approves, their own too (user decision, 2026-12-26), and nobody else. The history keeps who raised it, who changed the department, role or reason, and who approved it; the Founder is told when the Business Head approves what they raised or changed. What was approved stays; a change is a new requisition;
  3. Talent opens it and runs the candidate pipeline and interviews (F16). A candidate moves one step forward or back, out with a reason, and back in to where they were; every step is kept with who and why. Before the hiring manager gets them as submitted, the day they agreed that we keep their details is recorded (Q-30). An interview is a meeting named for the role, never for the candidate; the candidate is told by whoever books it. Each interviewer sends feedback once, and reads the others' only after that. Whoever may book calls an interview off, also someone else's; it then waits to be booked again. A requisition is marked filled once someone accepted and every offer has its answer; the others' interviews are called off;
  4. the offer, without the salary, then joining: HR starts the joiner sheet by hand (F27) and marks the candidate joined on the day;
  5. the details of candidates who were not hired are cleared 12 months after closing (Q-30 default); the stages stay for the KPIs. Nobody who accepted or joined is cleared, nor an offer that can still be answered.
- **KPIs:** HR-01 to HR-06, TAL-01 to TAL-06.

### F22. Decisions register

- Anyone with a Team Lead role or above can raise a decision for the Founder or Business Head. It holds context, options, a recommendation, a required-by date, and the impact if delayed.
- A **Decision** thread can be promoted to a decision.
- Decided items can create follow-up tasks (`source = decision`): **Create follow-up task** on the decision, for whoever reads it and files tasks. The task names the decision and the decision lists its tasks.
- **Deferring** asks for the new day. When it is over, `decision_overdue` speaks again.
- Two people who have the same decision open do not overwrite each other: the second one is told that it changed.
- **Messages:** the decider is told at once when a decision is raised for them, handed to them (also a deferred one) or opened again (`decision_needed`).
- **Alerts:** `decision_overdue`.
- **KPIs:** FND-06, BH-06.

### F23. Competitors and budget planning

- **Competitors:**
  - each brand has competitors with their Meta page id and Google advertiser id;
  - every Monday at 06:00 a job opens an empty snapshot for each competitor that is not archived. The team opens the Meta Ad Library and the Google Ads Transparency Center from the page, counts the active ads and notes formats, channels and cadence (docs/08 says why it is not automatic). Until then the week reads "Not counted yet", never 0; a week that was not counted stays that way;
  - a competitor is archived, never deleted; its snapshots stay;
  - the brand itself is the first row of the table: its running ads, posts a week and channels as far as the panel has read them, else "Not known";
  - above the table, each channel of the brand by itself: 28 days against the 28 before (reach of each day added up; for Google the clicks from search). A channel without a number says why. WhatsApp conversations are not counted;
  - recommendations are tracked to done.
- **Budget plans:** one per month and brand. The shares add up to exactly 100%, each with a reason; the database works out the amounts in paise. A plan is a draft until the brand's Account Manager or the Digital Marketing Head approves it. The approval covers only the version that was on their screen, and any change makes the plan a draft again.

### F24. Handover

- **When someone leaves, changes team, is away for long, or a brand changes hands:** everything they hold is on one **Handover** page (`/handover?person=`), by kind: departments and units they lead, people reporting to them, brands as Account Manager, brand and project teams, projects, deals and calls, client issues, onboarding items and SOW lines, Studio items, creator campaigns, content, ad and social accounts, SEO sites and issues, defects, tasks, reviews and approvals waiting with them, recurring work that names them, blockers, blocked work that waits for them, decisions, joiner items, candidates, interviews they booked, remarks, alerts and covers. Listed without a tick, because they follow something else or keep the name of whoever began them: leave requests, the task templates of a department they lead, joiner approvals, decisions and requisitions they raised, and interviews they are to take part in. Not listed: joiner sheets still in draft that name them as manager or buddy (HR changes the sheet), and other meetings they organise (the organiser is fixed; the others on it book a new one). Releases and incidents name no person, so there is nothing of theirs to move.
- **Who:** the person's managers up the line, HR, the Business Head and the Founder; never the person themself, never the Portal Admin. When someone changed teams, the Team Lead or head of the department their open tasks are in opens it too, for what they can open. A record the reader cannot open is counted, not named. Each kind says who moves it.
- **Moving:** tick, choose one or several people, check, hand over.
  - Every record goes through the rules of a single change: who may move it, who may receive it, nobody reviews or approves their own work. Someone who has left receives nothing.
  - The check runs the same moves and undoes them. Many records go in parts, each done in a few seconds; the page says how far it is, and when it has to stop, what was handed over and what was not.
  - A kind moves as a whole or not at all, with the reason beside each record that stands in the way; the other kinds still move.
  - Two people moving the same record: the second is told it has moved.
  - `brand_members.to_date` is set, never deleted, and the receiver's own membership starts that day, until the same last day if there was one. A membership that has not started yet passes over as it is.
  - What a record takes along counts as moved: a brand in onboarding brings its open checklist items to its new Account Manager.
  - An interview they booked is called off and waits to be booked again by someone else.
  - The list of receivers says who is on approved leave, to those who may see it (docs/04 §6).
  - Each receiver gets one message for all of it. Each record keeps its history, and `handovers` keeps who took over what, shown on the page.
- The new person reads the brand's **History** tab (F7) and its `notes`.
- **Last working day and exit** (Admin, People and roles): the Founder, the Business Head or HR sets `exit_on` (an active person becomes "on notice"); access ends by itself after that day (F1). "They have already left" sets `employment_status = exited`: signed out at once, account closed. Either can be taken back; an old session never comes back with it. Once access has ended, HR takes it back only for an employee, a sales executive or talent; for any other role the Business Head or the Founder does (docs/04 §7).
  - Open work never blocks an exit, because access must be able to end at once. The page says what is still with the person and asks to confirm it, their manager is asked to hand it over by that day, and Handover lists first who can no longer sign in and still holds something. There is no alert for it (docs/03 names none).
  - The last Founder and the last Portal Admin who can sign in cannot be removed.

### F25. Bringing existing sheets in

- **Admin, Imports:** upload a CSV built from `templates/import/<table>.csv`.
- **Validation:** every row is validated (types, enums, references by email, slug or code, money in rupees) and every error is shown with its row and column. Nothing is written until every row passes. It is then applied in one transaction and recorded in `imports`.
- **Load order:** the order in `templates/import/README.md`.
- **Money:** a column that holds money is named with `_inr` and takes rupees. The bare name is refused in every sheet, because it would be read as paise.
- **Contracts of clients from before the panel** (`contracts.csv`, then `contract_services.csv`; the Business Head or the Head of Sales, once at go-live):
  - a contract has no deal, so it comes in with the status it has now and needs its number, by which a service names it;
  - refused: a number that is there already, also in other capitals, spaces or dashes; a client whose live contract came from a deal; an active or paused contract whose term is over, or of a client who has left; an end before the start; a start before 2010 or more than a year ahead; a service on a contract that was not loaded this way;
  - the GST rate and the payment terms are taken as the file has them (0 to 40 percent, 0 to 180 days); left out, they are 18 percent and 7 days;
  - services that do not add up to the contract's fee are taken, and the check names the contract;
  - nobody gets a message. `contracts.imported_on` is the day; `invoice_not_sent` and KPI AM-09 count from the month after it, whichever day of the month it was loaded, and Billing shows the contract at once. `renewal_due` fires only for a contract that does renew within 30 days;
  - what the client signed comes with `sows.csv` (contract number, from, until, the day it was signed), then `sow_items.csv` (contract number, service, what, how many a month), by the Business Head or the Founder only, who approve SOWs (F6). Refused: a contract that was not loaded from a file or does not run, a client with a deal between SOW and active or a deal's SOW in force, a scope signed after the contract was loaded (it goes through a deal, where it is approved), a second scope for a contract while the first is not over, a line for a service the contract does not have or without a quantity, the same line twice. Lines can be added for 30 days (F6);
  - a mistake is corrected on the brand's **Billing** tab, for every contract without a deal: the Business Head and the Head of Sales change its number, dates, fees and its services' dates and fees, Finance its number, GST rate and payment terms. The audit log keeps what it was.

- **Invoices** (`invoices.csv`, Finance): one with the day it was issued, up to today, was sent on that day, so `invoice_unpaid` follows it up and nobody is asked to send it again. A credit note, and one without that day, comes in as not sent.
- **Payments** (`payments.csv`, Finance): the invoice by its number, with the client beside it. A number that belongs to another client is refused, and so is the same payment again (invoice, amount, date and reference, whatever its capitals, spaces and dashes); a second one has its own reference. The check asks, and does not refuse, when one of two such payments has no reference, when more than is due was received, when TDS is above 20 percent and when the year is before 2010; the form asks the same with a tick, but for the amount that is due. Everything else is checked as in the form.
- **What the check takes and what it does not** (go-live rehearsal, `supabase/tests/imports/golive`):
  - taken: commas, semicolons or tabs between the columns; empty columns and lines; column names, choices and codes in capitals or with spaces ("Team Lead" is `team_lead`);
  - refused with a sentence: a file that is not UTF-8, an Excel workbook, "N/A" or an error of the spreadsheet in a cell, a number cut to 9.19E+11, an address nobody can sign in with, another date than YYYY-MM-DD, amounts with commas or signs;
  - a second time: the check says on which day this same file was loaded, and no row comes in twice, also in the sheets without a key of their own (contacts, links, deals, tasks). The row is compared as it is stored (`private.import_twice`), without what was archived, lost, cancelled or made void. A record that was changed in the panel is another one: its old row comes in as new;
  - two brands with one name are asked about, not refused; so are two contacts of one client with one name, and a payment without a reference;
  - whoever loads `tasks.csv` or `requisitions.csv` is who gives the task or asks for the hire. Loading sends no message; the tasks stand on the Home of who has them;
  - the hash by which a file is known again (`imports.file_sha256`) is read by nobody who is signed in, and is masked in the audit log.
- **The list of sheets** shows each person only the ones whose rows they may write (04 §3, notes ² and ³).

### F26. AI and Tech delivery

- **Two entries in the menu** (user decision, 28 Dec 2026): Kiganto AI (`/ai`) and Kiganto Tech (`/tech`), each with the lists of its own projects and records. The projects and records themselves open under `/tech` for both, and the menu marks the branch they are of. A new project starts with the team it was opened from.
- **Projects** run `proposal_drafting → awaiting_approval → proposal_sent → planning → build → uat → live`, with milestones and acceptance.
- **Internal approval** is required before a proposal is sent (`proposal_approval_waiting` after 3 days).
  - This is the internal check of an AI or Tech project. Sales proposals are not approved.
  - The approver is the Business Head or the Founder, or a head or Team Lead who can open the project. Whoever covers the approver's approvals (F17) may decide.
  - These never approve it, in any number of saves: whoever has owned the project since the approval was first asked for, whoever asked, and whoever changed its owner or approver while it waits. The Business Head and the Founder are excepted (user decision). A change of owner or approver starts the wait again.
  - The approval is for what the approver's page showed. If the name, kind, brand, value or scope changed meanwhile it is refused, and says only that the proposal changed, because not every approver may read the value (04 §6). The approver is told of a change while it waits.
  - It is given on the project's page, or from the list of the branch, where **Approve proposal** opens the scope and the facts first. Returning is on the project's page.
  - Approving is recorded with who and when; the proposal is then marked sent as a separate step. Returning it needs what to change, which becomes a remark to the owner. A change before it is sent, a return to drafting or a cancellation before it is sent ends the approval, and it is asked for again.
  - A project whose proposal has no approval, never given or ended since, comes back from a hold or a cancellation only to proposal drafting. One that was approved and sent is not asked twice.
  - Another department is no way round this. A project leaves AI and Tech with the step it has or a next one, and never from a proposal step. One that comes in from another department starts as a new one, at proposal drafting or at planning (or stays on hold or cancelled), and its documentation is confirmed again. A proposal without an approval then goes to drafting.
- **Milestones** follow the steps in F8.
- **Tracking:**
  - defects by severity with an SLA: `due_on` is `reported_on` plus the severity's working hours (`settings.defect_sla_hours`: critical 10, high 20, medium 50, low 100, which is 1, 2, 5 and 10 days, a default to confirm); open, fixed, then closed by the Team Lead;
  - releases (rolled back, or caused an incident);
  - incidents with time to restore;
  - AI evaluations against targets;
  - `docs_complete`, which the Team Lead confirms and checks again at each milestone.
- **KPIs:** AI-01 to AI-06, TEC-01 to TEC-06.

---

### F27. Adding a person: everything is set up from the email and role

- **Trigger:** HR opens **People, + New joiner**. A side panel opens with the **joiner sheet** (docs/09 §8): person, private details, job and role, work setup, daily work and KPIs, first week, then review. It saves as a draft, and **Create** starts everything below. Existing staff can be loaded in bulk with `people.csv`, which runs the same setup. The person's Google Workspace account must exist (Q-41).
- **Reach beyond the role** that HR asks for (department lead, brands to take over, brands to join) becomes `setup_requests`. Each goes to the person allowed to approve it, and approval applies it at once.
- **Somebody who is to become HR** is an Employee, or keeps the role they had, until the Founder approves it in person: also a `setup_requests` row, kind `hr_role` (Q-44). The person's page and People and roles say so. Their setup for HR runs when it is approved.
- **What the system does by itself** (a trigger on `people` runs `setup.apply_role(person)`):

| # | What | How |
|---|---|---|
| 1 | Sign-in allowed | The email is now on the allowlist, so Google sign-in works on the joining date |
| 2 | Access | Comes from the role and department through RLS. Nothing is copied or granted by hand. A Team Lead sees their department, an Account Manager their brands, an employee their own work |
| 3 | Their "sheets" | The forms for their role appear on their pages: daily update (with their department's extra fields), tasks, and the role's own sheets as listed in `docs/06`. Panel only (user decision 2026-12-24): daily work is entered in the panel; no per-person Google Sheets; the P1-T22 design is parked on branch p1-t22. |
| 4 | Home page and menu | Set by role (`role_profiles.home_page`) |
| 5 | Defaults | Daily update on or off, capacity, notification preferences, quiet hours |
| 6 | KPIs | Their role's scorecard is attached (`role_profiles.default_kpi_codes`, plus department scorecards for Team Leads), with role-level targets. It shows "tracking only" until targets exist |
| 7 | Joiner checklist | Created for HR, IT and the manager from `role_profiles.joiner_items`, each with an owner and a due date (Google account, laptop, documents, intro meeting, first tasks, plus role items such as "Set as department lead" for a Team Lead) |
| 8 | Get-started steps | Created for the person from `role_profiles.get_started_steps` and shown as a checklist on first sign-in. Each step links to the exact page. Some tick themselves: the first daily update, push turned on, policies acknowledged |
| 9 | Messages | A welcome email with the sign-in link; the manager gets "X joins on <date>, set their first tasks"; HR sees the checklist |
| 10 | Reminders and alerts | Daily updates are owed, and reminded of, from the first working day after the person was added, not before the joining date, on their working days only, signed in or not (F10). `joiner_not_signed_in` fires if they have not signed in 2 working days after joining. `setup_incomplete` fires if required steps are still open after 3 working days |

- **Role or department change:** the same function runs again.
  - Access moves at once.
  - The old role's open work (tasks, remarks they own, alerts, brands) is listed on the Handover page (F24) for the manager; when the manager changes too, the one before is asked as well.
  - Who leads a department or a unit hands that over first. What an Operations Head oversees, by role or by a grant, ends with the role, and with an exit.
  - The new role's steps are added, and the person gets `role_changed`.
  - KPI history stays with the old role up to the change date.
- **Leaving:** F24 and F1. Status `exited` ends access that day.
- **Editing what happens:** Founder, Business Head or HR edit the steps and checklists in **Admin, Role profiles**, with no code change. The defaults come from `spec/spec.py`.
- **Alerts:** `joiner_setup_stale`, `setup_request_pending`, `joiner_not_signed_in`, `setup_incomplete`, `joining_documents_due`.
- **KPIs:** HR-01, HR-02.

### F28. Google Sheets, read live

User decision, 28 December 2026 (Q-49). It replaces "panel only" of 24 December and the older design of one sheet for each person (branch p1-t22). Typing in the panel and loading CSV files stay possible.

- **What is connected.** Any Google Sheet with the columns of an import template: 40 kinds, 39 of the 41 templates and blockers. The kinds and the words for every heading stand in one place, `spec/spec.py` (`sheet_kinds`) and `spec/sheet_words.py`; they make `templates/sheets/`, the notes on the headings and `docs/training/sheet-headings.generated.md`.
- **Five workbooks** (`templates/sheets/Kiganto-*.xlsx`: setup, sales, money, daily, private), because whoever can open a Google file reads every tab in it. The split follows docs/04 sections 3 and 6: the file of the team has no column of money or private data and no kind that only some may read. The page warns when a file mixes them, or when somebody can open it who may not read all of that in the panel; "Make tabs for me" refuses to mix them. A tab with the heading `value_inr` of a project stops when the work of the team stands in the same file or somebody can open it who may not read it. A file of the team lists clients only when it acts for a Team Lead, an Account Manager, a sales executive or an employee, and only theirs. Columns may stand in any order; columns the panel does not know are left alone.
- **Connecting** (`/admin/google-sheets`; Founder, Business Head, Portal Admin):
  1. share the sheet with the panel's address as Editor, and paste its link;
  2. for each tab choose what its rows are, whose rights it has and, if wanted, the team. The panel says which columns it recognised and checks the first 20 rows. Nothing is saved yet;
  3. the person whose rights it has presses **Take over**. Only they can: nobody lends themselves the rights of somebody else.
- **Real time.** Google sends a notice when a file changes; every file is also read every minute, whatever Google sends, and every 12 seconds while somebody is writing in it. With more than about 35 files each waits its turn (Google allows 60 readings a minute).
- **A row** gets an id in a hidden column before it is saved. The column is not protected, because Google may refuse others to sort or delete rows over a protected one. So the id may get lost: a row without one is first looked for among the rows that are gone, by what it says, and then among the records, by their key or by the same value in every filled cell.
- **A row that lost its id and was changed** is asked about on the page, once, with every record it may be: what the row says now, and what the panel has. The answer is one of them, or none. Until the person of the tab, the Founder or the Business Head answers, it is not saved, whatever is typed in it. An answer counts only for the question that was on the page. One of them: the record goes over to that row, and what differs is a change. None: a new record. With money (payments, invoices, proposals, contracts and their services, scopes and their lines) every new row is asked about that names the same invoice, client, deal, contract or scope as a row that disappeared in the last 60 days, in whatever file; also a payment with the same reference as another one, and a line in which nearly everything was typed over at once. Everything else is asked about for a day, when nearly all of it is the same. The likeliest 25 stand in one question.
- **Only what the person of the tab may read.** What is asked, and what is written back into the sheet, is checked at that moment with that person's own rights, by the rules of the panel itself. A record they may not see any more (a task moved to another team) is not shown to them, not answered by them, and nothing of it is written into the sheet; the row says so without naming it, and the Founder or the Business Head can say that it is another one. The same for what a record points to: a client whom the person may not open is not named in their sheet, and the row says that the panel has another one. A tab whose person got another role asks nobody and shows its rows to nobody but the Founder, the Business Head and the Portal Admin until it is taken over again.
- **"This one" said of a record that another line has by now,** or that was cancelled since, is asked again, never saved as a new one, also when that other line is deleted and comes back. "This one" for a record that another connected sheet has too, or that was only typed in the panel, links the row; what differs stays as the panel has it.
- **When ids and contents contradict each other** (cells sorted, pasted or moved up without the hidden column), those rows are held: nothing is written from them or into them until their own cells are back or their id is taken away. What is typed into a held row is kept beside it, so that a later sort cannot give those words to another record. They are looked for over a whole reading at once, and also when they were edited since: a cell tells more the fewer rows say the same in it. The other rows of the tab go on. A second row that says the same in every cell is refused.
- **Money that looks the same** as a payment or invoice of the panel waits for the same answer. A project is known by its client and name, so its tab among the money does not make it twice.
- **Only what changed is written.** When the same cell was changed in the sheet and in the panel, the panel's value stays, the sheet shows it, and the row says so. Different cells of one row are both taken. A change in the panel goes back into the sheet.
- **When a row is linked to a record that was there before,** the panel's values stand and the sheet fills only what the panel has empty.
- **A copy of a connected file** ("Make a copy") brings the hidden ids along and is not started, because both would count what differs. When the first one was taken off, the copy goes on with its rows and their records, if it acts for the same person. When it acts for somebody else, each of its rows that was changed is asked about, and "this one" takes the correction. (Better: choose the new person on the same tab.) A line that stands with its hidden id in two connected sheets and says different things waits until it is taken out of one of them. A copy whose last two columns were emptied has no ids to be known by; there every new row with money is asked about that is about the same invoice, client, deal, contract or scope as a row of another connected sheet and says the same in at least half of its other cells.
- **People and the panel at the same moment.** A value of the panel goes only into a row that still says what it said when the look began, and the panel sees where it landed. When lines moved in that instant, the other line gets its words back and the value comes with the next look (docs/08, "Lines that move"). A line of which nothing needed is left counts as gone.
- **What the panel wrote** is read once more at the next look: somebody may have put the old value back at once.
- **Deleting a row** in the sheet, or emptying it, changes nothing in the panel (G-02). The page counts such rows as "no longer in the sheet".
- **The last column, `panel_state`,** says "Saved 28 Dec, 3:42 pm", or what is wrong: *Not complete yet* (a needed cell is empty), *Waiting* (it names something that is not there yet; tried again by itself), *Not saved* (with the reason).
- **Rights.** Every row is written as the person the tab acts for, with the panel's own rules, history and messages. Whoever can edit the sheet in Google can write what that person may. The audit log names the sheet.
- **Roles are not given through a live sheet.** Whoever can edit a sheet of people could otherwise make themselves Business Head. A role is changed in the panel (Access mapping); new people with a leading role, HR, Finance or Portal Admin come in only with the take-over, and only those whom the page named one by one and who were confirmed. **Who leads a team or a branch, and who somebody reports to,** is filled by the first take-over of the Founder or the Business Head, as the page listed it and they confirmed it; afterwards it is changed in the panel only, and the row says so. (Somebody new comes in with their manager, because nobody can be added without one.) Nobody's sign-in address changes through a sheet either, and delegations and sign-in domains are no kinds of a live sheet.
- **Daily updates never come from a sheet** (user decision, 28 December 2026). Whoever can edit a sheet could write one in the name of a colleague, so everybody writes their own in the panel. A tab named `daily_updates` is not read and says so.
- **Passwords, PAN, Aadhaar, card and bank numbers** are refused and not kept: the panel stores only that the cell was refused.
- **One run at a time.** A run has a file for 2 minutes and renews that with every step; one that was too slow writes nothing more. A tab that cannot be written in does not hold up the others.
- **The first take-over is quiet.** Only a request that waits for a decision (a hire, somebody who becomes HR) is sent, and the alerts, because they say what is true now. A row that has to wait during the take-over still belongs to it, as long as nobody changes it. After it every change does what it does in the panel, alerts included.
- **A tab that the panel cannot get through** for more than 5 minutes stays live and says so on the page, with what to check (docs/08).
- **A tab stops, and says why,** when a heading it needs is gone or stands twice, when it asks for a password, bank, card, PAN or Aadhaar number, when its person leaves or gets another role, when it is shared too widely (private kinds; or everybody with the link can write), or with more than 5,000 rows.
- **Private kinds.** `people_private` acts only for HR and `people_costs` only for the Founder, the Business Head, HR or Finance, and only while the sheet is shared with nobody else. When Google does not say who can open it, it is not connected.
- **Records:** `sheet_files`, `sheet_tabs`, `sheet_rows`, `sync_runs`, `audit_log.source`.
- **Alerts:** `work_sheet_sync_failed` (Portal Admin), `work_sheet_rows_invalid` (the person the tab acts for).

---

## Scheduled jobs

All times IST. The jobs run as pg_cron in Postgres, on staging and production only; the ones that call outside APIs go through an edge function using `pg_net`. `scripts/scheduled-jobs.test.mjs` compares this table with what the migrations schedule: a job named here without a schedule fails CI, and so does a schedule that is not named here. A job that works in the database may run for 15 minutes: its command sets that limit itself, because the hosted database stops everything else after 2 minutes, and it keeps its warnings to the log, because pg_cron starts no other job while a command of several statements says something (`20261228081000_52_job_time_limit`; how one sees a job that was cut off: the runbook, Background jobs). A job with — under When is not built.

| Job | When | What |
|---|---|---|
| `private.live_tick()` | every 5 seconds | What changed since the last run: starts the alert rules that read it, tells the open pages that show it to read again, and calls `dispatch` for a new urgent message (Q-49, docs/03 §5 Alerts at once) |
| `private.remove_old_job_runs()` | 04:20 | The history of background jobs: 2 days of runs that went well, 14 days of the others. Not a business record |
| `alerts.run('15m')` | every 15 min | Work, remarks, client issues, staleness rules |
| `private.send_update_reminders()` | every 15 min, all day | The daily update reminder: from `settings.daily_update_reminder` until the cut-off (12:30 to 18:30), once a day for each person; by email to whoever never signed in, on their first five working days (P4-T11; before, only from 15:30 to 19:15) |
| `alerts.run('hourly')` | hourly :05 | Ads, access, blockers, handoffs |
| `alerts.run('daily')` | 08:00, 09:00, 10:00 | Sales, billing, studio, deliverables, decisions |
| `dispatch` (edge) | every minute | Push, email and WhatsApp sends |
| `digest` (edge) | 09:00 | Morning digest email |
| `sync-meta`, `sync-google-ads` (edge) | hourly; nightly 01:30 to 05:30, the last days again (docs/08) | Ad accounts, campaigns, metrics, intraday spend |
| `sync-social` (edge) | nightly, in several runs: Meta 01:47 to 09:27, YouTube and LinkedIn 02:03 to 04:23 | Instagram, Facebook, YouTube, LinkedIn |
| `sync-seo` (edge) | nightly, in several runs: 01:33 to 04:29 | GSC, GA4 |
| `sync-calendar` (edge) | every 15 min, plus push notifications | Meetings and conflicts |
| `sync-sheets` (edge) | every minute, and at once when Google says that a sheet changed (`sheets-webhook`) | Connected Google Sheets into the records, and the panel's changes back (F28) |
| `sync-finance` (edge) | — (waits for Q-08) | Invoices and payments from Finance Invoice. Until then they are entered or loaded in the panel (F20) |
| `private.run_client_reports()` and `daily-client-report` (edge) | every 5 min; daily reports from 10:30 (`settings.client_daily_report_time`) | Opens and fixes the daily reports; the edge function is called only when a message waits |
| `private.monthly_reports_tick()` | 06:11 | Monthly drafts, 1st to 5th; their numbers until the 10th |
| `kpi.compute_all()` | 01:00 | KPI measurements |
| `kpi.delivery_late_ads()` | 01:15 | Ads KPIs of an earlier period, while late sales can still change them |
| `private.end_due_contracts()` | 00:05 every night | Contracts whose decided last day is over become `ended` |
| `deliverables.open_month()` | 00:30 every night | Opens the month's deliverables on the 1st; the other nights it adds what was missed and recounts |
| `tasks.create_recurring()` | 00:15 every night | Recurring tasks 7 days ahead, for the lead, a person, a role or each client's Account Manager (F8); a missed night is made good by the next, and nothing is made twice |
| `private.tell_tasks_due_soon()` | every 15 min | Tells each assignee once what is due in the next 24 hours (`task_due_soon`) |
| `alerts.run('daily')` people rules | 10:00 | `joiner_not_signed_in`, `setup_incomplete`, `joining_documents_due` |
| `private.open_competitor_snapshots()` | Monday 06:00 | An empty snapshot per competitor, for the team to count (F23) |
| `setup.send_due_welcomes()` | 09:00 | The welcome of joiners whose first day is at most 1 working day away (F27) |
| `public.revoke_exited_sessions()` | hourly | Ends what is left of the sessions of people whose access has ended (F1) |
| `access.ask_waiting()` | hourly :12 | Asks whoever decides a waiting leave or access request now and was not asked yet (F17) |
| `threads.auto_resolve()` | hourly | Done-check older than `settings.remark_auto_resolve_working_days` (3) |
| `private.clear_old_candidates()` | 02:45 | Retention: clears candidates who were not hired, 12 months after closing |
| `private.remove_old_notifications()` | 04:00 | Retention (Q-30): notifications older than 12 months, read or not, in batches |
| `private.remove_old_ad_spend()` | 04:10 | Retention (Q-30): hourly ad spend older than 90 days, in batches. Never the totals per day |

No job ends access grants, covers or push subscriptions, and none is needed: a grant after `expires_at` and a cover after `ends_on` count for nothing from that moment, because every rule reads the date; a browser that is gone is marked `expired_at` when the push service says so, is never used again and is never deleted (docs/03 §6).
