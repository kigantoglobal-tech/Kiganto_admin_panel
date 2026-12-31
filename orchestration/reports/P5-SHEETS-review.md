# P5 review: Google Sheets, Live, Brevo

Independent review, 28 December 2026, branch p5-rev2 (d8ada813). Nothing was fixed or committed.
Left out, because the coordinator is correcting them: the missing lines in `alerts.rule_tables` and the time limit of the two live jobs.

| Part | Verdict | Findings |
|---|---|---|
| Google Sheets | **FAIL** | 1 blocker, 6 major, 7 minor |
| Live | **PASS** | 1 minor |
| Brevo | **PASS** | 2 minor |

How it was tried: private database `kdb-rvs` (201 migrations), probes in transactions that were rolled back, but for the race (S-2), which needs two connections. The functions ran under Node 26 with the made-up Google of the existing tests. In the probes `row(tab, id, number, cells)` calls `sheet_rows_take` as the service role, as `sync-sheets` does; person 1 Founder, 2 Business Head, 8 Account Manager, 9 Team Lead, 10 employee, 13 Finance, 14 Portal Admin.

---

## Google Sheets: FAIL

### S-1 Blocker. A row that loses its hidden id is saved a second time; rows that move without it overwrite each other's records

`sheet_find` skips every record that a row of this tab already stands for, also when that row is empty, gone, or no longer in the sheet. For a kind without a unique key (payments, tasks, client issues, blockers, calls and others) the row is then new. The function only looks at the id, never at whether the content is one it knows.

Cells of a row cut and pasted lower down (the id stays behind, because it is hidden):

```
function: sent: 03=A   known before: 01=A 02=B
database: 5b row 2 empty | gone      5b row 10 | saved
          issues named "Logo wrong": 2
```
The id column emptied, a payment of 500 rupees on an invoice of 1,180:
```
6d         | saved
6d id lost | saved
6d payments| 2 | 100000      (paise: counted twice)
```
The 1,000 rupees were counted against that invoice. (Typing the amount of a sent invoice down to 1 rupee is taken too, but Finance may do the same in the panel, so it is no finding.)

Rows sorted, or cells moved up, without the hidden column:
```
function: sent: 01=C 03=A
database: 6b tasks | row a: "Task one" -> "Task two"  | row b: "Task two" -> "Task one"
```
The history, remarks and files of one task now hang on the text of the other, and both rows say "Saved". For client issues a guard happened to refuse it.

How easily it happens: cutting and pasting cells is everyday work, and the owner of the file can always empty the column. The columns are protected with only the panel as editor (`sheet.ts`, `ours`). I expect Google to refuse a normal editor any sort or row deletion that touches a protected column, which would push people to sort without it. **That is from memory and not proven**: a search found no page of Google on it. Try it on the first real sheet, because `docs/training/google-sheets.md` tells people to sort and to delete rows.

Smallest fix, both halves:
1. `handler.ts`, where ids are given: match by content first. A row whose hash equals the known hash of an id that no longer stands on that content takes that id (and it is written back), before a new id is made or a changed row is sent. The hashes are already there (`begun.rows`).
2. `sheet_find`: do not skip a record whose row is `gone` or not in this reading; give it back.
Protect the two columns with a warning only, so that whole rows can be sorted and deleted.

### S-2 Major. Two runs that overlap save the same new row twice

`sheet_rows_take` takes no lock, and the lease of 2 minutes is never renewed. Two connections, the same 20 new rows with the same ids, at the same time:

```
 tasks | titles | rows
    21 |     20 |   20
```
(Only 21 because the second one waited and then ran out of its 4 seconds.)

It can be reached: three files are handed out at once with one lease, and the 45 second budget is not looked at between them. Made-up Google, first take-over:

```
4s a call: rows of file 1, 2, 3 handed over at 36s, 76s, 116s   (lease 120 s)
5s a call: rows of file 1, 2, 3 handed over at 45s, 95s, 145s
one file, 14s a call (limit 15 s): rows after 126s, let go after 154s
```
The late run then also ends the lease of the run that came after it (`sheet_file_done`).

Smallest fix: `perform pg_advisory_xact_lock(hashtext('sheet_rows_take'), hashtext(p_tab::text))` at the top of `sheet_rows_take`, before a row is read. Also look at the deadline between files and give the rest back.

### S-3 Major. The first take-over makes a Portal Admin, HR or Finance out of a row nobody was shown

The code says that the person "looked at the rows and pressed the button". The check shows the first 20 rows, and the take-over reads the sheet again, as it is then. Whoever can edit the sheet adds a row below, or after the check. A tab that acts for the Founder, status `first`:

```
2a founder         | refused: may not write this in the panel
2b business_head   | refused
2c portal_admin    | saved
2d hr              | saved
2e finance         | saved
evil.pa=portal_admin/active, evil.hr=hr/active, evil.fin=finance/active
```
Through the Business Head's tab HR is held back rightly (`role=employee`, the Founder decides).

Smallest fix: refuse the powerful roles in the first take-over too (drop `not v_quiet` in that condition), and give them in the panel. If the user wants them in the load: save such rows only when their hash was in the check the person saw.

