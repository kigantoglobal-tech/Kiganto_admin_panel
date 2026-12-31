**FAIL**, for one thing: a tab can stop for good without a word (X-1). W-1 to W-10 are closed. The repair of X-1 is to move one block of code; I tried it and it holds.

# P5 review, sixth look: Google Sheets

Independent review, 30 December 2026, c2554cdc. No code was changed. Private databases, made-up data, a made-up Google; nothing remote.

| Question | Answer |
|---|---|
| May the update be installed? | **Yes.** What is installed now has W-1 to W-3, which are worse and more likely. Better with X-1 repaired first |
| (a) Clients, tasks and issues, daily? | **Yes**, after steps 1 to 5 of review 5 on a real sheet, and with the rule in part 5 until X-1 is repaired |
| (b) Payments, invoices, contracts? | **No**, not until X-1 is repaired and steps 1 to 8 went well on a real sheet |

---

## 1. The old findings

| # | Closed? | Evidence |
|---|---|---|
| W-1 | **Yes** | The reviewer's cases (`race`, `race2`, `race5`): R3 = 3,000, every other line as it was. The installed function still fails in 4 of 4 of the same cases |
| W-2 | **Yes** | Cut and pasted further down, or onto a used line, at every point: one payment, nothing in the empty line |
| W-3 | **Yes** | Copy taken on by the Founder, the Business Head or Finance, with and without references, in another order: 205 is taken. If the panel changed it too, the panel's stays and the line says so. A line moved onto a used line of another sheet: taken after the question. A line copied into a second running sheet waits until it is taken out of one of them. Invoices: 2,500 is taken |
| W-4 | Yes | The changed tasks of a copy for another person are asked about, none doubled |
| W-5 | Yes | `600 + 900`, and the second line is asked about again |
| W-6 | Yes | The client's name does not come into the sheet, the line says why |
| W-7, W-8 | Yes | The words in the line are right. The page was only read |
| W-9 | Yes | 200 copies: 1 call for all, none doubled |
| W-10 | Yes | The same fault put in: noticed in 4 of 4 seeds (before 0 of 8) |

**How W-1 and W-2 were tried** (`vary2`, `vary3`): 1,862 cases. Payments with and without reference, invoices, tasks. A line above deleted, one or three inserted, sorted, turned round, cells cut, cells pasted onto a used line, cells of two lines exchanged. At the first or second reading, at the writing, between the writing and its answer, at the settling reading, at the putting right, and at the reading after that. With no break, the first or second answer lost, a crash after the note, a crash before `sheet_written`, a refusal of Google; one change, or two with a second move. At the end every record was compared with what it should say, and with its line. **None was wrong without a word**; in 6 the end was not as wanted, and the line asks. In 1,614 cases the act took place; in the others the look ended before that moment. Invoices were tried in 98 of the cases (no break, or an answer lost), the other three in 588 each.

---

## 2. New findings

### X-1 Major, rare. A tab stops for good, and nobody is told

When a note of a writing stands (`sheet_writing`) and one of the two columns of the panel is gone, `settle` gives up (`now.id < 0 || now.state < 0`), and `oneTab` returns before `layOut`, which would make the columns again. So it is at every later look.

*When:* the answer of a writing is lost, or a run breaks off, and somebody deletes `panel_state` or `panel_id` before the next look, about a minute; or in the very moment of a writing.

*Steps* (`stuck.mjs`): the panel makes R3 3,000, the answer is lost, `panel_id` is deleted. Then 100 is typed over with 111, and a new payment of 900 is added.

| | Sheet | Panel after 8 looks |
|---|---|---|
| R1 | 111, "**Saved**" | **100** |
| New line | 900, last column empty | **not there** |
| Tab and file | "live", no error | the run says "ok" |

Without a note on its way the same deletion is harmless. Stopping the tab and starting it again does not help (`stuck2.mjs`); only typing the heading in again does, which nobody can guess. The installed function does not have this, because it has no note.

*Fix:* in `oneTab`, the block that lays out the columns before the block that recovers. Tried in a copy (`x1_trial_handler.ts`): all six cases go on, 111 is taken or asked about, 900 is saved, the same 40 tests of the function and 4 random seeds pass. Besides: a tab whose note is older than some minutes should show an error on the page, whatever the reason.

### Minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| X-2 | New lines, and a line is inserted above them in the moment their ids are written: the ids are put right one line at a time, each with a reading and a writing. Nothing of the tab is saved until then, and the readings are missing for other files | 40 lines: 53 readings; 300 lines: 356 readings, 306 writings, 52 looks. A run may make 45 readings, so 300 lines take 8 minutes or more. The sums are right at the end. Random seed 860046 is this. Deleting, moving to the end or sorting costs nothing extra | take all wrong ids out in one writing |
| X-3 | A whole other payment pasted over the very line the panel is just writing, between our last reading and the writing: the new line keeps the panel's amount | 950 pasted, saved as **3,000**, "Saved", no question; the old payment stays 3,000. If the pasted line stood in the sheet already and has the same invoice, the 3,000 gets its date and reference. With another invoice it is held or asked about. The installed function writes over it too. It is limit (1) of `docs/08`, but that does not say that the amount can become another payment's | `landed` has Google's answer in hand: if the other cells of the line are not those of the last reading, take our value out, so that the line says the amount is missing |
| X-4 | Limit (4) lasts longer than "just then". After a broken run it holds until the next look, and in a tab that was stopped meanwhile until it is started again | the panel's 3,000 for R3 on its way, a line inserted, 3,000 typed into R5: R5 goes back to 500, "Saved" | say so in the line; throw away a note that is older than a day; correct the text of `docs/08` |
| X-5 | An extra column that says something else at each reading (`=NOW()`, `=RAND()`) belongs to "what the line says". A new tab with one is never taken over (the installed function has that too). New: in a running tab a change of the panel does not reach the sheet as long as it differs at each reading; the line says 300 and "Saved", the panel 3,000 | `own.mjs`, `own3.mjs`. A column that only recalculates after our own writing does no harm in a running tab | compare only the headings we know |
| X-6 | A writing that Google carries out only after a later look has finished puts a stray value in: R4 became 3,000 | `more.mjs`, TWORUNS. Before the next look it is recognised | none that is simple; name it in `docs/08` |
| X-7 | The note, with ids and amounts of the tab, stays after the file was taken off | `more.mjs`, NOTE. Nobody signed in can read it | empty it in `sheet_disconnect` and `sheet_tab_stop` |

