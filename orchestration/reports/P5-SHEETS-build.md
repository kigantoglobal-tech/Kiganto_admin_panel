# P5-SHEETS build: Google Sheets connected live (Q-49, F28)

Branch p5-sheets, 28 December 2026, with p5-design (b132d9e9) merged in.

## Design

1. A connected file has any number of tabs; a tab holds one of 40 kinds: 39 of the 41 import templates and blockers. The kinds stand in `spec/spec.py` (`sheet_kinds`); no kind has code of its own beyond the people's roles and the keys below.
2. The checks are the import's own functions (`import_columns`, `import_cell`, `import_ref`, `import_row_problems`), so a sheet and a file follow the same rules.
3. Speed: Google's notice (`files.watch`, a new one each day) has the file read at once; every file is also read every minute, and every 12 seconds while somebody writes. The panel relies on the reading, the notice makes it quicker. An Apps Script was not taken: somebody would have to paste and allow one in every sheet.
4. A row gets its hidden id before it is saved. Only cells that changed since both sides last agreed are written.
5. The same cell changed on both sides: the panel's value stays and the row says so. The panel's changes go back; our own writing is not read as a change.
6. Every record is written as the person the tab acts for (role and claims of their session), under row security, guards, history and messages of the panel. Only that person can press Take over.
7. A row deleted in the sheet is marked; the record stays (G-02). A row that names something not there yet waits and is tried again.
8. A tab stops with a reason: heading gone or twice, a column for secrets, person left or other role, shared too widely, more than 5,000 rows.
9. The first take-over is quiet (requests that wait for a decision, and alerts, still go). Rows that waited in it stay part of it while unchanged.
10. States: `panel_state` in the sheet, the page `/admin/google-sheets`, `sync_runs`, two alert rules.

## Files

- `supabase/migrations/20261229000000_52_sheets.sql`, `20261229022000_52_sheets_live.sql` (sorts after p5-live)
- `supabase/functions/sync-sheets/`, `supabase/functions/sheets-webhook/`
- `web/src/app/(app)/admin/google-sheets/`, `web/e2e/f28-google-sheets.spec.ts`
- `supabase/tests/sheets/01_live.test.sql`, `02_all_kinds.test.sql`
- `templates/sheets/` and `spec/sheet_kinds.*` (generated), docs 02, 04, 08, 11, 12, `docs/training/google-sheets.md`

Shared functions changed in place (each stops the migration when its line is not found): `private.import_nk`, `import_ref`, `import_ref_missing` (a task by key, a website by domain, a social account by handle; for files too), `private.work_client_issue_assigned` (a file load no longer tells issue owners one by one), `threads.notify` (silent while `kiganto.quiet` is on), `audit.log_row_change`, `excluded_tables`, `ignored_columns`, `secret_columns`, `alerts.rule_tables`, `alerts.knows_already`. The CSV import leaves out `panel_state` and `panel_id`.

## Decisions taken, for the user to confirm

- **Daily updates:** the first build took them from a sheet. The user decided against it (28 December 2026), so the kind is taken out again, and `sheet_rows_take` refuses a tab whose kind is not in the list. The pin in `threads/08_claims` went from 29 settings in that function to 20.
- **Roles** are not given or changed through a live sheet of people.
- **Whoever wrote an issue into a sheet:** the person the tab acts for is told too, because somebody else typed it.

## Optional columns added to the templates (the plain CSV headings keep working)

See `templates/sheets/README.md`: `client_issues` status, responded_at, resolved_at; `tasks` status, deliverable_url, blocked_reason, blocked_needed_from, cancelled_reason (and `key`, filled by the panel); `calls` status, held_at, decisions, next_action, next_follow_up_at; `opportunities` stage, next_action, next_action_due_on, follow_up_on, lost_reason; and `proposals`, `projects`, `milestones`, `seo_keywords`, `studio_items`, `requisitions`, `content_items`.

## After the first report (28 December 2026)

Not committed, on p5-design 1fd986d7. What stands above holds unless it is changed here.

