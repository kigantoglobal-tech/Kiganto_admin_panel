# P5 go-live load, a rehearsal: build report

On eeed43fc (branch p5-golive, from p5-docs). Nothing committed, nothing remote, no local e2e, no `.env*`, no policy touched, the shared stack not used.

**Types:** `web/src/types/database.ts` needs no change: no table, no column, no public function, no signature is new.

**Migrations:** `20261227030000_18d_import_messages`, `20261227031000_43_first_days`. Shared functions are changed where they stand, each line looked for and counted. Rebuilt from nothing twice.

## What was done

A fictional company of 39 people, 25 brands, 22 contracts, 29 services, 19 signed scopes with 24 lines, 55 members, 5 holidays, 5 private records, 3 contacts, 2 deals, 8 invoices, 3 payments and 3 costs, first as people send it (`sent/`), then corrected by what the panel said, in the order of docs/12, each file by the person named there. Through the import function's own handler and parser (Node) and `import_start` and `import_rows`, on a database without the fictional people and marked `production`. The database is emptied inside the transaction; the row counts of all its tables were compared once with a database that never had the seed: the same, but for the audit log and the test domain.

The files are in `supabase/tests/imports/golive`, and the test that stays is `rehearsal.mjs` there: 46 checks, 20 to 25 seconds on this PC, one transaction that is rolled back, dates that move with the calendar. CI runs it after `supabase test db`.

## What broke, and what it does now

| # | Found | Now |
|---|---|---|
| 1 | **210 false alerts at go-live.** With the jobs switched on a week after the load, as docs/12 has it, "Daily update missing" came for 35 people and six days before anybody could open the panel, then every day for whoever had not signed in | A daily update and a weekly summary are owed from the day the person first signed in: alert, boards, home, KPIs |
| 2 | **20 "Monthly report not sent"** to the Business Head on the 5th, for a month of which the panel knew four days | First draft for the month in which the client's first loaded contract was there by the 15th |
| 3 | **Unpaid invoices nobody followed up.** Every loaded invoice came in as "not sent": listed to send again, and `invoice_unpaid` silent | One with its issue day was sent on that day. Six of eight are followed up from the first morning, the two paid ones are not |
| 4 | **A second upload doubled** contacts and deals (and every sheet without a key of its own), and brand members without a department | Refused by row; the check also says on which day the same file was loaded |
| 5 | **Taken without a word:** a phone number as 9.19E+11, "N/A" as a website or a place, "mohan at desithreads" as an email, Hindi that became question marks | Refused, each with what to do |
| 6 | A person with an address nobody may sign in with | Refused, with the addresses that can |
| 7 | One bad row of a Team Lead gave "no people row with this work_email" for everybody under them | The message names the row the manager stands in |
| 8 | Semicolons, tabs, an empty column at the end, names in capitals: the whole file refused | Taken |
| 9 | "Team Lead", "Social Media", "Anvi Naturals" refused | Taken as `team_lead`, `social_media`, `anvi-naturals` |

Messages made better: units, departments, sectors and services name the codes there are; "breaks the rule invoices_total_adds_up" is "the total must be the amount plus the GST" (every rule a sheet can break has words, and a test finds one without); "people.manager_id: ... (docs/04 §7)" says who can be a manager; "must be valid JSON" shows how to write it; "the date is not in the future" said the opposite of what it meant; the invoice alert names the year when it is another one. All messages as a person sees them: `golive/messages.txt`.

## The first days, alert by alert

Jobs on 8 days after the load, everybody but two signs in that morning, nobody does any work. First three nights, the first Monday, the 1st, the 5th and the 6th.

| Alert | How many | Judgement |
|---|---|---|
| `invoice_unpaid` | 6 | true, by number |
| `invoice_not_sent` | 17 on the 5th, for the next month | true: one for each active contract with a monthly fee. None for the month of the load |
| `brand_health_red` | 1 red at once, 3 amber after 14 days | true, as the file says |
| `deal_stuck` | 2 | true |
| `renewal_due` | 1 | true: that contract ends in 28 days |
| `setup_incomplete` | 37 on the third day | true, but a wave: everybody who has not done the get-started steps |
| `daily_update_missing` | 33 a working day | true here, because nobody wrote one; before: 35, and 210 at once on the first day |
| `weekly_summary_missing` | 5 on the first Monday | true for a week that began with the Team Lead in the panel; before: also the week before go-live |
| `client_report_not_sent` | 20 on the 5th of the second month | true: nobody sent them. Before also for the month before |

