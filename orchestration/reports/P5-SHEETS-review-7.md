**PASS.** X-1 to X-5 and X-7 are repaired, X-6 is named in `docs/08`. Nothing major is open. Five small things are left; two of them (Y-4, Y-5) cost one line each and should go in now.

# P5 review, seventh look: Google Sheets

Independent review, 30 December 2026, b0dfa53b against 4d36c57c. No code was changed. Private databases, made-up data, a made-up Google.

## 1. The findings of the sixth look

| # | Repaired? | Evidence |
|---|---|---|
| X-1 | **Yes** | All six cases of `stuck.mjs` go on, and `stuck2.mjs` too. My own: both columns gone and a line inserted; a stray value in another line and both columns gone; the heading renamed; a column inserted in front; two crashes between laying out and recovering; a crash after the recovery. Every time the panel had the right amounts and the tab went on |
| X-2 | **Yes** | 300 new lines and one inserted above: 7 readings (356 before), 6 writings, saved at the second look. Seed 860046 passes |
| X-3 | **Yes**, but for what `docs/08` says | See part 2 |
| X-4 | Yes, but see Y-2 | Named in `docs/08`, one day at most |
| X-5 | **Yes** | A `=NOW()` column in a new and in a running tab: everything is taken and given, a quiet look sends no row. Lines with only a note keep their ids, also when moved or filled in later. A heading typed wrongly is passed over, and taken once it is right. The same heading of ours twice stops the tab, two of one's own do not. All 342 headings that the database takes for the 40 kinds are known to the function, so no real change goes unseen |
| X-6 | Named only | As agreed |
| X-7 | **Yes** | Taking off empties the note. Keeping it on a stop is right: after stop and start the stray 3,000 was put back to 200. Without the note it would have counted |

**The message after 5 minutes** came with locked cells and with lines that never came to rest. It says what to check, and it goes by itself as soon as a look gets through. "Whatever the reason" holds up to the rows; what fails later is an error of the file, which the page shows already. One exception: Y-3.

**The older fault (lost answer)** is repaired without covering a change of a person. After a lost answer I changed the date, the amount, the amount in the panel once more, and the date together with the panel. The date was always taken, the panel's newest amount stood, and another amount typed there was answered with "Kept what the panel has".

## 2. X-3: can the new rule do harm?

140 cases (`x3.mjs`): payments with and without reference, invoices, contracts, tasks; seven things that can happen to the line; at the writing, before its answer, with the answer lost, and a minute after a lost answer.

| What happens to the line | Result |
|---|---|
| The cells of another line pasted over it, copied or cut | The line gets that one's value and is held. Both records stay right |
| Another payment or invoice, two or more cells different | At the writing: the amount is empty and the line says so. Typed again, 950 became a new payment and the old one stayed 3,000. Later: the typed amount stands, and it is saved as new or asked about |
| Another contract, two or more cells different | Asked about. The cell that was hit (payment terms) is empty, and nothing says that it was; it is not a needed one, so look at it before answering |
| Another task typed over the line | As at any other time: the task goes on with the new words. The panel's priority stays, and the line says so |
| One cell corrected | Both count |
| Two cells corrected | Payment, invoice: the amount has to be typed again, then it is asked about. Contract, task: the panel puts its value back by itself and says so |
| Another one, **one** cell different besides the amount | The line keeps the panel's amount and is saved |

**What is left over** (last row) needs a payment pasted over the very line, within the second of the writing, with the same invoice, method and day (or the same reference). At any other time the panel also takes such a paste for a correction of the same payment. So only the typed amount is lost, and it is seen at once in the sheet. **Acceptable for money.**

A simple rule that would close it: for kinds with money, and only in the same run, count one other cell as pasted (`PASTED` 1 instead of 2). The price: whoever corrects a date in that very second types the amount again. Not tried. After a lost answer it should stay 2, because there the window is a minute.