**Workbooks.** `templates/sheets/Kiganto-{setup,sales,money,daily,private}.xlsx`, with Guide, Headings, notes, colours and lists. All words come from `spec/sheet_words.py`. Whoever can open a Google file reads every tab in it, so the split follows docs/04 §3 and §6. Where that differs from the first proposal:

| Kind | File | Why |
| --- | --- | --- |
| proposals | money | §6 keeps the fees from Sales Operations, who read the other deal tabs |
| creators, requisitions, brand_contacts, kpi_targets | setup | not everybody in the team reads them; the Guide says to make a copy with one tab for HR, Talent or the influencer team |
| ad_accounts | setup | it has budget columns, and the file of the team has no money at all |
| sows, sow_items | money | they show no fee, but whoever edits the file would change an agreed scope with the rights of the person of the tab |
| projects | daily without `value_inr`, money with it | known by client and name, so it is one project in both |

Rows are not split by a file: a colleague who opens the daily file reads all its clients. The Guide and docs/12 say: one copy for each branch or team.

**Review (P5-SHEETS-review.md).** Every finding was looked at and is changed; the tests are in `supabase/tests/sheets/03_review.test.sql` and `sync-sheets/handler.test.ts`.

| | What it does now |
| --- | --- |
| S-1 | a row without its id is found by its cells; contradicting rows are held in both directions; money that looks the same is asked about on the page; our columns are not protected |
| S-2 | a lock for each tab, a turn for each file that every step renews; a run that lost it writes nothing |
| S-3 | leading roles, HR, Finance and Portal Admin only when the page named each and exactly these were confirmed |
| S-4 | no sign-in address changes; delegations and sign-in domains are no kinds of a live sheet, their CSV import stays |
| S-5 | gone with daily updates. None of the 40 kinds holds a text that belongs to its author; submitting a task for somebody is allowed to the same people in the panel |
| S-6, S-8, S-9 | secrets are found more widely and nothing of them is kept |
| S-7, S-10 | a tab that refuses writing (`write_refused`) or a limit holds up no other |
| S-11, S-12, S-13 | "Loading…" waits; the whole company may not write people, contracts or money; the headings are read again just before writing |
| S-14 | known limit, in docs/08 and the training page |
| L-1 | a first take-over of more than 50 rows counts as loading. A smaller one does not: it would have held back every live alert |
| B-2 | `20261229023000_53_email_address_check.sql`: an event counts only for the address the person has now |

**Leads and managers** (decided afterwards). Who leads a team or branch, and who somebody reports to, is filled only by the first take-over of the Founder or the Business Head, listed on the page and confirmed; afterwards only in the panel, and the row says so. Somebody new still comes in with their manager, because a person cannot be added without one. Tests: the end of `sheets/03_review`.

**Second look (P5-SHEETS-review-2.md), 29 December 2026.**

| | What it does now |
| --- | --- |
| N-1 | with money, a new row about the same invoice, client, deal, contract or scope as a row that disappeared (60 days, any file) waits for yes or no on the page, and so does a line in which nearly everything was typed over at once; typing on does not answer it. Other kinds too, for a day, when nearly all of the row is the same |
| N-2 | held until its own cells are back or its id is gone; looked for once over the whole reading (`sheet_rows_here`), also when edited since |
| N-3 | a tab with `value_inr` stops where the team or somebody else could read it (`sheet_apart_wrong`); nothing is taken or written |
| N-4 | a file of the team lists clients only for a Team Lead, Account Manager, sales executive or employee, and only theirs; other files only while Google says who can open them and nobody may read less. People stay listed by work address: everybody reads those in the panel |
| N-5 | only the rows that take part are held, and rows in which nearly everything changed while others contradict each other |
| N-6 | `brands`, `brand_members`, `brand_links`, `ad_accounts` and `task_templates` have readers now, so the warning covers the setup file |
| N-7, N-8, N-9 | 0.75 is 18:00; "client / website" where two clients have the same one; an emptied row loses its id and its state |

*Before and after.* The new cases of `sheets/03_review` were run on the version before (27a7fb47): N-1 to N-4 and N-6 to N-8 fail there, N-9 and a second record show in the random test. N-5 is the reviewer's proof alone; my case did not show it there.