Planned deliverables: 22 lines in the month of the load (none for the paused client, none for the one that starts later), 23 in the month that one starts, each with its full number; in the month of the load only the days from the load on count, and nobody is behind. Invoices to send: none in the month of the load, 17 in the next. KPIs: no 0 without data. For later months the functions do not take a day ahead of now, so the load was moved 40 days back in a trial: nothing false there either. Homes of 14 people in 14 roles open. Only the Founder has no manager. All 37 who sign in are linked by their address, also when the file writes it in capitals.

## For the guide's author (docs/12, README, runbook). Lines as in p5-docs at 4ec4004d

| Where | What |
|---|---|
| docs/12:399, 404 | **Wrong.** "import that failed or waits" counts every first try for ever, so it is never 0. Better `status::text in ('validating', 'ready')`: a file that was checked and not applied |
| docs/12:360 | Missing: leave out the four people of part 9. The manager must be the Founder, the Business Head, a head or a Team Lead: **HR and Finance cannot be anybody's manager**, so their people go under the Business Head. Addresses must be of an allowed domain |
| docs/12:372 | Missing: an invoice with the day it was issued counts as sent on that day and is followed up. Leave that day empty for one the client does not have yet |
| docs/12:364 | "the panel does not compare names": it now asks about two brands with one name |
| docs/12:354 | Missing: at most 12 files in 10 minutes for each person, tries included; save as "CSV UTF-8"; dates as 2026-12-31; amounts without commas and ₹; phone numbers as text |
| docs/12:370, 371 | The Business Head can also load contacts and new deals (`brand_contacts.csv`, `opportunities.csv`); every deal comes in at the first stage |
| docs/12:388 | A holiday that was taken off the list is counted too: `and removed_at is null` |
| docs/12:460 | "Many alerts about old due dates are normal": now only unpaid invoices, red brands and deals that stand still |
| docs/12, part 13 | "Monday, 11:00, every department has one": not on the first Monday when people came in the middle of a week. "The 1st and the 5th, a draft for each client brand": not for the month before the load, nor for that month when the load was after the 15th. "Day one, noon": on day three everybody with open get-started steps gets an alert |
| README, Formats | Missing: capitals and spaces are taken in choices and codes; semicolons and tabs too; "N/A" is not; `performance_terms` looks like `{"rate": 10, "basis": "ad_spend_pct"}`; `rate_card` is in **paise**, the one amount that is |
| README, Payments | Missing: the same about invoices as docs/12:372 |

docs/02 (F10, F15, F25) has the changed rules; I changed that one myself.

## Questions for the user (TODO in docs/02)

1. Somebody who works here and never signs in has no "missing update"; IT sees them on Home. Is that right?
2. The first monthly report of an existing client is for the month in which it was loaded by the 15th. Right?
3. HR and Finance cannot be anybody's manager (docs/04 §7). The accounts assistant of the Finance Manager has to go under the Business Head. Shall that stay?

## Checks

| Check | Result |
|---|---|
| Rehearsal (`golive/rehearsal.mjs`) | 46 of 46, about 20 s |
| pgTAP in the private database: access, alerts, auth, delivery, handover, helpers, imports, kpis, notifications, rls, schema, seed, triggers | 163 files, 17,363 tests. Two files failed. `imports.test.sql`: its list of definer functions, extended on purpose (below), 97 of 97 since. `auth/session_check` 10: known gap of the stand-in database. Not run: calendar, integrations, search, threads |
| New: `imports/golive.test.sql` | 42 of 42 |
| Import function under Node | 45 of 45 (two new). `deno check` only in CI |
| Web | 3,629 tests, types, prettier |
| `scripts/` | 88 of 89. "DATA_SCHEMAS holds every schema" fails on eeed43fc already (`kiganto_environment`); p5-docs changed `backup-check.mjs` since |
| Four mutants (always owed, invoices not sent, doubles, reports) | each caught by both tests |

