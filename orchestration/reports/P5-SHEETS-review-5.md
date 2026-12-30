**FAIL** (W-1, W-2 and W-3: a change can land on another payment or task, a payment can count twice, and a confirmed correction can be thrown away)

# P5 review, fifth look: Google Sheets

Independent review, 30 December 2026, p5-design at 10cd195b. No code was changed. Everything ran on a private database with made-up data and a made-up Google; the real Supabase project was not touched.

V-1, V-3, V-4 and V-5 are closed. V-2 is closed but for one rare order of events (W-5). The update itself is sound and may be installed. W-1 and W-2 are not new: the installed function has them too. The earlier looks missed them because they tried "somebody works in the moment of writing" and "the panel changes something" one after the other, not together.

| Question | Answer |
|---|---|
| May the update be installed? | **Yes** |
| (a) Clients, tasks and issues with real data? | **Not for daily work until W-1 and W-2 are fixed.** A single take-over while nobody else works in the file is fine |
| (b) Payments, invoices and contracts? | **No, not until W-1, W-2 and W-3 are fixed** |

Details in part 5.

---

## 1. Findings

### W-1 Major. A value of the panel lands in another line, and becomes that line's own

`handler.ts` reads where every id stands (`google.places`), then writes by line number (`google.write`). If somebody deletes, inserts or sorts lines between the two, the value lands one line off. The next look takes it for something typed there. The line it was meant for still shows the old value, and that is taken as typed too.

Steps: four payments R1 to R4 of 100, 200, 300 and 400. The panel makes R3 3,000. The first line is deleted just before the writing arrives.

| | R1 | R2 | R3 | R4 |
|---|---|---|---|---|
| Panel before the look | 100 | 200 | 3,000 | 400 |
| Line deleted, two looks later | 100 | 200 | **300** | **3,000** |
| Line inserted, or sheet sorted | 100 | **3,000** | **300** | 400 |

Every line says "Saved". Nobody is told or asked. An undo of the delete does not repair it.

Tasks have it as well, even when nobody touches the panel, because it fills empty cells of a new line:

- a new task typed without a priority, a line above deleted at that moment: another task went from `urgent` to `normal`;
- one date moved in the panel, a line inserted above: the date went to another task, and the change in the panel was lost.

When several cells of a task change at once, the lines are held, as they should be.

*How often:* the gap is one call to the database and one to Google, by my guess half a second. It needs somebody who moves lines in the same tab in that moment. Rare for one sheet, but it will happen with a team that works in sheets all day, and nothing shows it. In my random runs with both together, 4 of 12 and 3 of 4 seeds failed this way (those disturb far more often than people do).

*Fix, in the function only:*
1. Ask for the id column in the answer of the same writing: `includeSpreadsheetInResponse` and `responseRanges` of `spreadsheets.batchUpdate`. Google applies the requests together and returns the sheet as it stands afterwards.
2. Where another id stands in a line we wrote into, put back at once what that line said before, and leave its key out of `sheet_written`, so that the value stays owed.
3. Tell the database about such lines before the next take, so that a run that breaks off in between is not read as typing.
4. Add a test with a line deleted at the write request, for payments and for tasks. `docs/08`, "Known limit", names only a cell that is typed over; it should name this case.

### W-2 Major. A line cut and pasted while the panel has a change for it counts twice

`google.places` reads only the ids. When the visible cells of a line are cut, its hidden id stays behind. The panel then writes its value into the empty line, which looks like a line that is "not complete" and not like one that is gone. So the pasted line is not asked about.

Steps: a payment of 300 without a reference; the panel makes it 3,000; between our first reading and the reading of the places, its six cells are cut and pasted further down.

```
row 4:  |  | 3000 |  |  |      => Not saved: brand_slug, invoice_number, received_on are empty
row 6: ... | 300 | 2026-12-03  => Saved
panel: 300 and 3000, one payment before; questions: 0
```

The gap here is longer: from the first reading until the places are read, with all the saving in between. The random run found it with a task (seed 774007), and it doubled that task the same way.

*Fix:* read the whole tab again instead of only the ids, and write a value only into a line whose own cells are still the ones of the first reading; the rest stays owed. The function already does this before it writes ids. Also count a line as gone when none of its needed cells is left.

### W-3 Major. "This one, corrected" keeps the old amount

When the line still has its hidden id and that id belongs to a tab of another sheet, the answer "this one" links the payment but drops the correction, and writes the old amount over it in the sheet. The page has just said: "What differs is changed in it."

Steps: a payments tab of Finance is taken off. The file is copied, 900 becomes 905 and 950 becomes 955 in the copy, and the copy is connected for another person. Every question is answered rightly.

| Copy taken on by | Panel afterwards |
|---|---|
| the same person | 500, 905, 955 |
| another person | 500, **900, 950**, and "Kept what the panel has for amount_inr, which was changed there too" |

