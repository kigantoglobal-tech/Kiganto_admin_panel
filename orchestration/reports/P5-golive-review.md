# P5 go-live load: security and QA review

Branch p5-golive, head 2c204328, against 4d4e8b00. 27 December 2026. The reviewer built nothing here and changed only this file. Results come from a private database (`kdb-glcheck`, 156 migrations, fictional data, removed afterwards). "30" is `20261227030000_18d_import_messages.sql`, "31" is `20261227031000_43_first_days.sql`.

**Result: FAIL, because of G-1**: a client can lose a monthly report without a word. The fix is one line and was tried. Nobody gets access they should not have through this change.

| # | Severity | In one line |
|---|---|---|
| G-1 | Medium, wrong data | A contract loaded after the 15th takes away the report of a client who was in the panel already |
| G-2 | Medium, wrong data | A second upload still doubles past brand members and covers, although the README says no row comes in twice |
| G-3 | Low | "#1042" is taken for a spreadsheet error, so such a contract, invoice or reference cannot be loaded |
| G-4 | Low | The new double check and the member check refuse some real rows |
| G-5 | Low, from before | `tasks.csv` and `requisitions.csv` can be loaded by nobody |
| G-6 | Low, from before | The stored hash of a small `people_private` file lets others confirm a guessed value |
| G-7 | Low | With a new Team Lead, the board shows the former one's missing weeks as "Not due" |

## Findings

### G-1 (Medium): a monthly report disappears

**Where.** 31:66 takes `min(c.imported_on)`. `min` leaves out contracts typed in the panel, because they have none.

**Steps.** A client with a contract typed in January. On 20 April another contract of theirs is loaded. `private.monthly_reports_tick` run on 2 April, 2 May and 2 June makes the reports for March and May. **April is missing.** Without the loaded contract April is there. No alert follows, because `client_report_not_sent` looks only at reports that exist. The same happens in the go-live month, when one contract is typed first and another is loaded after the 15th.

**Fix, tried.** `min(coalesce(c.imported_on, v_month))`. March, April and May are there, and `imports/golive` (42) and `alerts/11_client_report_rule` (23) still pass. Two loaded contracts and a returning client whose old contract was loaded earlier are right already.

### G-2 (Medium): what a second upload still doubles

The same file, loaded twice, sheet by sheet (QC lists, KPI targets, creators and SEO sheets were not tried):

| Sheet | Second time |
|---|---|
| `brand_members` with a `to_date` (with or without a department) | **doubled**: 30:261 and the unique index look only at members without an end |
| `delegations` that cover two or more things, written in another order than a, b, c ("approvals;alerts") | **doubled**: the guard sorts the list before it is stored, 30:210 compares it as typed |
| `invoices` without a number, with a `period_month` that is not the 1st | **doubled**: stored as the 1st, compared as typed |
| `payments` without a reference | doubled, but the check asks about it, as before this change |
| contacts, links, deals, calls, growth plans, proposals, projects, milestones, task templates, Studio items, competitors, client issues, posts, contracts and their services, scopes and their lines, numbered invoices, social accounts, costs | refused |

The check does say "This same file was loaded on ..." for the doubled ones, but the file passes. `templates/import/README.md:7` promises "no row comes in twice".

A row that somebody corrected in the panel is also new again: contact Anu with a new phone number, then the old row by itself, gives a second Anu. In the whole file the other rows stop it.

**Fix.** Members: also refuse a row with the same brand, person, department, `from_date` and `to_date`. Covers and invoices: bring `covers` and `period_month` into the stored form before comparing. README: add "unless the row was changed in the panel".

### G-3 (Low): values that begin with #

**Where.** 30:35, `^#[A-Z0-9/]{2,12}[!?]?$`. Refused with "leave the cell empty when there is nothing to fill in": `#1042`, `#A12/25`, `#998877`, `#DIWALI`, `#OOTD`, `#SALE!`.

A contract numbered `#1042` cannot be loaded at all: with the number it is refused, and without it the sheet says the number is required. For a payment reference the advice makes people delete a real value.

**Fix.** Name the errors there are: `#N/A`, `#REF!`, `#NAME?`, `#VALUE!`, `#DIV/0!`, `#NUM!`, `#NULL!`, `#SPILL!`, `#CALC!`, `#ERROR!`.

**Other values asked about:**

| Value | Answer |
|---|---|
| Hindi and Tamil, also with "??" at the end; `+91 98765 43210`; `a.b+news@...`; `a@sub.example.co.in` | taken |
| "NA" or "Na" as a name, display name or city | refused; a person or brand with that name must be entered in the panel |
| "-" alone in a note | refused; empty is right there |
| `1E10`, `7E123` as an employee code or reference | refused as a number cut short; rare, and correct for phone numbers |

