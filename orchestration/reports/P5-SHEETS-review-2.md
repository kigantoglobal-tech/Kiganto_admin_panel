# P5 review, second look: Google Sheets, Live, Brevo

Independent review, 28 December 2026, branch p5-rev2 at 3f077b7b. Nothing was fixed or committed.
Left out, as asked: the look of the Guide tab, and leads and managers through a live sheet.

| Part | Verdict |
|---|---|
| Google Sheets | **FAIL**: no blocker any more, 4 new major, 5 new minor |
| Live | **PASS** |
| Brevo | **PASS** |

How: private database `kdb-rvs` (205 migrations). New this time: the real `runSheets` over the made-up Google **and** the real database together, each step of the function as a real call, in one transaction that was rolled back. So a probe acts on the sheet, and the result is what stands in `payments` and `tasks`.

---

## 1. The old findings

| # | Now | Proof |
|---|---|---|
| S-1 | **The cases of the first report are gone. Two ways are left: N-1, N-2** | below |
| S-2 | gone | the same race of two connections: `20 tasks, 20 titles, 20 rows` (before: 21). One file at a time; a run without its turn writes nothing (`sheets/03_review`) |
| S-3 | gone | 2a to 2f: all `refused: this person was not among those named and confirmed at the take-over` |
| S-4 | gone | 1g: `refused: the address somebody signs in with is changed in the panel only`; delegations and email domains: `stopped` |
| S-5 | gone | daily updates are no kind, see part 3 |
| S-6 | gone | `3a stored: {"channel": "email", "raised_on": ..., "brand_slug": ...}`: the cell is left out |
| S-7 | gone | tab 1 refuses writing: `1 issue of tab 2`, file `connected write_refused` |
| S-8 | gone, but for "a/c no 50100234567890" without an IFSC code | valid PAN, card and Aadhaar numbers, with and without spaces: refused. Numbers with a wrong check digit are taken now, on purpose |
| S-9 | gone | all but "Beneficiary account" and "Passwort"; such a column is not read |
| S-10 | gone | one file at a time, and a limit is no failure (`connected 0` after four) |
| S-11 | gone | `waiting: the sheet is still working it out` |
| S-12 | gone for people, contracts and money; the page says who can edit | see N-6 for the setup file |
| S-13 | gone | two columns changed places before the write: the values landed under their headings |
| S-14 | stays, a known limit, now in the docs | |
| L-1 | gone for more than 50 rows | `sheets/03_review` |
| B-1 | gone | used before the bounce 1, after it 1 |
| B-2 | gone | an event about another address: `T1 sent, T2 sent` |

---

## 2. S-1: what a row can lose

About 20 cases with payments, each looked at twice more afterwards (not all are in the table). The number is what counts on the invoice.

| What was done | Before | After | |
|---|---|---|---|
| cells cut, pasted lower down | 500 | 500 | right |
| id column emptied / both our columns deleted | 500 + 700 | 500 + 700 | right |
| row deleted and undone / typed again by hand | 500 | 500 | right |
| sorted without the hidden column; cells deleted and the rest moved up | same | same | held, with words |
| two equal payments that are really two | 500 | 500 | the second is asked about; with a reference it is saved |
| whole row copied with its id, copy changed | 500 | 500 + 900 | right |
| row pasted into another file, id and all | 500 | 500 | asked on the page |
| ids of two rows exchanged on purpose | same | same | held |
| an invented id | 500 | 500 | right |
| **id lost and the amount corrected before the next look** | 500 | **500 + 600** | **N-1** |
| **cut, pasted and corrected** | 500 | **500 + 600** | **N-1** |
| **id lost and a reference added, or corrected** | 500 | **500 + 500** | **N-1** |
| **an invented id and another amount** | 500 | **500 + 600** | **N-1** |
| **cut from one file, pasted into another, corrected** | 500 | **500 + 510** | **N-1** |
| **sorted without the id, then every moved row corrected** | 500 + 700 | 550 + 750 | the sum is right, **the records are exchanged: N-2** |

A filter view changes only what one person sees, so nothing reaches the panel. A filter set before the take-over does not cover our two columns, so sorting by it is the "sorted without the hidden column" case.

**On purpose.** Whoever shows and edits the id column gains no right: an id of another tab or an invented one is a new row, an exchanged one is held, and everything is still written as the person of the tab. What they can do is N-1, and stop the changes of a whole tab (N-5).

### N-1 Major. A payment that lost its id and was changed is counted twice

The row is found again only when every cell is the same. With one cell changed it is new, and the old payment stays and counts, because a row that leaves never cancels a record. Nobody is asked, and the row says "Saved".

The advice in the held message leads there too:
```
sorted, held:                                                        500 + 700
one amount corrected, then the ids emptied as the message says:      500 + 700 + 750
```
The same with a task: `2 tasks for one row`. It needs both to happen between two looks (12 to 60 seconds), or while the tab is held, stopped or cannot be read, which can be hours.

Smallest fix: for `payments` and `invoices` (and `proposals`), when a new row names the same invoice, or client, as a record of this tab whose row is `gone`, do not save it but ask, with the question that exists already (`same_as`, `sheet_row_answer`): "Row 2 is no longer in the sheet. Is this the same payment, corrected?" `same` takes that record and writes the change, `other` makes a new one. For the other kinds a word in the row is enough: "saved as new; row 2 is gone".

### N-2 Major. Rows that are held let go as soon as they are edited, and then exchange their records

A row is held while its cells equal those of another row. Whoever goes on working in it changes that:

```
sorted without the id, held                      row 2 -> record of A, row 3 -> record of B
both rows corrected later                        both "Saved"
records: 2 was 50000 now 75000 2026-12-21, 3 was 70000 now 55000 2026-12-20
tasks:   2=B2 (two, more), 3=B1 (one, more)      history and remarks of one under the text of the other
```
While one moved row is still untouched the others stay held, so it takes the last one.

The same without any warning in a big change, because each part of 200 rows is looked at by itself. 260 tasks: rows 6 and 251 changed places, row 6 was edited, 234 others were edited:
```
6=D250 saved, 251=D5 saved      was D5: D5 -> D250
```

Smallest fix, both in the database:
1. Once `held`, a row is let go only when its cells are again its own (`v_text = r.seen`) or when it has no id any more; not because its text changed.
2. Look for moved rows once over all rows of the reading, before the first part is taken (in `sheet_rows_here`, which gets every row already), and mark them there.

---

## 3. The new parts

### N-3 Major. Whoever edits the team's file can have the panel write the value of a project into it

`value_inr` is kept out of the daily workbook. But any editor can add that heading; the panel then knows the column and fills it with the rights of the person of the tab. A tab of projects that acts for the Founder, a project worth 7,77,000:

```
the column in the panel for an employee: not readable
heading added, tab looked at again:      ok = true, the tab stays live
N3b | saved | status=planning, value_inr=777000
```
For a project without a row in the sheet, typing its client and name is enough. The page shows a warning at the next hourly look, but it goes to those who connect sheets, and by then the number is in the file.

Smallest fix: when a tab has a heading of `apart` and stands in a file with a tab of the team, stop it in `sheet_tab_begin` ("What a project is worth does not belong in the file of the team"). At least never write such a column there (`sheet_may_show`).

### N-4 Major. The drop-down lists name every client in every copy

The Guide says that a colleague sees only their own clients, and asks for one copy for each team. `sheet_lists` writes into each copy the clients that the person of the tab sees, mostly the Founder:

```
list in brand_slug: demo-foods, demo-internal-lab, mock-motors, placeholder-fitness, sample-skincare, secret-client, test-threads
an employee sees in the panel: demo-foods, test-threads, demo-internal-lab
a Team Lead:                   demo-foods, test-threads, mock-motors, demo-internal-lab
```
So splitting the file hides nothing, and a client that is only being taken on is named to everybody. The lists of people hold work addresses, which everybody reads in the panel; codes too. The workbooks themselves hold only fixed choices and made-up examples.

Smallest fix: list clients only in the files for setup, deals and money. In the file of the team, only those of the tab's team (`department_id`) or those already written in the tab; else no list.

### What holds

- **Workbooks.** Of all kinds that carry no limit on readers, one column is hidden in the panel from ordinary staff, `projects.value_inr`; it is not in the daily workbook, nor is any other `_inr` heading. The readers of deals, money, costs and private details agree with docs/04 section 3. The private workbook holds both HR kinds; the Guide asks for a copy with the costs only for Finance, and by its code the panel refuses the private tab if Finance can open it (not tried again).
- **Projects in two files.** Known by client and name, capitals and spaces aside: one project, the price from one file, the text from the other (`sheets/03_review`).
- **Names instead of ids.** By handle, `@handle`, `instagram:handle` and `client:network` the account is found (the posts of this probe were then refused for a missing planned day, so none was saved). A post with the account of another client is refused. A website by domain, with or without `https://` and `www`.
- **Daily updates.** Not to be chosen, not to be prepared; a tab made by hand in the database as `daily_updates` or `daily_update_items` gives `stopped`. All the functions of the run are closed to signed-in people.
- **Regular work (`task_templates`).** A Team Lead's sheet: refused for another department, somebody of another team, the Founder, a role without a team, every Account Manager, and moving a template to another team. Who gets it can be changed within the team. The panel's changes to the list of tasks and the time go back and are read again without a loop. A second template with the same words is refused.

### Minor

| # | What | Proof | Smallest fix |
|---|---|---|---|
| N-5 | One row pasted over another holds back every change in the tab, by everybody; only new rows are saved. The person of the tab hears of it after 15 minutes | "a note by a colleague": `Not saved: other rows were moved ...` | hold only the rows that take part when their number is small, or tell the person at once |
| N-6 | The setup file open to an employee, or to the whole company, gives no warning, though `brands` and `ad_accounts` (budgets) are read by few in the panel | `no warning` twice; an employee sees 3 of 6 clients | give both kinds their `readers` |
| N-7 | A time typed in Google is a number (18:00 is 0.75), and `due_time` refuses it: "is not a valid time without time zone". It works only in a cell set to text | T10 | in `sheet_cell`, a number below 1 for a `time` column becomes HH:MM; plainer words |
| N-8 | Two clients with the same domain: a keyword can be given to neither, and the words are ours: "more than one seo_sites row has this domain" | N6 | take `client:domain` too, as for accounts, and say so |
| N-9 | A row whose cells were cut away still says "Saved" in the last column | first case of part 2 | clear the state together with the id |

---

## 4. Run

```
kdb test: files=5 tests=218 failed_files=0
  sheets/03_review 85, delivery/09_recurring_for_everybody 47, delivery/10_brevo 61, triggers/t07 10, threads/08_claims 15
sync-sheets under Node: 22 of 24. The two that failed read files outside the folder I had copied (templates, spec); not a fault of the code.
```

## 5. Not checked

- The real Google: whether sorting takes the hidden column along, whether notes, colours and lists of an uploaded workbook stay, what a restored older version of a sheet does.
- N-1 for proposals, contract lines and scope lines; only payments and tasks were tried.
- The nightly job that makes tasks out of the templates, beyond its own test file.
- The page Google Sheets (list of leading roles, the question about money): its functions were called, the page was not opened.
- Deno, the browser tests, `pnpm test`, the full pgTAP suite.