**Not proven here:** the CI step on the real local stack (the shared stack is the coordinator's), and `web/e2e/f-imports.spec.ts`, where one expected message changed. `ci.yml` will meet the rehearsal step of p5-docs at the same place: mine must stand **before** it, because that one empties the database; one `setup-node` is enough.

**For the security review:** two new SECURITY DEFINER functions, both read only. `private.import_row_there` answers yes or no about a whole row, for the Founder and the Business Head in the sheets only they load, and for Finance about invoices without a number; everybody else gets no. `private.sign_in_address_problem` tells any signed-in person which domains may sign in.

**Changed tests of others:** messages in the four import files and one of access/04; five KPI files say that their people had signed in long ago, because nothing is owed before that.

**One slip:** I rebuilt the private database once with 2.2 GB free, under the limit of 2.5; since then a script measures first and waits.

# Round 2: the points of the review

On 98e0f399. Both migrations changed where they stand, no new one. **Types: no change** (`database.ts` still lists `file_sha256`; only the right to read it is gone). This part replaces what is said above about `private.import_row_there`: it no longer exists.

| # | Done |
|---|---|
| G-1 | As the reviewer tried it. Tested with a contract typed and one loaded on the 20th, in the go-live month and in a later one |
| G-2 | The question is asked after the row was written, by a trigger (`private.import_twice`) on the 19 tables without a key, inside that row's savepoint. It compares what is stored, so a guard that sorts, trims or cuts cannot reopen it. A test loads **40 of the 41 sheets twice**, QC lists, KPI targets, creators and SEO sheets among them: no row comes in twice. The 41st is payments, which ask. README through `spec/spec.py` |
| G-3 | The ten error values by name. `#1042`, `#DIWALI` and `#SALE!` are taken |
| G-4 | Archived, lost, cancelled and void records do not count. An empty cell must be empty there too, so a contact with only a name is taken, and the check says that there is another one of that name. The member question is only for rows without `to_date` |
| G-5 | `tasks.csv` and `requisitions.csv` load for the Founder and the Business Head, with the uploader as `assigned_by` or `requested_by`. The policies decide as before: the Portal Admin, who may send every sheet, is still refused. Loading tasks sends no message |
| G-6 | Nobody signed in reads `imports.file_sha256`. It was also in the **audit log**, which the review did not name; it is masked there now. Two definer functions compare it. For `people_private` only the uploader hears "loaded already". Rows of the audit log from before keep the hash: staging only, production has none |
| G-7 | The day is recorded (audit log), so a week is judged by who led when it was due (`work.lead_on`). Weeks without any lead say "Not due", as at go-live. The KPI was run with a replaced lead: it counts the same misses for the former one, before and after |

**Found on the way**
- The new note about two contacts with one name, and the one about two brands from round 1, compared every pair: 1,000 contacts of one client took 28 s, and 2,000 brought the test database down. Each name is now worked out once: 3.7 s and 8.3 s, on a PC that was busy.
- "qc_templates: a checklist is for ..." and other messages that begin with the name of the table lose it.

**Pins of others that changed, each on purpose:** the hidden columns (46), the masked columns and the column matrix of `imports`, the list of record tables that hide a column, the Portal Admin's audit tables, the definer list of the import and the triggers of `brand_members`. `work_updates` now says that its Team Lead had led for years, because the seed names the lead only at the moment it runs. For the same reason weeks from before the seed say "Not due" on a seeded database.

| Check | Result |
|---|---|
| `imports/golive.test.sql` | 74 of 74 (32 new) |
| Rehearsal | 46 of 46 |
| pgTAP: imports, kpis, alerts, calendar, rls, triggers, access, schema, notifications | 140 files, 16,384 tests. Four files failed on the pins above and pass since |
| pgTAP: auth, delivery, handover, helpers, integrations, search, seed, threads (and two again) | 48 files, 2,041 tests; only `auth/session_check` 10, the known gap |
| Mutants: G-1, G-2 | both caught |
| Import function under Node, `scripts/`, spec | 45, 102, regenerated |
| Web | no change; the tests of imports and updates, 221 |