### G-4 (Low): real rows that are refused

30:210 compares only the filled cells and also finds archived and closed records. One refused row stops the whole file. Run:

- a contact with only a name, when another contact of that name has a phone number;
- a contact who was archived in the panel: "is there already", though no list shows them;
- a new deal of a company whose deal was lost, when the file has only company and source;
- a past membership (with `to_date`) of somebody who is on the brand now: "this person is on the brand already" (30:261).

One more filled cell gets the first three through; for the fourth there is no way but a department. **Fix:** leave out archived contacts, links and competitors and lost deals, and ask the member question only for rows without `to_date`. Two rows that are equal in every cell are refused too; that is right for a load.

### G-5 (Low, was so before): two sheets nobody can load

`tasks_insert` wants `assigned_by` and `requisitions_insert` wants `requested_by` to be the uploader. Neither is a column of the sheet, and nothing fills them. As the Founder and the Business Head every row is refused with "you may not add this row: it is outside what your role may write". The README lists both for them. docs/12 has tasks typed in the panel, so the first day does not need them. **Fix:** fill both columns with the uploader during an import, or take the sheets out of the list.

### G-6 (Low, was so before): the hash of a private file

`imports.file_sha256` is a plain hash of the file's content, and the Founder, the Business Head and the Portal Admin can read it. For a file with one person and only a date of birth, the Business Head's reading of the hash and a try of every day from 1965 to 2005 gave the right date. A normal file with phone numbers and names cannot be guessed. **Fix:** do not grant the column to signed-in people, and let `import_rows` and `import_seen_before` read it through a definer function.

### G-7 (Low): a Team Lead who is replaced

31, `weekly_summary_board`: the question is asked about today's lead for all past weeks. A lead of 150 days with five missing weeks was replaced by one who first signed in yesterday: the five weeks turned from "Summary not submitted" into "Not due". Submitted weeks stay. The KPI asks for the lead of that time (read, not run). **Fix:** say "Not due" only from the day the present lead has the department, or accept it and write it in docs/02.

## The five questions

1. **Learning about hidden records: no.** `private` and `work` are not in the API, so only the messages count.
   - `import_row_there` answers the Founder and the Business Head, and Finance for invoices; false for everybody else.
   - A hidden brand and an unknown one get the same words, tried as Account Manager, Team Lead, Operations Head and the Portal Admin. Brand names tried by the Portal Admin and an Account Manager: one answer, taken or free.
   - `sign_in_address_problem` names the allowed domains only to those who may load people. `import_seen_before` and `brand_notes` read as the uploader.
   - **`people_private`:** a file with five kinds of mistakes and marked values, then a good one: no value in a message, in `imports` or in the audit log. The hash is G-6.
2. **Doubles:** G-2 and G-4.
3. **First days.**
   - `first_sign_in_at` cannot be set by anybody signed in, on insert or update (tried as six roles). Only the sign-in writes it, once.
   - Unlinking an account changes nothing once the person has signed in.
   - Somebody who never signs in owes nothing for ever, and for a person loaded as "active" no alert comes. This is written in docs/02 (as a user question), the runbook and the guides; the Portal Admin's Home lists them.
   - An update written in the past still counts in the KPI, also without a sign-in. An account from before with no sign-in day counts from the start.
4. **Reports:** G-1. **Invoices:** issued today or earlier is sent on that day, with a due day; issued later and credit notes are not sent; part paid and paid follow from the payments. There is no way to load a cancelled one. Loading sends no notice. `invoice_unpaid` then speaks of each open one that is past due, a pro forma too; that is the purpose, so only open invoices belong in the file.
5. **Cells:** G-3.

## Also looked at

- The import function: separators, empty columns, invisible spaces and lost letters are handled as the tests say. The joiners that Indian scripts need are kept. Its tests were read, not run.
- 2,000 people with an unknown manager take 13.5 s to check, 2,000 contacts 4.8 s; the limit is 60 s.
- Tests run: `imports/golive` 42, `imports/payments_scopes` 83, both pass. The rehearsal script, the full suite and the browser tests were not run.

(First look: FAIL.)

# Second look

Head bb06eca5 against e8c3a636, 27 December 2026. 156 migrations on a fresh private database, removed afterwards. "30" and "31" are the same two migrations, changed where they stand.

**Result: PASS.** G-1 to G-7 are closed. One new Low point, S-1, which does not hold anything up.

## S-1 (Low): two people load the same file at the same moment

