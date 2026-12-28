# P5-EYES: the pages looked at, and what was wrong

Branch p5-eyes on p5-design f363fbfa. Looked at: every founder page and every home at 1440, the phone and night pictures there are, one or two roles for the other pages (`tools/look/panel-d2`), and /ai, /tech, /projects, /updates, /calendar, /inbox, /admin/audit, /admin/people-roles, /admin/roles, /access-requests, /departments of the trial panel (founder, 1440). No database change, nothing committed.

How bad: **A** wrong or unusable, **B** ugly or hard to read, **C** small.

## Found and fixed

| Page | Role | Size | What | |
|---|---|---|---|---|
| One brand, Ads today | all | all | ROAS "3.41××". `roasText` writes the sign itself. All other places of ×, % and ₹ in the code were checked: right | A |
| /agency/ads, /agency/ads/meta, /google | all | 1440 | Tables wider than the page: the Google button, CTR and cost per click were cut off | A |
| /studio Packages, one brand "Delivered this month" | all | 1440, 390 | The number lay over its bar ("10/20") | A |
| /agency/ads Totals, Accounts; one account | all | 390 | Tables 500 to 860 px too wide. Now each row is a block | A |
| /admin/role-profiles | admin | 375 | 382 px wide. A grid without columns of its own was as wide as its longest option: one rule in `globals.css` for all such grids | A |
| /hiring?tab=candidates | all | 375 | 958 px wide with a long title. `FilterBar` may now be narrower than its list, everywhere | A |
| /sales, /agency/seo, every table | all | all | Links of 17 to 21 px next to each other. A link in a table can now be pressed over 25 px, without moving the text | A |
| Every list with badges: home, tasks, sales, decisions, invoices, Studio board, ad accounts, "Waiting longest" | all | all | An empty, invisible remark button kept its place: the alert badge stood far to the right or on a line of its own, and rows without any badge had an empty line | A |
| Alerts on every page and home | all | all | "Task overdue: KG-927", five times "Invoice unpaid": nobody can tell whose. Now with the brand or client, and the title of the task | A |
| Alerts | all | all | "Open" 45 px away from the edge; "Dev S.. High" with two full stops | B |
| Alert box above the title | all | 390 | Four long alerts pushed the title below the first screen. One stands there now, the rest behind "17 more alerts" | A |
| Home, /studio, Social media, Channels | all | 1440 | Four narrow cards in a row: account buttons one per line, brand names over three lines. Now three, as on /brands and in the prototype's Studio and calendar | B |
| Brand card | all | all | The line with the category was indented by a few pixels | C |
| One brand, Overview | all | 1440 | Health stood higher than Quick access (now any two sections side by side line up); "Change the team" stands under the Team card; team by department, the lead first; "Services by unit" is "by branch"; column "Change" over a Preview button | B |
| One brand, team; Work | all | all | "Executor" is a word of the database: "Employee" | B |
| One brand, Work | founder | 1440 | Dates and hours glued to the edge of the card | B |
| One brand, Competitors | all | all | "reel, static", "youtube" beside "Reel", "YouTube" | C |
| /kpis | founder | 1440 | "No reviews" on two lines; "HR · HR", "Finance · Finance" (/people too) | B |
| /sales, /decisions, home | all | 1440 | Names and dates broken over two lines ("Meera / R.") | B |
| /agency/seo | all | 1440 | The arrow stood alone at the left, "oaklinefurniture.tes / t" | B |
| /studio board | all | 1440 | "Updated by someone not recorded" on every card | C |
| /billing, /reports | founder | 1440 | The old page head, /billing without the line that says what the page is for | B |
| Under page heads | all | all | Tabs stuck to the line above them; the title stuck to the alert box | C |
| Phone tables | all | 390 | The first line of a label stood further left than the others | C |
| /ai, /projects, /decisions, /handoffs | founder | 1440 | "not reviewed" in small letters, "Wed, 27 Jan" without its year; the branch named again in every row of its own page | C |
| Notifications | founder | 1440 | "Reply" on messages about the amounts of deals, which are nobody's reply: "Update" | B |
| /agency/ads | all | all | "and neither are currencies" | C |
| Menu | all | 1440 | "Reviews and decisio...": 4 px more room. **Not seen in the running menu** | C |