### S-4 Major. A live sheet still hands out rights by another way

Roles are kept out of a live sheet on purpose. These, on tabs that are `live` and act for the Founder, are not:

```
1g sign-in email of a Finance person who has not signed in yet | saved    attacker@kigantoglobal.test | finance
2k2 delegation Founder -> an employee, covers approvals        | saved
2k4 delegation Business Head -> a Team Lead, covers approvals  | saved
2j allowed email domain gmail.com                              | saved
```
The Founder may do all of this in the panel, so row security is not broken. But whoever can edit the sheet gets it by typing, which is what the rule about roles was made against. The first one is a role given away: sign-in links by the work email.

Smallest fix: beside the rule for `role`, refuse in a live tab a change of `people.work_email`; refuse new or changed rows of `delegations` and `allowed_email_domains` ("in the panel only").

### S-5 Major. A Team Lead's sheet rewrites a daily update that its author handed in

The exception asked for is to hand in an update. It also changes one that is there, in the author's name:

```
4a the employee hands in himself in the panel     completed = "My own words"
4b the same row in the Team Lead's sheet          | saved
4c the sheet says something else                  | saved
now   | Did nothing all day | submitted | updated_by 10 (the employee)
audit | update | actor 10 | Google Sheet "Team upd", tab daily_updates | Did nothing all day
4d the Team Lead directly in the panel            | 0 rows
```
The audit log names the employee as the one who wrote it, and the sheet, but not the person the tab acts for.

What holds: not for the own manager, the Founder, another team, a future day, or somebody who left; a row cannot be moved to another person.

Smallest fix: when the update is submitted, and the author is not the person of the tab, and `r.record_id` is null or the update was not handed in by this tab: refuse ("handed in already by its author"). Put the name of the tab's person into `kiganto.source`.

### S-6 Major. A refused password, card or PAN number is stored in the database

The row is refused, but step 5 keeps all cells of it in `sheet_rows.seen`:

```
3a | refused | Not saved: summary: looks like a password or a code; never write one in a sheet
3a stored | {"summary": "Login password: hunter2secret", ...}
3b stored | PAN is ABCDE1234F
```
No signed-in person can read that column, but G-07 says never stored, and it goes into the backups. It is overwritten when somebody corrects the cell, and stays for good when the row is taken out instead (`gone` keeps `seen`).

Smallest fix: leave the cells that `sheet_forbidden` refuses out of what is written to `seen` (the hash is enough to know the row again), and clear `seen` for rows that go.

### S-7 Major. One tab that Google does not let us write in holds up every tab after it

`oneFile` works through the tabs in one go; an error in one ends the file. Tab 1 refuses writing (somebody protected a range), tab 2 is fine, five looks:

```
tabs begun: 1,1,1,1,1   errors: http_400 x5   taken: 0
```
Tab 2 is never read. The page then says "Google could not read this file. Is it a Google Sheet?", which is not the reason. A database call that fails for one tab does the same (`internal_error`, every look).

Smallest fix: catch the error for each tab, go on with the next, and report the file as failed at the end (but for a refused key and the limit). Say of a refused write that the panel may not write in the sheet.

### Minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| S-8 | Aadhaar and card numbers without spaces, as a number, a PAN in small letters, an account number with IFSC are taken as text | 3c to 3g: `saved` | digits without spaces with their check digit; `(?i)` for the PAN; the pattern of an IFSC code |
| S-9 | Headings that are let through: "A/C No", "Card No.", "Login", "Credentials", "UPI id". Such a column is not read, so nothing of it is stored | list in probe p3 | add the words |
| S-10 | A limit reached on one file marks the others of that batch as failed too; three times, and the Portal Admin is told that they cannot be read | `1:rate_limited 2:rate_limited 3:rate_limited` | give files that were not tried back without an error |
| S-11 | "Loading...", which Google shows while a formula works, is saved as the text of a cell. `#REF!`, `#N/A` and the like are refused, as they should be | 4q: `saved` | refuse it with the others |
| S-12 | A file the whole company can write in is taken for every kind that is not private, and when Google does not say who can open it, the rule about "everybody with the link" is silent. The page asks the person to look, but shows neither | `sheet_shared_wrong(null, 'people')` and `{"domain":"writer"}`: null | stop `people`, `delegations` and money kinds for "the whole company", and say "Google does not say who can edit this" |
| S-13 | Two columns that change places between reading and writing: the value lands in the wrong column, and is read back as a change | P6: `["title","my notes","brand_slug"], ["A","from-panel","demo"]` | read the first row again together with the id column |
| S-14 | A cell typed in the second between reading and writing is overwritten by the panel's value | P5: `cell now: from-panel` | known limit; say so in the training page |

### What holds

