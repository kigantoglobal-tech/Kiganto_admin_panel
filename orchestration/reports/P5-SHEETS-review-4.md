# P5 review, fourth look: Google Sheets

Independent review, 29 December 2026, p5-design at 007943e5. No code was changed. Everything ran on a private database with made-up data; the remote Supabase project was not touched.

T-1 to T-10 are closed. The update can be installed. One new major finding is left, V-1: the page of questions shows amounts and names to a person who may not read them any more. The other four are minor.

## May real data go in?

| Group | Answer |
|---|---|
| (a) clients, tasks, client issues | **Yes**, after steps 1 to 4 below on a real sheet. |
| (b) payments, invoices, contracts | **Yes, on two conditions:** V-1 is fixed, or until then every money tab acts for the Founder or the Business Head and not for Finance; and steps 1 to 7 went well on a real sheet. I found no way left in which an amount becomes wrong without a word. |

---

## 1. The update of the installed database

| What | Result |
|---|---|
| Older migrations against b01fd191 | no difference: 208 files the same, one new |
| Installed on a database with the 208 files, 14 people, 40 tasks, 9 sheet rows, among them questions that were open, answered, and held rows | went through in one transaction; the same number of people, tasks, sheet rows and audit entries afterwards |
| Started a second time | stops at its first check, nothing half done |
| Rows left by the old version | an answer "the same" given before was kept (300 became 350). An answer "another one" given before is asked again, which is safe. Held rows stay held |
| Old function on the new database (21 cases) | nothing doubled, no error |
| New function or new page on the old database, old page on the new one | read only: a new tab cannot start and the questions are missing, or an answer is refused, until all three are there |
| Fresh database with 209 files | `sheets/03_review` 181, `sheets/01_live` 133, `alerts/15_live` 55. On the updated one: `sheets/02_all_kinds` 53, `triggers/t07` 10, `threads/08_claims` 15, `rls/03` 42, `schema/00` 2,959, `rls/01` 35. All pass |

Order: migration first, then the function, then the page. While the background jobs are off, nothing runs in between.

---

## 2. T-1 to T-10

| # | Now | My proof |
|---|---|---|
| T-1 | closed | Two missing payments, one new one: one question with both. The row changed since: "The question has changed since. Look at it again." A record that is no choice: the same. Used again after it was taken: "nothing to answer" |
| T-2 | closed | The panel makes 500 into 600, somebody types 500 again: the panel has 500, the row says "Saved". Before: 600, and later overwritten |
| T-3 | closed | 700 rows gone in another tab: the question is there, and the 700 are only counted |
| T-4 | closed | A copy beside the first one: `stopped This is a copy: 2 rows stand in ...`, payments 500 + 700. The first one taken off: the copy goes on, 550 + 750. A copy without its last two columns: V-3 |
| T-5 | closed | seed 80022 passes. With this one fix taken out, four other seeds did not notice; so the fixed seed in CI is needed |
| T-6 | closed | 40 finished invoices taken out, one new: 2 questions (before: 1 for each). 30 payments without a reference moved to an archive file that is connected: still 30, one for each payment |
| T-7 | closed | 5,000 payments, 1,500 taken out, 60 new: all 60 asked in the first look (9.5 s, slowest call 2.9 of 8); the next looks 0.7 s and none sent again |
| T-8 | closed | 12 seeds in which somebody works also in the moment of writing (145 times): the words of the last column are right at the next look. Before: wrong in 7 of 20 |
| T-9 | closed | "900 rupees, 2026-12-20", and what the panel has for each choice. No amount in the text that the Portal Admin reads (0 messages with the number) |
| T-10 | closed | said on the page (the Guide of the workbook was not opened) |

The other cases of the earlier looks were run again, with the same good results: 21 ways to lose an id, and one corrected cell in invoices, proposals, contracts, contract lines, scopes and scope lines. Ten looks with nothing new write nothing.

---

## 3. New findings

### V-1 Major. The questions show amounts and names to somebody who may not read them

`sheet_questions()` runs with full rights and only asks whose tab it is. It does not ask whether the tab still counts for this person, nor whether they may see the record. Four situations:

**The person of the tab has another role now.** A payments tab of Finance whose person is an employee (I put an employee into the tab; the real case is a change of role):
```
payments they can read in the panel: 0
questions: says "54322 rupees, 2026-12-01, reference UTR-SECRET", choice "54321 rupees, 2026-12-01, reference UTR-SECRET"
answers: ok
next look: the tab is stopped. Still shown: the same
```
**A record that went out of sight.** A task of a Team Lead's sheet was moved to Management and renamed there. The Team Lead sees 0 such tasks in the panel, and the question shows:
```
"Edit the reel for spring - SECRET plan to let two people go, 2027-02-01 23:59, bharat.test@..."
```
Answered "this one", the row says that they may not see it, and the question never comes back: the row is stuck.