**(f), no picture of a task for employee and sales-head: no fault of the page.** The picture test followed the first link to a task, which is the link of an alert (`?alert=`). Its window opens over the page and marks everything behind it as hidden for screen readers (Base UI, `FloatingFocusManager`), so the test no longer found the title when the window was faster than the test. The founder's picture shows that window over the task. `e2e/look.spec.ts` now follows a link to the task itself; deals and projects had the same fault. That the two roles lost this race is a conclusion from the code; it was not repeated.

## Found and left

| What | For |
|---|---|
| /updates/weekly says "Not due" for the week of 21 Dec of every department, while an alert says that week's summary is missing (trial and pictures). Both ask `work.in_panel_on`; the difference was not found | the database (p5-updates, p5-answers) |
| At 1280 px the ad tables still scroll in their frame (107 to 143 px). They fit from about 1440 | a choice: fewer columns or shorter amounts (₹52.8K) |
| Crumb "Brands / Brand" instead of the brand's name: the address does not hold it, the page has to hand it to the frame | layout |
| "Where clients drop" counts 1 deal and leaves 26 out, "No open deal has a price": true to the records, but the block says nothing in the demonstration | the made-up data |
| KPIs with two decimals (89.62%); the prototype has whole percents | the user or p5-l5 |
| Times in alert texts are written "18:30", in the panel "6:30 pm". The alert's own window and the bell still say only "KG-927": the text is written in the database | the alert rules |
| /billing/[id], /reports/[id], /handover have the old, smaller page head | a later look package |
| Homes of 12 roles have no "Remarks on this page": page keys are missing (known, P5-L4) | open there |

## Checks

```
pnpm test --maxWorkers=2 (all, once)   Test Files  3 failed | 285 passed (288)
                                       Tests       3 failed | 4539 passed (4542)
```
Two of the three pinned old words ("HR · HR", "not reviewed"): corrected, and `kpis/pages`, `tech/pages`, `decisions/page` pass when run again. The third, `lib/enums.test.ts`, misses the provider `brevo` in `database.ts`; it is not from this branch, and p5-design has the type already.

typecheck: no error. lint: 0 errors, 6 warnings (old). format:check: all files.

**Looked at again**: ads, Meta ads, tasks, alerts, cards, bars, websites, deals, a filter with a very long option and a grid with one, rendered with made-up data, the compiled CSS and the panel's own typeface in the headless browser at 1440, 1280 and 375, some by night: nothing wider than the page, and axe finds no touch target that is too small. With the two new rules taken out the same check reports both faults (1,024 px too wide; links of 16 and 17 px). It is not the running panel: the changed homes, brand pages, billing and reports were checked by tests only, and no e2e ran here.

New tests: the sign of a ROAS; the words of competitors; whose an alert is; one alert on a phone; one full stop; role with department; the word on deal messages; the order of a team. e2e: `look.spec.ts` (links), `f-brand-work.spec.ts` ("Employee").

At the merge: only `components/home/homes.test.tsx` was changed on p5-design (b132d9e9) too; one line here.

# Round 2

On 5733eea9, not committed. It answers these rows of "Found and left" above: weekly summary, ad tables at 1280, crumb, KPI decimals, times and names in alerts, the three old page heads.

## Built

| What | How | Where |
|---|---|---|
| KPI percentages without decimals | On the tile and in the tile's "Up from 71%"; also the KPI number in a person's review. Never rounded to what was not reached: 99.6 is 99, 0.4 is 1, 84.6 with a target of 85 is 84; for "at most" the other way round. If both numbers of "Up from" would look the same, the older one keeps its decimals. The KPI's window, its own page and exports are exact, as before | `wholePercent`, `tileText` in `kpis/_lib/model.ts` |
| Ad tables at 1280 | Amounts as ₹52.8K. Spent and cap that would look the same when short stand in full (₹59,980 / ₹60,000). On Meta and Google the account number stands under the brand's name between 601 and 1399 px, and is a column from 1400. Below 1400 px **every** table of the panel may have heads of two lines and has 7 instead of 10 px between columns | `formatRupeesShort`, `board.tsx`, `PlatformPage.tsx`, `globals.css` |
| Page path | "Brands / Bloom Skincare". `PageHead` hands its title over, so nothing is read for it. Only where the path said "Brand" or "Details": a code (KG-927) and a word of the address stay. The name comes with the page in the browser; until then the old word is there | `layout/page-name.tsx`, `nav.ts` |
| /billing/[id], /reports/[id], /handover | New page head, headings above white cards. On /handover "Everyone else" is called "People" when nobody is leaving | the three pages |
| Alert names | Window, bell, toast, Inbox and "my alerts": "Urban Threads: Task overdue: KG-927 · Review the brief". Nothing twice; if the names cannot be read, the alert has its own title. The bell asks once for each alert; the window makes up to two more small reads each time it opens | `alerts/subject-names.ts` |
| Times in alerts | "28 Dec 18:30" is shown as "28 Dec 6:30 pm". Only after a day or "cut-off", and in the bell only in messages about alerts, so what a person typed is not touched | `ruleText` in `format.ts` |

