# P5 review, third look: Google Sheets

Independent review, 29 December 2026, branch p5-rev2 at d711cf05 (third part of p5-sheets, 55d40a6b). Nothing was fixed or committed.

**Verdict: FAIL, close.** N-1 to N-9 are gone. 5 new major findings, of which two concern the new question, 5 minor. Each major one has a fix of a few lines.

**May real client and payment data go in?** Not payments, invoices or contracts yet: T-1, T-2 and T-4 can leave a wrong amount in the panel without a word. After those are fixed, and after the trial in part 6 with made-up rows, yes. Clients, tasks and issues can go in after the same trial; the worst case there is a record that stands twice (T-5).

How: private database `kdb-rvs`, the real `runSheets`, the made-up Google and the real database together. The user's trial containers were not touched, and WSL was not restarted.

---

## 1. The findings of the second look

| # | Now | Proof |
|---|---|---|
| N-1 | gone | all five cases of payments: asked, the invoice still counts 500. The way the held message advises: 500 + 700, was 500 + 700 + 750 |
| N-1, other kinds | gone | invoices, proposals, contracts, contract lines, scopes, scope lines: one cell corrected and the id lost. Each was asked; none doubled. "Same" changed the old record; a signed scope and its lines refused the change with their own words |
| N-2 | gone | sorted, then both rows edited: both held. 260 rows with 235 edited: rows 6 and 251 held |
| N-3 | gone | with `value_inr` added: `begin false`, `stopped`, nothing written |
| N-4 | gone for the Founder's tabs (empty list) | see T-10 for a Team Lead |
| N-5 | gone | the note of a colleague and "C4 changed": saved |
| N-6 | gone | an employee, and the whole company: warned, with `ad_accounts, brands` |
| N-7 | gone | 0.75 saved; 25:99: "is not a time; write it like 15:00" |
| N-8 | gone | `test-threads / threads.example`: saved |
| N-9 | gone | the emptied row has no words and no id |

---

## 2. The random test (`fuzz.mjs`)

**It judges well.** It knows by itself what each line stands for, and does not ask the panel. I put six faults into the database, one at a time; each was caught within three seeds:

| Fault | What it said |
|---|---|
| no question about a missing row | `thing 19, has a second record` |
| held rows are let go | `row 5 is thing 7, and its record was thing 3` |
| now and then a payment is saved twice | `31 records for 30 things that were saved` |
| now and then a corrected amount is not taken | `row 34 says Saved, but the record says ...` |
| the row of a record is forgotten | `row 15 has no id the panel knows` |
| the same record in two rows | `row 23 says Saved, but the record says null` |

**My own seeds**, 80001 to 80060, 70 steps each, payments and tasks: 119 of 120 sheets passed. Seed 80022, tasks, failed: T-5. It fails in the unchanged file too:
`node supabase/tests/sheets/fuzz/fuzz.mjs --seeds=80022-80022 --steps=70`

**What it does not do**, and I added in a copy of mine:

| Added | Sheets | Result |
|---|---|---|
| somebody works before a reading of a running look | 24 | all right |
| also in the moment between the last reading and the writing | 40 | no data fault; the words of the last column can be wrong (T-8) |
| the panel changes amounts | 32 | T-2 |

Not in either: two files with the same rows, the first take-over, two people who answer, other kinds than these two.

---

## 3. New findings

### T-1 Major. An answer given on an old page is taken for another question

`sheet_row_answer(row, answer)` does not say which record the answer is about. A row can be asked about one missing payment after the other, so the question changes under the same button. Two payments left the sheet (500 and 700), one new one of 900 came:

```
both people read:   row 2 with the payment of 500 rupees, 2026-12-01 ... Is this the same one, corrected?
the first says no.  Now it asks: row 3 with the payment of 700 rupees, 2026-12-02 ...
the second, with the first question on the screen, says "Yes, the same one": ok
payments:           500 2026-12-01 + 900 2026-12-20
```
The payment of 700 is gone from the invoice: it was changed into the 900. One person with a slow page can do it too.

Smallest fix: a third argument, the record the page shows (`same_as`); in the `where`: `and r.same_as = p_about`. Else "The question has changed. Look at it again."

The rest of the question holds. Only the person of the tab, the Founder and the Business Head may answer (tried with 10 people). Answered twice before the next look: the later answer counts, and nothing is doubled. After it was taken: "nothing to answer". The row changed after the answer: asked again. The missing row comes back: saved without an answer. The panel changed the record meanwhile: its value stays, and the row says so.

### T-2 Major. A cell put back right after the panel changed it is not noticed, and later overwrites the panel

The panel writes its new value into the sheet, but the row keeps the hash of the text before (`sheet_written` does not touch `seen_hash`). If somebody undoes it, or types the old value again, before the next look, the row looks unchanged:

```
the panel makes 500 into 600; the sheet: 600 Changed in the panel
somebody types 500 again. After 4 looks the sheet says 500 | Changed in the panel ... | the panel 600
later only a reference is added. The panel: 500/UTR9
```
So sheet and panel differ with no word about it, and days later the panel's correction is undone by somebody who only added a reference. Found by the random test once the panel took part.

Smallest fix: `seen_hash = null` in `sheet_written`. The row is then read once more, and the 500 is a change like any other.

### T-3 Major. Questions cannot be answered once 500 rows have left the sheets

The page reads the first 500 rows that are not saved, by row number, over all tabs, and rows that are gone are among them (`load.ts`). 5,000 payments, 1,500 finished ones taken out as the panel advises, 60 new ones typed below:

```
on the page: gone 500 | asked and not on the page: 9
```
Those payments are never saved. The alert says that 9 rows wait, but the page has no button for them. 300 waiting rows alone are no problem: they are all there.