**Rows of a tab that was taken off.** One id of the Founder's old tab, pasted into a Team Lead's tab, brings all rows of the old tab over (`sheet_rows_here`). A title that is nearly the same then shows the Founder's task as a choice. Whoever has such an id could open that sheet once, so this adds little.

**Who gets nothing, as it should be:** roles 5, 8, 9, 10, 11 and 14 for a tab of somebody else. The Portal Admin cannot read `choices`. `sheet_counts` gives numbers of rows only, under row security. `sheet_is_copy` is closed to signed-in people; its text names the title of the other file.

Smallest fix, one migration:
1. In `sheet_questions` and `sheet_row_answer`, for whoever is not the Founder or the Business Head: only tabs with status `first` or `live`, and only while `b.person_role = my_role()`.
2. Leave out choices the caller may not see. The text can come from a small function that runs with the caller's rights: `exists (select 1 from <table> where id = ...)`. In `sheet_rows_take` the same look, as the person of the tab, before a record is offered; then no row gets stuck.
3. In `sheet_rows_here`, take rows over only when the person of the old tab is the same, or when most ids of the old tab are there.

### Minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| V-2 | Two lines are asked about the same missing payment, and both are answered "this one": the first takes it, the second is saved as a new payment, against the answer | 500 gone, lines 600 and 610: `600 + 610`. Sheet and panel agree, but nobody is told | when the answer is "same" and that record is taken or cancelled: refuse, "the same record is in row 2 already; keep one of the two" |
| V-3 | A copy whose last two columns were emptied, with changed amounts and no references, doubles those payments | `500 + 550`; the one with a reference is asked about | the panel gives this advice itself; put "take the copied rows out" first and on its own |
| V-4 | What is typed into a held line is kept nowhere. If that line is then sorted over another row without the id, that row's task takes its text | `fuzz.mjs --seeds=940009-940009 --steps=40`: `row 25 is thing 31, and its record was thing 27`. A task, with a line that had been held for a long time. No line is lost, but the history hangs on the other task | keep the last text of a held line beside `seen`, and compare with that too |
| V-5 | The random test hardly sees a change that is lost: the panel then writes its old value back, and both sides agree | an amount not taken in 1 of 10 cases: seen in 1 of 17 seeds of payments (in the third look within three) | note each change by its last value; when nobody else changed the cell, the record must have it |

---

## 4. Random runs

Seeds the builder did not name, each for payments and tasks, with the panel's changes and the copied file:

| Seeds | Steps | Result |
|---|---|---|
| 930001 to 930040 | 60 | all pass |
| 940009 | 40 | fails: V-4. Found while I tried a fault that does not touch tasks; it fails in the unchanged file too |
| 941001 to 941090 | 50 | 941005 fails, for the test's own reason, see below; the other 89 pass |
| 950001 to 950012, somebody works during a look (96 times) | 30 | the 11 that ended pass |
| 960001 to 960012, also in the moment of writing (145 times) | 30 | all pass |
| 970001, 150 rows | 40 | passes |

In 941005 a whole line was copied with its id, and the first one lost its id before the next look. The copy then is the row. The builder names this as something nobody can tell, and the panel says what the sheet says; only the test does not excuse it.

No payment failed in any of them. Seven faults put in: a doubled payment, exchanged records, the same record twice, no question, and the fix of T-2 taken out were caught within four seeds; a lost change hardly (V-5); the fix of T-5 taken out only by its own seed.

---

## 5. On a real Google sheet, with made-up rows

In this order. The numbers in brackets are those of the third look.

1. **[1]** Upload both workbooks, share, connect, take over.
2. **[3] Sorting**, three ways: the whole sheet, by a filter from before the take-over, only a marked part. This decides how often rows are held.
3. **[4]** Cut, paste, delete, undo, drag down, insert, as an ordinary editor and not as the owner. Count the payments after each step.
4. **[2]** Change a cell: how long until the panel has it?
5. **[6]** Change an amount in the panel and put the old one back at once.
6. **[7]** Make a copy and connect it.
7. **[5]** Restore an older version.

Before many people use it: **[9]** a locked range, **[10]** two people for ten minutes, **[8]** the panel's address taken out and added again.

Steps 1 to 4 for group (a), 1 to 7 for group (b).

---

## 6. Not checked

- The real Google, the real Supabase project, Deno, the page in a browser, `pnpm test`, the full pgTAP suite.
- The change of role in V-1 as a whole; the person of the tab was exchanged instead.
- V-4 with payments: possible by the code, not seen.
- New function or page on the old database: read, not run.

**FAIL** (V-1)