## Where the database writes times as "18:30"

- `alerts.at_text`, 20261223140000_08_alerts_engine.sql:287: 45 mentions in 20 migrations; this is the place to change if it is ever changed.
- 20261223175000_07_updates.sql:630 (daily update, "cut-off 18:30") and :666 (weekly summary).
- 20261225070000_06_triggers_client_issues.sql:301 (client issue, "answer it by").
- 20261226090500_32_handover.sql:152, 231, 237 (calls and interviews in the handover list). **Not an alert, so still shown as "18:30".**

Emails were not looked at: they do not go through these components.

## /updates/weekly, "Not due" beside an alert

Found by reading the code; not run on a database. The page is right about what it is told. The two ask about different people:
- the page (`weekly_summary_board`, 20261227031000_43_first_days.sql:66) asks who led the department **when the summary was due**, from the audit log (`work.lead_on`);
- the alert (`alerts.rule_weekly_summary_missing`, last in 20261227070000_44_user_answers.sql:120) asks who leads it **today**.

In the made-up company the leads were set on Mon 28 Dec at 13:32 and 13:58, after the summary was due at 11:00. So nobody led then ("Not due"), and today somebody does (alert). It is not only the made-up data: a Team Lead appointed after the due time gets an alert for a week that was not theirs. The rule should ask `work.lead_on` too. That needs a migration, so it was not done.

## Left

| What | For |
|---|---|
| `percentText` in `kpis/_lib/performance.ts` (:77 here) is `Math.round`: 99.6 becomes "100%". It should use `wholePercent` | p5-fix |
| The weekly summary rule, see above | the database, with a migration |
| "Last measured" in the targets tab (`targets-data.ts`) has decimals still: targets are set against it | a choice |
| Smaller than 1280: the ad tables were not measured between 376 and 1263 px | open |

## At the merge

p5-fix has changed the same four files: `board.tsx`, `PlatformPage.tsx`, `ads.test.tsx`, `docs/09-ui-ux-spec.md`. In the first two its cells (`gap`, `roasOf`) and these amounts stand close together; keep both. After it, measure the tables at 1280 again: its extra words can make a column wider. p5-routine and p5-ci share no changed file with this round.

## Checks

```
pnpm test --maxWorkers=2 (all, once)   Test Files  296 passed (296)
                                       Tests       4605 passed (4605)
```
After that run only `PlatformPage.tsx` (the number column is hidden fully) and `f15-client-reports.spec.ts` were changed; the ads tests were run again: 77 passed. typecheck: no error. lint: 0 errors, 6 warnings (old). format:check: all files.

**Looked at**, rendered from made-up test data with the compiled CSS and the panel's typeface, not in the running panel: ads and Meta at 1440, 1280 and 375 (before: 107 to 143 px too wide at 1280; now nothing scrolls, also at 1264, measured before the last small change); an invoice, a report and the handover at 1280 and 375. **By tests only:** the path, the alert window, the bell, the KPI tiles, Google Ads, other tables with the closer columns.

e2e: `f15-client-reports.spec.ts` looked for the status inside `<header>`, which the page no longer has; corrected. No e2e was run here. New tests: `subject-names.test.ts`, `page-name.test.tsx`, and cases for `ruleText`, `formatRupeesShort`, `wholePercent`, the path and `ofText`.