30:220 `private.import_twice` sees only what is committed, and the lock in `import_rows` (`20261223100000_18_imports.sql:579`) is per person. Run: the Founder and the Business Head checked the same two contacts and applied them half a second apart, in two sessions. Both files were applied, and both contacts are there twice. One person alone is refused as busy. It was so before. **Fix, not tried:** when a file is applied, also take a transaction lock on the name of the sheet.

## 1. The first findings again

| # | Result |
|---|---|
| G-1 | Closed. Typed in January, another loaded on 20 April: March, April and May are there. The same for one typed only and for two loaded |
| G-2 | Closed. All rows of the first look, and wide rows with nearly every column for 12 sheets: only payments without a reference come in again, and they ask |
| G-3 | Closed. `#1042`, `#A12/25`, `#998877`, `#DIWALI`, `#OOTD`, `#SALE!` are taken |
| G-4 | Closed. A contact with only a name is taken, with a note. A new deal of a lost company and the past time of a present member are taken. An archived contact: seen in the builder's test, because my own step failed on a mistake in the probe |
| G-5 | Closed. Both sheets load for the Founder and the Business Head |
| G-6 | Closed, see 4 |
| G-7 | Closed. Seen in the builder's test, which sets the audit log back in time; my database has no older entries. With today's entries only, the weeks before a lead was named say "Not due", before and after a change |

## 2. The trigger `import_twice`

- **Outside an import: nothing.** Two equal links as the Business Head, two equal tasks as a Team Lead, and an equal link in the same transaction right after an import were all added. It asks for the sheet that is being loaded and for its own table. The setting belongs to one transaction, so another import or a job does not see it.
- **What it tells.** It runs after the policy of the table let the row in, so the Portal Admin gets the refusal and not the answer. Those who load these sheets read them whole. An Account Manager, who loads brand members, gets as far as the question only for a client they can open.
- **Two equal rows in one file:** the second is refused with its row number.
- **2,000 rows, one check:** contacts 3.8 s, tasks 6.1 s, deals 6.0 s, invoices 6.4 s, posts 18.4 s. An unknown manager in 2,000 rows of people: 11.4 s. The limit is 60 s. Tables that already hold many thousand rows were not tried.

## 3. Who gives the task

- The uploader is filled in only inside `import_rows`, for these two sheets, after the import row was found to be the caller's own and of that sheet.
- `assigned_by` as a column of the file is refused ("is set by the system"); `assigned_by_work_email` and `requested_by_work_email` are no columns.
- Nine other roles cannot start a file of tasks. A Team Lead and an employee with an import row made for them by hand are refused. The Portal Admin may start one, and every row is refused by the policy.

## 4. The hash

- **Reading, filtering and `select` of the whole row** on `imports`: refused for the Founder, the Business Head, the Portal Admin, HR and Finance. The other columns answer.
- **Audit log:** new entries are masked when written. An entry from before, put in by hand, comes out masked through `audit_images`, the only way to it for signed-in people.
- **Being told:** `import_seen_before` speaks of one's own files, and to the Founder and the Business Head of everyone's but `people_private`. `import_is_file` answers only for one's own import. Neither is in the API.
- **Loading still works,** checked and applied: the Founder, the Business Head, HR, Finance, the Head of Sales, an Account Manager and the Portal Admin. The page and the import function name their columns and do not ask for the hash (read, not run).

## 5. The changed pins

| Pin | Change |
|---|---|
| Hidden columns (45 to 46), masked columns, column matrix of `imports` | tighter: the hash is hidden and masked, and nobody can even address it |
| Portal Admin's audit tables | equal: lets through this one column by name, which is masked |
| Record tables that hide a column | `imports` is let through as a table, as three others are; the pin of the 46 hidden columns still catches a new one |
| Definer list of the import | equal: `import_row_there` is gone; the two that compare the hash and the trigger function came. The trigger function can be called by nobody |
| Triggers of `brand_members` | one more, after insert, which only refuses |
| `work_updates` | only its data: the lead has led for years |

None is looser in a way that lets something through.

## Tests

12 files, 691 tests, all pass: the five of `imports/`, `rls/01`, `rls/03`, `rls/qa_p1t04b_probes`, `triggers/audit`, `triggers/qa_p1t05_probes`, `triggers/work_updates`, `alerts/11_client_report_rule`. No mutants. The rehearsal script, the full suite and the browser tests were not run.

PASS

**S-1 fixed by the coordinator (27 December 2026):** whoever applies a sheet holds a transaction lock on its name. Tried with the Founder and the Business Head in two sessions, one second apart: the second waited, was refused with "is there already", and the contact is there once. Pinned in imports/golive.test.sql.