The reason given is not true: nobody changed it in the panel. The same happens when a whole line is moved with its id from one connected payments sheet to another. Without the id the correction is taken. The copy for another person is new with 050000; before, its rows went over.

*Cause:* in `sheet_rows_take`, the row that had the record is looked up with `x.row_key <> v_key`. Here it has the same key, in another tab.
*Fix:* compare tab and key together: `(x.tab_id, x.row_key) <> (p_tab, v_key)`.

Invoices know each other by their number, so there is no question at all: 2,500 typed in such a copy goes back to 2,000, with the same words.

### Minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| W-4 | A copy that is connected for another person doubles the tasks that were changed in it | "Rev beta" and "Rev beta, second cut"; one with another priority twice. With the same person: none | for ids of a tab that was taken off, ask, also when it was somebody else's. Until then choose the new person on the same tab; that works |
| W-5 | Rest of V-2: two lines are said to be the same payment, the first is deleted, a look, and it comes back by undo. The second is then saved as new, against the answer | `600 + 610 + 900`, no question | keep the mark "said" when that record is among the choices again |
| W-6 | The short name of a client the person may not open is written into their sheet when a task they can read is moved to that client. The panel itself hides it | the Team Lead's sheet says `sample-skincare`; the brand is "not readable" for them | in `sheet_outbox` and step 4 of `sheet_rows_take`, leave a reference alone that the person may not see |
| W-7 | Wrong words: a payment said to be "this one" and cancelled meanwhile is described as one "that another row has by now". The question comes back until somebody says "another one" | nothing is saved wrongly | say that it was cancelled |
| W-8 | The page promises "What differs is changed in it" also when another sheet that runs has the payment. Then the panel's amount stays | 550 becomes 500, the line says so | another sentence for that case |
| W-9 | Copies with the same id, just after the panel wrote, cost one call each | 3,000 rows, 50 copies: 51 calls, 15 s in all. 300 copies did not finish in the minute I gave them | one call for all of them |
| W-10 | The random test does not see that the older value of the sheet wins over the panel | 0 of 8 seeds | note who changed the cell last. It should also work during a look; `myfuzz` in part 3 did |

---

## 2. V-1 to V-5, and rights

**V-1 is closed.** Asked as all 14 people after each of these: another role; another role and back; the person left; the tab stopped by them and by a run; the file taken off; the tab given to the Sales Head; the tab given to a Team Lead who reads no payments; a client taken away from its Account Manager.

- Nobody was shown a choice they cannot open. An answer from a page that was still open is refused each time (42501).
- The Team Lead sees one question without a record. The Founder and the Business Head see it whole, and only while the tab runs.
- After the client was taken away, new words of its issue came neither into the sheet nor into the messages.
- Names inside a visible record: people can be read by everybody who is signed in, so nothing is told there. Clients: not in the questions, but in what is written back (W-6).

**V-2** closed but for W-5. **V-3** closed: 500 as 550, another date with the same reference, and 700 with another date were asked about. A line with both another amount and another date is saved as new, which is reasonable. **V-4** closed: seed 940009 passes, and with only that fix taken out it fails with the words of the last look. **V-5** closed: a lost change was noticed in 8 of 8 seeds.

**Functions**

- `anon` may call none of the 81 sheet functions, and has no use of the schema `private`. All of them have a fixed search path.
- Signed-in people may call only what the page needs. The eight hidden columns, `held_text` among them, are closed.
- The role and the claims were put back after 18 kinds of rows (saved, waiting, refused, asked, a secret, a bad amount, checking only), and after an error that ends the whole call.
- **20 to 24 is justified.** The four new ones are two pairs around `sheet_visible`: to the person and back. All are for the transaction only, and the function has no rights of its own.
- To harden, not a fault: `private.sheet_answer_take` and `private.sheet_texts` trust the list of records they are handed. They are out of reach as long as `private` is not an exposed schema, which is so in `config.jsonc`. Look at that setting once in the real project.

---

## 3. What I ran

| What | Result |
|---|---|
| Builder's random test, my seeds: 775001 to 775040 (50 steps), 776001 to 776015 (60, `--plain`), 777001 and 777002 (150 rows), 771001 to 771004 (40) | all 61 pass, each for payments and tasks |
| Fixed seeds 940009, 80022, 941005 | pass |
| My variant, somebody works and the panel changes things during a look, but not at the moment of writing: 774001 to 774060 | 56 pass (1,148 and 1,038 times). 774007 is W-2; 774021 and 774023 leave a stray value in an emptied line, nothing saved wrongly; 774019 is a fault of my test |
| The same, 773001 to 773024 | 23 pass; 773020 is again a stray value in an emptied line |
| The same, also at the moment of writing: 779001 to 779012 | 8 pass, 4 fail, all of the W-1 kind |
| The same, 773001 to 773024 | 21 pass; 773004 is W-1; 773016 and 773021 were faults of my test, corrected, and pass |
| The same, 774001 on | stopped by me after the first failures: 774002, 774003, 774004, all of the W-1 kind |
| `sheets/04_rights`, `sheets/03_review`, `threads/08_claims` | 48, 181, 15: all pass |
| GitHub run 52679517361 on 10cd195b | finished, all seven jobs green |