---

## 3. What the repair brought

- **Rights.** `sheet_writing`: only the service role, fixed search path. `anon` may call none of the sheet functions. `sheet_ref_seen` runs with the rights of whoever asks, in a schema that is not exposed.
- **The table of notes.** Row security on, no policy, no right for anybody, the service role included; no history, no live signal. One line for each tab, emptied after each writing (but see X-7).
- **24 to 26 is justified.** One pair more, to ask as the person whether they may open what a record points to. Role and claims were as before after a saved, a refused and a failed call.
- **Logs.** Codes, file ids and tab ids only.
- **Loops.** Six rounds in one look at most. If something keeps changing the cell, 14 calls for each look, and nothing in that tab is saved, without a word: the same silence as X-1.
- **Calls.** A look that gives a change: two readings and one writing.
- **A real edit taken back:** X-4. A value typed in a line that did not move is kept.

---

## 4. The known cases and limits

| Case | What a user sees | Money wrong without a question? | How likely |
|---|---|---|---|
| 803003: changed, copied with its id, copy changed, all sorted, no look between | The upper line has the record and its history, the other one is asked about, or, for a payment without a reference, both | No. Played with payments: after the answers every line counts once | Very rare: four steps within a minute |
| 797032: part of the sheet sorted without the hidden column, changed, sorted, ids lost, no look between | Every line "Saved" and right; history and messages of one task hang on another | Not seen: 40 seeds with payments, looked at only after about seven steps, all pass | Very rare; needs the hidden column emptied |
| Limit 1, the same cell | The panel's value stands where one's own was typed | See X-3 | Under a second, the same cell |
| Limit 2, a formula becomes a value | The formula is gone | No | Rare |
| Limit 3, a wrong value for a second | Nothing lasting | No | Rare |

Limits (4) and (5) are in `docs/08` too; for (4) see X-4, (5) was not tried.

Acceptable for (a) installing: yes. (b) Clients, tasks and issues: yes. (c) Payments, invoices and contracts: the two cases and the limits yes; X-1 no.

---

## 5. The update

- The 208 older migrations are byte for byte those of b01fd191. New: 040000, 050000, 060000.
- On a database with the 208 and rows of five sheets (held, waiting, asked, a tab taken off; no answer that was still to be taken): 060000 alone refuses, a second time it refuses, all three take 0.3 seconds each. Every table of six schemas has the same rows afterwards; new are the empty `sheet_writings` and one more line in `live_marks`.
- Updated and fresh database have the same functions, rights, policies, columns and indexes (4,727 lines).
- New function on the old database (the missing call answered as PostgREST would): changes are taken, nothing doubled. Old function on the new database: the same.
- Order: 040000, 050000, 060000, the function, the page last. That the new page also works before the database was not tried.

**Until X-1 is repaired,** tell whoever works in a sheet: do not delete the last two columns. If the last column of new lines stays empty for five minutes, look whether the headings `panel_state` and `panel_id` are in the first row, and type in the missing one.

**On a real sheet,** besides the steps of review 5: see that the answer to a writing holds the lines (`includeSpreadsheetInResponse`), also for the last line of the tab; and what Google does when a line it was asked to show is gone. A refusal with 4xx is taken as "nothing was written", and the note is emptied.

---

## 6. The random test

| Seeds, all mine | Result |
|---|---|
| 860001 to 860070, `--busy --broken`, payments and tasks | 69 pass; 860046 is X-2 (right a few looks later) |
| 861001 to 861015, `--busy` | 15 pass |
| 862001 to 862010, plain; 865001 and 865002, 120 rows, `--busy --broken` | 12 pass |
| 864001 to 864040, payments only, looked at seldom | 40 pass |

860069 and 861014 first stopped at a lock that my other probes held; alone they pass.

| Fault put in | Noticed |
|---|---|
| Google's answer is believed without looking where the cells are | 5 of 6 |
| A change that did not arrive counts as given | 6 of 6 |
| The older value of the sheet wins (W-10) | 4 of 4 |
| A line that changed between the readings gets the value all the same (W-2) | only **1 of 17** seeds; the function's own test for it notices it, and CI runs that one |

The random test does nothing during a look after a line was copied with its id. I tried that by hand (`more.mjs`, COPY, 8 cases that took effect): right each time.

`sheets/04_rights` 48, `sheets/05_moments` 43, `threads/08_claims` 15: all pass. sync-sheets under Node: 40 of 42; the other two read files through Deno, which my stand-in does not have.

---

## 7. Not checked

Google, Deno, the real Supabase project, GitHub's run of c2554cdc, a browser, the page's tests, the whole suites, `sheets/03_review`, contracts at the moment of a writing, two database sessions at once, speed with 5,000 rows.

The probes are in `tools/review_probes/sheets6`.

INSTALL: yes
DAILY WORK clients/tasks/issues: yes
MONEY payments/invoices/contracts: no

FAIL