- **Nobody from outside.** All 13 functions of the run are closed to anon and signed-in roles, the tables to every write by hand. `sync-sheets` takes only a fresh signed call. A wrong token, an old channel and a sheet taken off do nothing, and all get the same answer.
- **Nobody lends rights.** The Portal Admin chooses a person but cannot start the tab. A person who left, or has another role, stops it: `stopped`, also in the middle of a run, and nothing goes out.
- **Approvals and audit fields.** Own approval of a task, a requisition decided in a sheet, `created_by`, `assigned_by`, `id`, `approved_at`: refused or not a known column. New Founders and Business Heads are refused. An id copied from another tab is only a new row there; it does not reach the other record.
- **Both sides.** The panel's newer value stays; a fee that the panel has is not overwritten by a new row. An Account Manager changes no fee. Nothing is deleted.
- **Mistakes.** An empty reading stops the tab instead of clearing it. 5,000 rows cleared: marked `gone`, 5,000 records stay, and the rows come back to the same records. 5,000 rows took 26.8 seconds in the database for a small kind.
- **Formulas.** A text that begins with `=`, `+` or `@` goes back as text, never as a formula.
- **Key.** Read from the Vault for each run, by the service role only. A half pasted key gives `http_401` in the log and in `sync_runs`, nothing of the key.
- **Private kinds.** Messages about wrong cells in `people_private` and `people_costs` name the rule, never the value; that is all the Portal Admin can read.
- **Google away** (the waits read in the code). 403 and 404 are short codes on the file with words for the page; the wait grows to 15 minutes and the file recovers by itself. The Portal Admin is told after three.

**The widened pins are justified.** `t07_attach_and_config` names exactly two functions and checks that they only go down to `authenticated` and back, run as their caller, and are closed to signed-in people; `08_claims` counts their settings and that each is for the transaction only. Both pass (10/10, 15/15). They do not see S-3 to S-5, which are rules inside the function.

---

## Live: PASS

- **Hints.** `can_join_live_topic` gives each role the pages of its menu and nothing else; an empty name, null, capitals, `%` and a longer name are refused. The hint is empty. No policy lets a browser send. Requests to HR, reviews, scores and private details are in no page's list.
- **`latest_changes`.** Lines for the Founder and the Business Head (5 and 5), none for roles 3, 9, 11 and 14. The list of tables leaves out `hr_requests`, so a complaint about the Business Head cannot appear; also reviews, scores, private details and costs. Every table in it is one the Business Head reads.
- **A write is never refused.** With the table of the marks taken away: `WARNING: live_mark: a change of client_issues was not noted (42P01)`, and the issue was saved.
- **One broken rule.** Two rules made to fail: both named in a warning, the others ran, and the alert of the new issue was raised.
- A regular run waits for the live one; it is not skipped.

| # | Minor | Smallest fix |
|---|---|---|
| L-1 | The pause while a file is loaded looks only at `imports`. A first take-over of a big sheet writes none, so alerts about half a load are raised and cleared again (read in the code, not tried) | count a tab in status `first` as loading in `private.live_file_loading` |

---

## Brevo: PASS

- **Token.** 32 characters or more, compared in constant time, before the body is read; without a secret every call gets 401.
- **Replay and foreign ids.** The same event twice, an unknown id, a wrong kind and an odd shape change nothing. An event cannot make anything be sent: after a bounce `dispatch_claim` gave out nothing (`claimed again? 0`).
- **No email twice.** One key for one message and address, kept by Brevo for 30 minutes; the tries of a notification end within that time. A client's report without an answer is left to a person.
- **Right contacts** (read in the code, and `triggers/client_reports`). The address is worked out again at the claim (archived, taken off the list, moved to another brand, STOP), and one address gets a report once.
- `delivery/10_brevo` 57/57, `triggers/client_reports` 156/156, `email-webhook` 5/5, `brevo` 7/7.

| # | Minor | Smallest fix |
|---|---|---|
| B-1 | An email that came back loses its time of sending and no longer counts in the 24 hours, though Brevo counted it. Many dead addresses in a day can go over the plan's limit | count `failed` ones with a bounce code in `delivery.email_used` too |
| B-2 | For a notification the address in the event is not compared, as it is for a report (`other address, a notification`: failed) | compare it with the person's work email |

---

## Run

```
kdb test (private database): files=5 tests=259 failed_files=0
  delivery/10_brevo, triggers/client_reports, triggers/t07_attach_and_config, threads/08_claims, look/02_latest_changes
functions under Node: sync-sheets 16/17, sheets-webhook 3/3, email-webhook 5/5, brevo 7/7
  the one that failed compares files outside the folder I had copied to; not a fault of the code
```

## Not checked

- Anything with the real Google, Brevo or Realtime: what an editor can do with the protected columns (S-1), how soon a notice comes, whether Brevo keeps its key after a 5xx.
- The race with the real functions side by side; it was shown with two database connections, and the times with a made-up clock.
- 5,000 rows of a heavy kind (tasks, client issues) in the database; only a small one.
- Deno, the browser tests, `pnpm test`, the full pgTAP suite, `sheets/01_live` and `02_all_kinds` as they stand (their helpers were used for the probes).
- The page Google Sheets was read in part, not opened. Contracts, SOWs and invoices that are typed live follow the rules of a load; I compared that with the CSV import by reading only.