*Random test* `supabase/tests/sheets/fuzz/fuzz.mjs`: cut, paste, sort, edit, undo, delete, copy, with the real function and database and the made-up Google. Final code: 60 seeds of 24 steps, 61 of 80 steps, 19 with 150 rows; each for payments and tasks; none failed. In CI 12 seeds, 53 seconds here. It and a tab of 5,000 rows found faults that no case of ours had, all fixed:

- in a tab with more than 50 rows, rows that were moved and edited were not held, because common cells were not counted;
- a "no, another one" stayed with the line and counted for other cells that were sorted into it later;
- a question was forgotten when one more cell was edited, or the row was cut again; rows edited while held made second records once their ids were emptied;
- a row that got its id back kept the words of another one in the last column;
- looking for the lost row took up to half a minute for one call in a tab of 150 rows, and 5,000 rows sorted without ids 13 seconds. Now under a second each.

*What nobody can tell*, and what the panel does then: a task line that is typed over completely between two looks is a change of that task; of two lines with the same cells either one may have the record; when a row is copied with its id and the first one is deleted or loses its id before the next look, the copy is the row. In each case the panel says what the sheet says.

*Known:* a new payment is asked about once for every row of the same invoice that disappeared, one question after the other.

Results on the merged tree (p5-design 4b0aadbd), fresh database: 17 affected files, 3,966 tests, all pass, `threads/01_shape` with `sheet_lists` among them. Functions: sync-sheets 24, sheets-webhook 3, import 46. Web: the page and enums 34/34, typecheck, lint, format clean. Not run: the whole suites, the browser tests, Deno, Google.

New for `database.ts`: `sheet_rows.not_same`, and `sheet_rows_here` has two more arguments.

**Third look (P5-SHEETS-review-3.md), 29 December 2026.** Everything in the database is in one new migration, `20261229040000_54_sheets_third_look.sql`; no file before it was changed. It first looks whether the functions it replaces are the ones of `20261229000000_52_sheets`, and stops if not.

| | What it does now |
| --- | --- |
| T-1 | `sheet_row_answer(row, question, record)`: the answer names the question that was on the page (its choices and what the row said) and one of its records. Else "The question has changed since. Look at it again." |
| T-2, T-8 | after every writing the tab is read once more; the last column is said again when it is not that of the row's state |
| T-3 | rows that left the sheet are only counted (`sheet_counts`), and the questions are read on their own (`sheet_questions`, 100 at a time) |
| T-4 | a tab with the ids of another connected tab is not started and says of which it is a copy. When the first one was taken off, the copy goes on with its rows and records. A payment with the reference of another one is asked about, whatever its amount |
| T-5 | a line without an id gets back only the id of a row that has a record, or that nobody answered about |
| T-6 | one question for a new row, with the likeliest 25 records, and "none of them" |
| T-7 | the table is counted when it has doubled; a call takes 100 rows and stops after 2.5 seconds; a row that waits for an answer is not sent again before it comes or a missing row is back |
| T-9 | the page shows what the row says now and what the panel has now. The text in the sheet and on the row has no amounts any more, because the Portal Admin reads it too |
| T-10 | said in the Guide of `Kiganto-daily.xlsx` and on the page |

*Before and after.* T-5: seed 80022 fails with the reviewer's own words when only that fix is taken out, and passes with it. T-2: the random test fails within three seeds when that fix is taken out. For the others the "before" is what the review printed: the calls have other arguments now, so its cases do not run on both versions. T-3 is tested on the page, not with 5,000 real rows on it.

*Random test:* the panel changes amounts and priorities, somebody puts the old value back, the file is copied beside the first one and instead of it. `--plain` plays only what is done in the sheet, so that seed 80022 stays the same story; it is a fixed case in CI. Final code: 100 seeds of 40 steps, the 60 of the review with 70 steps, and 6 with 150 rows; each for payments and tasks; none failed. The CI step took 49 seconds here. The new steps found these, all fixed:

- a line that had just been copied, or that was held itself, was pasted over another one before anybody looked: the other record got its text;
- how much an amount tells was counted over rows that had left the sheet too, so an old copy with the same amount let a moved row pass;
- a task that lost its id and got both a longer title and another day was saved twice. A text that only got some words more counts as the same now;
- an answer "the same" stayed on a row after its question was gone.

*5,000 payments in one tab:* first load 25 seconds, slowest call 3.5 of 8; 1,500 taken out and 60 new ones: 1 second, all 60 asked, none sent again. Without the counting the load took 49.

Results on a fresh database with 209 migrations: 15 affected files, 3,802 tests, all pass (`sheets/03_review` 181). sync-sheets 26, the page 20, typecheck, lint, format clean. Not run: the whole suites, the browser tests, Deno, Google.

New for `database.ts`: `sheet_rows.choices`, `sheet_row_answer` with other arguments, `sheet_questions`, `sheet_counts`, `sheet_is_copy`. **Install the migration before or together with the function and the page**: they call the new functions.

**Fourth look (P5-SHEETS-review-4.md), 29 December 2026.** Everything in the database is in one new migration, `20261229050000_55_sheets_fourth_look.sql`; no file before it was changed. It first looks whether the functions it replaces are the ones that are installed, and stops if not.

| | What it does now |
| --- | --- |
| V-1 | A question is shown and answered only while its tab runs and its person has the role of the take-over, and only with the records that whoever asks may see at that moment. `private.sheet_visible` asks the tables with the rights of the caller, so row security answers and there is no second copy of its rules. A record out of sight: the row says so without naming it, and the Founder or the Business Head can say that it is another one. If they say it is this one, nothing is taken, and the row says that the line should go. Rows of an old tab go over only to a tab of the same person |
| V-2 | "This one", said of a record that another line has by now, is asked again and names that line. It stands until somebody says otherwise, also when the line is changed |
| V-3 | Money that another connected sheet has too (same invoice, client, deal, contract or scope, and at least half of the other cells the same) is asked about |
| V-4 | `sheet_rows.held_text` keeps what is typed into a held line; `sheet_rows_here` compares with it like with everything else that stood in the sheet |
| V-5 | What stood in every line is noted just before each look. A line that says "Saved" must still say it, except in a cell that the panel changed itself |