## 3. New, all minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| Y-1 | Older than this round. Payments that differ **only in the amount** (one invoice, day and method, no reference), and a new one of them put in above while the panel's value is on its way: the panel writes one line's amount over another's in the sheet | 100 became 555, or two new lines of 555 and 666 both became 100. 26 of 90 cases; **the panel's own amounts stayed right and a line asked in every one** (`twin.mjs`) | in `was`: a line without an id, while all lines like it still stand there, is a new line and changes no note |
| Y-2 | A note older than a day is thrown away, which I had proposed myself. If a value stood in a wrong line, it then counts | no look for 25 hours: 200 became 3,000, "Saved". It needs a broken run, a line moved in that second, and a day without a look | no limit of age: a typed value put back once is the smaller harm. At least say it in `docs/08`, (4) |
| Y-3 | The message can stay when the sheet comes back to exactly what it said at the last good look: then nothing is read anew | `stuck3.mjs`, last WORDS case but one. It goes with the next change | clear it also in `sheet_outbox` |
| Y-4 | `sheets/05_moments`, test 9, looks for "3000" anywhere in the history and finds it in a random id | failed on my second database (`...589703000acd`), nothing was wrong. GitHub will go red by chance, by my estimate about once in ten runs | look for the amount only |
| Y-5 | `docs/12`: that `LIVE_CALLS` must be deleted before all jobs are switched on stands only in part 11. Whoever works through part 12 does not see it, and the messages that have piled up would go out | read | one line before step 1 of part 12 |

Also old, seen again: a cell that takes no value (merged, say) stays at the old amount, and the line says "Saved".

## 4. Regression

- `vary2`, `vary3`: 990 cases, 198 each for contracts, payments with and without reference, invoices and tasks. None wrong without a word, every saved line like its record.
- Random test: 868001 to 868040 with `--busy --broken`, 868101 to 868106 with `--busy`, 860046: all pass. 32 more seeds with payments that differ in little but the amount (`fuzz_twins.mjs`): all pass.
- `sheets/04_rights` 48, `threads/08_claims` 15: pass. `sheets/05_moments` 54 of 55, see Y-4. sync-sheets under Node 46 of 48; the other two read files through Deno.

## 5. The update

- The 208 files are byte for byte those of b01fd191; four are new.
- On a database with the 208 and rows (held, waiting, asked, answered but not taken yet, a tab taken off): 070000 alone refuses, all four go on, a second start refuses. All rows are as before; new are the empty table of notes and one line in `live_marks`.
- Functions, rights, policies, columns and indexes are the same as in a fresh database.
- The installed function works on the new database, and the new one after it: nothing lost or doubled.

Order: 040000, 050000, 060000, 070000, the function, the page.

## 6. docs/12, step A 9

**True, by the code.** With `LIVE_CALLS` = 1 and only `kiganto-sheets-live` on:

- Email and phone notifications leave only through `dispatch`, `digest` and `daily-client-report`. Only the four jobs that the step names call them.
- The other connections are called by their own jobs and need their own keys. Two are not called by a job: `sync-calendar` when a meeting is saved, which needs its two secrets, and `lead-intake` when a lead comes in from outside, which needs its token.
- Nothing in the web app sends email or push. Mail of Supabase itself, for signing in, does not depend on this switch.

**The SQL line is right.** Run with 22 jobs, all switched off: one row, and only `kiganto-sheets-live` is active. Scheduling the connection jobs again did not switch the others on.

## 7. Not checked

Google, Deno, the real Supabase project, GitHub's run, a browser and the page's tests, the whole suites, `sheets/03_review`, two database sessions at once. All three answers below hold after the steps on a real sheet: 1 to 5 of review 5 for daily work, 1 to 8 for money, and the two points about Google in review 6, part 5.

The probes are in `tools/review_probes/sheets7`.

INSTALL: yes
DAILY WORK clients/tasks/issues: yes
MONEY payments/invoices/contracts: yes

PASS