**Four faults put in**, on the same database, one at a time. After each the function was put back, and all functions, rights, policies, columns and indexes were compared with before: the same. I did not build the database anew for each.

| Fault | Noticed |
|---|---|
| The fix of V-4 taken out | 0 of 8 seeds by chance; seed 940009, which CI runs, yes |
| A typed amount or title left out in 1 of 6 cases | 8 of 8 |
| No question in 1 of 8 cases | 8 of 8 |
| The older value of the sheet wins over the panel, for half of the records | **0 of 8** (W-10) |

**Speed**

| | Time | Slowest call (limit 8 s) |
|---|---|---|
| 5,000 payments taken over | 38 s | 1.2 s |
| Next looks, nothing new; the whole sheet sorted | 0.1 to 0.4 s | 0.1 s |
| Another sheet, 1,000 of them without ids and with other amounts | 17 s, all 1,000 asked, none counted twice | 2.2 s |
| 3,000 rows, 1,500 deleted, then 60 new | 0.3 and 1.2 s, all 60 asked | 1.0 s |
| The page with 100 questions and 1,036 records | 0.7 s | |

---

## 4. The update

- **Older migrations:** all 208 are the same, byte for byte, as in b01fd191. Two are new.
- **The start:** a database with the 208, six files, 32 sheet rows, 14 payments, 52 tasks and 2 issues, filled through the installed function. Among the rows: held, waiting, asked, answered "the same" and "another one" but not taken yet, and a tab that was taken off.
- **050000 without 040000** refuses and changes nothing. So does either one started twice.
- **After both** (0.3 s each) every table of six schemas has the same rows. The only difference is one more line in `private.live_marks`, the signal for open pages. The three new or changed columns of `sheet_rows` were left out of that comparison and looked at by hand.
- **The updated and a fresh database** have the same functions, rights, policies, columns and indexes.
- **Running tabs go on.** Held rows stay held. An answer "another one" that was not taken yet is asked again, which is safe.
- **New function, old database:** ordinary tabs go on. A tab whose rows have ids already, which is a copy, cannot start (`sheet_is_copy` is missing); nothing is saved from it, and it is tried again.
- **Old function, new database:** nothing lost or doubled. A copy is started instead of stopped, but its payments are asked about. 10 random seeds pass.

Order: 040000, 050000, the function, the page.

---

## 5. The answers

**May the update be installed? Yes.** It loses nothing, and what is installed now is worse in every point but one: W-3 for a copy that goes to another person.

**(a) Clients, tasks and issues.** Not for daily work before W-1 and W-2 are fixed. Both changes are in the function; W-1 may need one small call in the database.

- *What is possible now:* to load real clients, tasks and issues once from a sheet, while nobody else works in that file, and then take the tab off. Both faults need somebody who moves lines at that moment.
- *After the fix:* yes, after steps 1 to 5 below on a real sheet.
- When a sheet goes to another person, choose that person on the same tab. Do not connect a copy (W-4).

**(b) Payments, invoices and contracts.** Not before W-1, W-2 and W-3 are fixed and looked at again, and steps 1 to 8 went well. Changing amounts only in the sheet and never in the panel would keep payments and invoices clear of W-1 and W-2, because the panel then writes no values into those lines. That is a rule for people and not a safeguard, so I would not rely on it.

**On a real sheet, with made-up rows:**

1. Upload both workbooks, share, connect, take over.
2. Sort in three ways: the whole sheet, by a filter from before the take-over, only a marked part.
3. Cut, paste, delete, undo, drag down and insert, as an ordinary editor. Compare the number and the sum with the panel after each step.
4. Change a cell: how long until the panel has it?
5. **New, for W-1 and W-2:** for ten minutes one person changes amounts and dates in the panel while another one inserts, deletes, sorts and cuts lines in the same tab. Then compare every line with the panel.
6. Change an amount in the panel and put the old one back at once.
7. Make a copy, change two amounts in it, take the first one off, and connect the copy: once for the same person, once for another (W-3).
8. Restore an older version.

---

## 6. Not checked

- The real Google. Its reference says that changes "may be altered with respect to collaborator changes"; whether it moves our writing along with an inserted line has to be seen in step 5. I assumed that it does not, as the code does.
- The real Supabase project, Deno, the page in a browser, the whole suites (GitHub ran them).
- W-1 with contracts: possible by the code (the panel fills `gst_rate` and `payment_terms_days` in a new line), not run.
- Two database sessions at the same moment.
- Restoring an older version of the file, other than by the undo of the random test.
- References inside records of every kind: 24 kinds had no rows in my probe for W-6. Clients in tasks and projects were seen.