*Every function, looked at for the three holes (another role or a tab that does not run; a record out of sight; rows of somebody else's old tab):*

| Function | Result |
| --- | --- |
| `sheet_questions`, `sheet_row_answer` | had the first two; repaired |
| `sheet_rows_here` | had the third; repaired |
| `sheet_rows_take` | offered records out of sight, and refused for good a line that said the same as one; repaired. A row whose own record went out of sight said "may not change this"; it now says that nothing is taken or written. Role: right before (it does not run) |
| `sheet_rows` itself (row security) | a person with another role still read the rows of their old tab, without cells; closed until the tab is taken over again |
| `sheet_lists` | gave the lists for the old role until the tab was stopped; repaired |
| `sheet_is_copy` | named the file and the tab of somebody else to whoever had one of its ids; it now says "a sheet of somebody else" |
| `sheet_outbox` (the text written back) | right before: it does not run for another role, asks with the rights of the person which records they see, and leaves out columns their role may not read |
| `sheet_written` | right: notes only what `sheet_outbox` gave out |
| `sheet_rows_match` | right: only rows of this tab, gives back an id and no text |
| `private.sheet_before` | compares money across tabs, also of other people; what it finds is shown and taken only through the look at rights above |
| `sheet_tab_begin`, `sheet_tab_checked`, `sheet_tab_done`, `sheet_listed`, `sheet_hold`, `sheet_file_done`, `sheet_looked`, `sheet_watched`, `sheet_run_note`, `sheet_claim` | right: only for the run; they give out no record. `sheet_claim` stops a tab whose person has another role |
| `sheet_tab_set`, `sheet_tab_start`, `sheet_tab_stop`, `sheet_connect`, `sheet_prepare`, `sheet_disconnect`, `sheet_look_now`, `sheet_touched` | right: they show no record. When another person is chosen for a tab, its rows stay with it, and that person's own rights count from then on |
| `sheet_counts` | right: counts, by the row security of `sheet_rows` |
| `sheet_kinds`, `sheets_key`, `sheets_address` | no rows |

*Not looked at:* names behind a reference (a brand or a person in a cell of a record that is visible) are shown as before, without asking whether the person may open that brand or person.

*One more, found on the way:* just after the panel wrote into a row, the function did not know which of two lines with the same id was there first, and a copy above it took the record. It now asks the database, which knows the words (`handler.ts`).

*Before and after.* The first form of `sheets/04_rights` ran on the code before the change: the questions of a person with another role, the secret title shown to the Team Lead, the rows of the Founder's old tab taken over, 600 + 610 and 500 + 550 all came out as the review says. (The role in that run had not really changed yet, a fault of the test, so for V-1a only "the question was shown" was seen.) V-4: with only that fix taken out, seed 940009 fails with the words of the review. V-5: with an amount left out on purpose, 17 seeds: the old test noticed none, the new one all 7 in which an amount was lost.

*941005* is excused by the test: a line was copied with its id, and before any look the whole file was copied and connected instead of the first one. Two lines with one id, and nothing says which was there first.

*Results.* Fresh database with 210 migrations, 101 files that touch sheets, rights or `security definer`: 9,568 tests. Two files failed at first: `threads/08_claims` counts the role switches in `sheet_rows_take` (24 now, all for the transaction only; number raised, passes), and `auth/session_check` #10, a known gap of the private database. `sheets/04_rights` 48. sync-sheets 27 (Node shim), the page 21, typecheck, lint and format of the page clean. Random test: 196 seeds (100 and 13 with 40 steps, 40 with 60, 40 with 50, 3 with 150 rows), each for payments and tasks, none failed; the CI step 56 seconds here. Upgrade: a database with the first 208 files and committed records, an open question, an answer and a held line; 040000 and 050000 on top; all go on as they should. 050000 without 040000 refuses.

*5,000 payments:* load 32 to 35 seconds (25 before; the look at rights and at other sheets costs that), slowest call 1.1 of 8. A copy without ids and with 1,000 changed amounts: 1,000 questions, nothing saved. 60 questions with 8 records each: 0.25 seconds.

Not run: the whole suites, the browser tests, Deno, Google. New for `database.ts`: `sheet_rows.held_text`, and `hidden` in `sheet_questions`. No workbook and no heading changed. Install the migration before the function and the page.

**Fifth look (P5-SHEETS-review-5.md), 30 December 2026.** Everything in the database is in one new migration, `20261229060000_56_sheets_fifth_look.sql`; no file before it was changed. It first looks whether the functions it replaces are the ones that are installed. New in the function: `sync-sheets/land.ts`, through which every cell goes that is written by the number of its line.

| | What it does now |
| --- | --- |
| W-1 | Before a writing the database is told what is on its way and what every line said in those columns (`sheet_writing`; a table in `private`, in no history, emptied afterwards). Google answers the same writing with the lines as they stand then. If a cell is not where it belongs, the tab is read again: a line that has a value of ours, neither had it before nor was to get it, gets back what it said, until a reading finds none. What somebody typed since stays. The value stays owed, the words in the last column are said again where the row stands. A run that breaks off leaves the note, and the next one does the same before it takes anything. It holds for values, ids, the last column, cells filled in a new line, and a column inserted at that moment |
| W-2 | The whole tab is read again before a writing, and only a line that still says what it said gets anything. A line of which nothing needed is left counts as gone. When the cells are cut in the very moment of the writing, our value is taken out of the empty line again |
| W-3 | Tab and hidden id together say whose line it was. In a copy or a moved line the correction counts, for invoices too, which are known by their number without a question. The same line in two sheets that both run, with different values: it waits until one is taken out |
| W-4 | A line with the hidden id of a row that is gone, or whose tab was taken off, is asked about, whoever had that tab |
| W-5 | "Said to be this one" stays noted while the record is free |
| W-6 | What a record points to and the person of the tab may not open (row security answers) is not written into their sheet; the row says that the panel has another one |
| W-7, W-8 | A record cancelled since is called that. The page says "What differs is changed in it" only where that is so |
| W-9 | One call for all lines copied with their ids |
| W-10 | The random test keeps what the panel changed until the sheet has shown it, and lets the panel and a person change the same cell. With `--busy` people and the panel work before every request and at the moment of writing; with `--broken` lines move in more than half of the writings of values, and answers of Google are lost |

*Found besides, by the random test:*

- What the panel owed a line was forgotten when the line was gone for a while: the panel said one value, the sheet another, both "Saved". It is kept now.
- A change of the panel that was found while another cell was taken, and did not reach the sheet, lost against a value typed later. The panel's stays until the sheet has shown it.

*Before and after.* On the installed function and database the reviewer's probes gave what the review says: 300 in one payment and 3,000 in another, 300 and 3,000 for one payment, 900 and 950 instead of 905 and 955, invoice 2,000 instead of 2,500, the client's short name, 600 + 610. Now none of it.

*Random test, everything at the same moment.* The way there: the first version put a stray cell right with Google's answer alone. The random test found cases in which the putting right went astray itself, or the answer was lost, so the function was written anew around the note of what every line said. With the final code: 60 seeds with `--busy --broken` (2,283 acts of people, 1,000 changes of the panel, 466 broken runs) and 20 with `--busy`, each for payments and tasks: 79 pass, 803003 does not. There a line was changed, then copied with its id and the copy changed too, then all was sorted, before anybody looked: two lines with one id, both different from what the panel knew. The upper one takes the record and the other one is asked about; the test calls that an exchange. The reviewer's seeds 779001 to 779012, 773001 to 773024 and 774001 to 774007 pass (774008 to 774060 with earlier versions of this round). Two rounds of 130 and 100 seeds before had six failures: five were the test's own (a step that puts back a whole line, and copies whose records stand the other way round), and one of the function (what was typed while a second writing went astray was lost), which is repaired and has a test.

*Faults put in, one at a time:* the older value of the sheet wins (f4): 6 of 6 seeds, before 0 of 8. Nothing put right after a stray cell: 6 of 6. A broken run not looked at by the next one: 5 of 6. The note of a change that did not reach the sheet left out: two tests of `sheets/05_moments`.

*Order of installing.* The function that is installed now works with the new database (8 random seeds), the new function with the installed database too, as far as it goes: PostgREST does not know `sheet_writing`, and it goes on without the note (6 random seeds with that answer played; the answer itself was not tried). Database, then function, then page.

*Update.* A database with 210 files, committed rows, a question, an answer that was not taken yet and a held line; 060000 on top: every row of `sheet_rows` and `tasks` the same, everything goes on. A second time it refuses.

*Speed.* 5,000 payments taken over: 47 seconds here (the review: 38), slowest call 1.3 of 8. 300 lines copied with their ids: 7.6 seconds, 2 calls of `sheet_rows_match` (before 51 for 50, and no end for 300).

*Tests.* Fresh database with 211 files: 98 files (all that look at functions, rights or tables of the catalogue, the sheet tests, `schema/00` and `03`, `threads/08_claims`), 12,916 tests, all pass; `sheets/05_moments` (43) is new. In `sheets/04_rights` the made-up ids of two parts got names of their own: they were the same in two sheets, and that means something now. `threads/08_claims` counts 26 role switches in `sheet_rows_take` (24 before): one pair more, to ask as the person whether they may open what a record points to, for the transaction only. sync-sheets 42 (27 before; Node, not Deno), the page 22, typecheck, lint and format of the page clean. The CI step of the random test: 116 seconds here (56 before).

*Not run:* the whole suites, a build, the browser, Deno, Google. That Google answers a writing with the lines as they stand then is from its reference, not seen; if it says nothing, the tab is read again.

New for `database.ts`: the function `sheet_writing`. The choices of `sheet_questions` have three more words (`near`, `said`, `cancelled`) inside their json. No workbook and no heading changed.

Known and left: when cells were moved without their id several times and changed before anybody looked, a task's record can go on with another line while the first gets a new one (seed 797032, once). Every line is saved right; the history and messages stay with the record.

**Sixth look (P5-SHEETS-review-6.md), 30 December 2026.** One new migration, `20261229070000_57_sheets_sixth_look.sql` (three functions, two columns in the private table of notes); no file before it was changed.

| | What it does now |
| --- | --- |
| X-1 | The two columns of the panel are laid out before a broken run is put right. The six cases of `stuck.mjs` go on. Whatever the reason: when no look gets as far as the rows for more than 5 minutes, the tab says so on the page, with what to check (`stopped_for`, which the page shows already; the tab stays live). The next look that gets through takes the words away |
| X-2 | All ids that went astray are put right in one writing: 40 new lines, one writing and two readings more |
| X-3 | Our value stands in its line, and the other cells are not those of the last reading. If the line says what another line of the sheet said, it gets what that one said. If two or more other cells are different, our value is taken out and the row asks. One other cell is a correction: both count, no second writing. So a payment typed over the line in that moment that differs from the old one in only one cell besides the amount is not told from a corrected date (docs/08, limit 1) |
| X-4 | A note counts for a day. docs/08 says how long the limit holds. Not said in the line: at that moment the panel does not know whether it was a person |
| X-5 | Only the headings we know are compared, for a new tab too, and a change in another column is no change of the row. A line with only a note in a column of one's own is not an empty one: it keeps its id |
| X-6 | docs/08, limit 6 |
| X-7 | Taking a file off empties the note. Stopping a tab keeps it, on purpose: started again, a value that landed in a wrong line would else count as typed. The same can happen, much more rarely, when a file is taken off and connected again (docs/08, limit 4) |

*Found besides, by the random test:* when the answer of a writing was lost and the value stood in its right line, the next look read it as a change of a person, and could hold the line. The database is told now that it arrived. Old, not from this round.

*Each repair taken out:* X-1, X-2, X-3 (both ways: never and always taken out), X-5 one test of `handler.test.ts` each; the message, X-4 and X-7 four tests of `sheets/05_moments`.

*docs/12 part 11:* a step for the two switches, read off the code. `LIVE_CALLS` is read by dispatch, digest and daily-client-report (they need `APP_URL` with https and the keys for email or push, WhatsApp its token in Vault), sync-calendar (its own two secrets), sync-meta, sync-google-ads, sync-seo and sync-social (their keys in Vault), lead-intake (its token) and sync-sheets. Saving a meeting asks sync-calendar without any job; all the others are called by jobs. `kiganto-sheets-live` needs no other job. The step also says to delete `LIVE_CALLS` before all jobs are switched on, or the messages that have piled up go out.

*Tests.* Fresh database with 212 files: 13 files, 3,762 tests, all pass (`sheets/05_moments` 55, 12 of them new). sync-sheets 48 (42 before; Node, not Deno), its types checked. The page was not changed. Random test with the final code, each seed for payments and tasks: 872001 to 872030 and 870025 to 870030 with `--busy --broken`, 860046, 779001 to 779006, and the seeds of the CI step but two: 61, none failed. 870001 to 870024 pass too, a moment earlier. Of the first run of 870001 to 870030 two had failed, in the version before this round as well: 870005 was a fault of the test (somebody changed one cell of a line in which a stray value stood), 870007 the fault named above. The update on a database with 211 files, rows and a note on its way: every row and the note the same, a second start refuses. The function of the round before works with the new database (5 seeds).

*Not run:* the whole suites, the page, the browser, Deno, Google. Nothing new for `database.ts`. No workbook and no heading changed.

**Results after the first review**

```
fresh database, 205 migrations, affected files: schema/00 2955, schema/03 44, sheets 133 + 53 + 106, delivery/10 61, imports 102 + 108 + 44,
  triggers/t07 10, threads/08 15, alerts/03 13, alerts/15 55, rls/45 93, rls/90 59: all pass
functions (Node shim): sync-sheets 24/24, sheets-webhook 3/3, import 46/46; strict tsc clean
web: the page 20/20, typecheck, lint and format clean
mutants 4 of 4 caught (moved cells written, lost turn goes on, money guessed, roles not confirmed)
two database sessions with the same row at the same moment: one record
the headings of Kiganto-daily.xlsx, the function and the real test database with the made-up Google: paste, check, take over, a typed issue and its
  alert, cut and paste, a sort without the hidden column
the five workbooks open in Excel, with notes, colours and lists
```

The reviewer's cases were not run again on the old code: the "before" is what the review printed. **Not run:** the whole pgTAP and web suites, the browser tests, Deno, Google itself. Whether Google keeps notes, colours and lists of an uploaded workbook has to be seen once; if not, the panel sets them again on the headings at the take-over.

**For the coordinator:** `database.ts` again (new: `sheet_files.run_id, share_note, share_warning`; `sheet_tabs.leaders, lists_hash`; `sheet_rows.held, same_as, answer, from_start`; `sheet_kinds()` with `book, readers, apart`; changed arguments of the `sheet_*` functions).

## Results of the first build (before the changes above)

All on the final tree, with p5-design (b132d9e9) in it.

```
kdb summary: files=222 tests=19945 failed_files=3          (every file, fresh database)
  auth/session_check #10            known gap of the stand-in
  alerts/15_live #2                 not from this branch, see below
  delivery/08_job_time_limit #2     not from this branch, see below
sheets/01_live 117/117, sheets/02_all_kinds 56/56
functions (Node shim; Deno runs in CI): sync-sheets 17/17, sheets-webhook 3/3, import handler and templates 41/41; strict tsc clean
web: typecheck and format clean, lint 0 errors (6 warnings, none in files of this branch)
pnpm test: 4581 of 4585 passed. Three of the four failures were mine and are fixed; the files they are in and those of the
  page were run again (86/86), not the whole suite. The fourth is lib/enums.test.ts: database.ts has to be made again.
```

**Mutants (4 of 4 caught):** the sheet overwrites the panel's newer value; writing without the person's role; anybody's daily update; anybody presses Take over.

**The function against the real test database, with a made-up Google:**
- paste the link, look, choose, check, take over, somebody types an issue of low severity: alert `client_issue_raised` open; the owner, the Business Head and the Founder told; the audit log says `Google Sheet "Client work", tab client_issues`;
- sorting, a copied row, a change in the panel going back, nothing to do afterwards;
- a fictional company (the go-live files): 238 rows in 14 tabs, the tabs in the wrong order, all saved in one run; the next runs changed nothing. The first four people were entered before, as docs/12 part 9 says;
- 200 client issues: 2.0 seconds in the database.

That company load found a fault that is fixed: rows that had to wait during the take-over were saved later like live changes (messages sent, leading roles refused).

**Two failures between branches on p5-design (not changed here):**
- `alerts/15_live` #2: `client_report_not_sent` and `integration_stale` read `client_report_deliveries` and `notifications` since p5-brevo; `alerts.rule_tables` or `rule_tables_by_time` of p5-live needs lines for them;
- `delivery/08_job_time_limit` #2: the jobs `kiganto-live` and `kiganto-job-history` of p5-live lack the time limit that p5-glue asks of every job.

**Not run:** the browser test (`f28-google-sheets.spec.ts` is written, typed and linted; GitHub runs it), Deno, any call to Google.

## Left

1. `web/src/types/database.ts` made again (coordinator); until then the page reads its tables through `untyped()`.
2. The two failures above.
3. The user's Google set-up (docs/12 part 11) and a trial with a real sheet on staging.
4. A sheet of 5,000 rows was tried with the function alone, not with the database. At 200 rows in 2 seconds the first take-over needs about a minute, over two runs.
5. An independent review: this work writes records in the name of a person (`sheet_rows_take`), which the role pins of P1-T07 now allow for exactly two functions.

## Cannot be proven without the user's Google account

Google was played by `sync-sheets/fixtures.ts`, written after the public reference; nothing was recorded. Open: how soon a notice comes for a cell edit; whether Google accepts a `supabase.co` address for notices (if not, reading every minute stays); whether an Editor sees who a file is shared with, on which `people_private` and `people_costs` depend; the real limits; the look of the state column.