Smallest fix: leave `gone` out of that query and count them on their own; read the rows with a question first.

### T-4 Major. A copy of a connected file doubles what was changed in it

"File, Make a copy" of the money file, two amounts corrected in the copy, the copy connected as well:

```
500 + 550 + 700/U7 + 750/U7        (before: 500 + 700/U7)
```
Nobody is asked, because the rows of the first file are still there. The last two even have the same reference. Rows that were not changed are recognised. It needs the person to take over a second file, but the Guide speaks of copies for each team, so people will copy.

Smallest fix: the copy brings the hidden ids along. In `sheet_tab_checked` or `sheet_tab_begin`: when ids of this tab are known in another tab, say so and do not start ("This is a copy of a connected sheet. Empty its last two columns and its rows, or take the first one off"). And ask about a payment with the same invoice and reference as another one, whatever its amount.

### T-5 Major, rare. A "no" is handed on to another line, and a task stands twice

`sheet_rows_match` gives a line without id also the id of a gone row that never had a record, with the answer that was given for that row. In seed 80022 a copied task was answered "another one" and cut away. The first task, which said the same by then, lost its id, was given that old one, and with it the "no". So the panel never asked about its own record and made a second one:

```
row 11, thing 28, has a second record; the first one is in [[11,"gone",true,true]]
```
1 of 120 sheets with 70 steps, a task. The code is the same for payments; there it did not happen.

Smallest fix: in `sheet_rows_match` only rows with a record (`r.record_id is not null`), or without `answer` and `not_same`.

### Minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| T-6 | One question after the other for every missing row. Taking finished rows out is what the panel advises, and then it costs | 12 finished invoices of a client taken out: 12 questions for one new invoice, one at each look. 30 payments without a reference moved to another connected file: 30 questions | a third answer, "none of them"; no question for an invoice when number, amount and month all differ |
| T-7 | 5,000 rows, 1,500 taken out, 60 new: before Postgres has counted the new table, a call takes up to 7.7 seconds of the 8 allowed, and only the first 30 rows are ever reached, at every look again. After `analyze`: 1.3 seconds, all 60 | `asked 30` in five looks | `analyze public.sheet_rows` after a big take-over; let rows that wait for an answer not be sent again before it comes |
| T-8 | A row moved in the very moment of writing keeps the words of another one ("Not saved ...") although it is saved, until it changes again | 7 of 20 seeds with that disturbance; with the words left out of the check, all 7 pass | send the words again when the last column does not say what the panel knows |
| T-9 | The question names the old payment, but not what the row says now | the texts above | add "It says now: 900 rupees, 20 December" |
| T-10 | A Team Lead's copy lists all clients of the Team Lead, also to people of the team who see fewer | 4 clients against 3 | known and said on the page; leave it, or take the list away there too |

---

## 4. 5,000 rows in one tab

| | Time | Slowest call | Limit |
|---|---|---|---|
| first load, 5,000 payments | 31 s over the runs | 1.7 s | 8 s |
| nothing changed | 0.2 s | 0.2 s | |
| all sorted without the hidden column: 5,000 held | 5.4 s | 0.6 s | |
| undone: 5,000 saved | 14 s | 0.8 s | |
| 1,500 rows taken out | 1 s | 0.3 s | |
| 60 new ones after that | see T-7 | 7.7 s, 1.3 s after `analyze` | |

The payments stayed 5,000, with the same sum, at every step.

---

## 5. Is anything left through which data is doubled, mixed or lost, or somebody gets more than in the panel?

- **Doubled:** T-4 (copy of a file) and T-5 (rare). Two lines that differ in the sheet and are both new are two records; that is what a sheet means.
- **Mixed or lost:** T-1 (a payment changed into another one) and T-2 (a correction of the panel undone).
- **Stuck:** T-3. Nothing wrong is saved, but nothing is saved either.
- **More rights than in the panel:** I found nothing any more. Fees, project values, roles, sign-in addresses, delegations, daily updates and other people's approvals are closed, also to hand-made calls. What stays, and is said on the page: whoever may edit a sheet writes with the rights of the person of the tab.

---

## 6. To be tried first on a real Google sheet, with made-up rows

Two people, one of them an ordinary editor and not the owner; two clients, one invoice, ten payments, ten tasks.

1. Upload `Kiganto-money.xlsx` and `Kiganto-daily.xlsx`, open them as Google Sheets, share them, connect, take over. Are the notes, colours and lists still there?
2. Change a cell. How long until the panel has it? Does Google's notice come, or only the look of every minute?
3. Sort the whole sheet; sort by a filter that was there before the take-over; sort only a marked part. Does the hidden column go along?
4. Cut and paste a row, delete one, undo it, drag a cell down, insert a row in the middle, paste a row from the other file. Count the payments of the invoice in the panel after each step.
5. Restore an older version (File, Version history). Every old value then counts as typed.
6. Change an amount in the panel, and put the old one back in the sheet at once (T-2).
7. Make a copy of the file and look at what the panel says when it is connected (T-4).
8. Take the panel's address out of the shared list, wait, add it again. Who is told, and does it go on by itself?
9. Lock a range in one tab. Do the other tabs go on?
10. Let both people type for ten minutes in the same tab.

---

## 7. Not checked

- The real Google; Deno; the page in a browser; `pnpm test`; the full pgTAP suite. Run here: `sheets/01_live` 133 and `sheets/03_review` 149, all pass.
- T-5 with payments, and T-4 for other kinds than payments.
- Sheets with 5,000 rows for tasks or issues.
- The random test at 150 rows; I used 30.
