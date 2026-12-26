# P4-T11 review: security and QA, round 1

Reviewed: `bbf7e22`, on the merged head `7894146`. The migration, its test, the e2e spec and the three pages are the same in both. Private database `t411r` (121 migrations, seeds), removed afterwards.

**Result: FAIL.** The access rules hold. The search by record does not work (H-1), and four Mediums show or cause something wrong.

## Findings

| # | Severity | Where | What |
|---|---|---|---|
| H-1 | High (QA) | `web/src/app/(app)/admin/audit/_lib/load.ts:157` | A search by record name or number always fails |
| M-1 | Medium (QA) | `private.setting_rule` line 33; `20261225082000_14d_calendar_cron.sql:68` | A reminder time the page accepts is never sent |
| M-2 | Medium (QA) | `private.setting_rule` line 38 | A working day of one minute is accepted; deadlines move by months or raise an error |
| M-3 | Medium (QA) | `web/src/app/(app)/admin/alert-rules/_lib/rules.ts:524` | The sentence of who is told is wrong for five running rules |
| M-4 | Medium (QA) | `web/src/app/(app)/admin/alert-rules/actions.ts:128` | After one's own save of a rule with own steps, the form says someone changed it |
| L-1 to L-8 | Low | below | |

### H-1 A search by record always fails

`rpc("search_records", { q: record })`, but the function takes `p_query` (`15_search_rpc.sql:25`; the palette uses `p_query`, `search-action.ts:39`).

Steps: `/admin/audit`, type `KG-1091`, a brand or a person under Record, Search. The page says "The audit log could not be read. Try again in a moment." Only a full id, a settings key or a rule code works, because those do not go through this function.

Shown by: the arguments the page really sends (`[["search_records",{"q":"KG-7"}]]`); the database (`42883 function public.search_records(q => unknown) does not exist`, with `p_query` it finds 5); and the page's answer to the error PostgREST gives for that (`PGRST202`). I did not send it through a real PostgREST.

`tsc` does not notice it, the unit test's mock ignores the arguments, and the e2e spec searches only by key and by filters. The acceptance row asks for "search by record", so it is not met.

Fix: `{ p_query: record }`, a unit test that pins the arguments, and one search by task key in e2e71.

### M-1 A reminder the page accepts is never sent

The job `kiganto-daily-update-reminder` runs only from 10:00 to 13:45 UTC, which is 15:30 to 19:15 in India. The page and the database accept every time from 00:00 to 23:58 that is before the cut-off, and say "Saved."

Steps: cut-off 20:30, reminder 19:30. All 16 runs of the job that day send **0** reminders; a run at 19:30 would have sent 12. The same holds for a reminder before a cut-off of 15:30 or earlier. Nobody is told that the reminders stopped.

Fix: run the job every 15 minutes all day (the function already decides by the setting and sends once a day), in a new migration. A reminder must also have a quarter of an hour between itself and the cut-off, or no run falls between them (for example 18:50 and 19:00).

### M-2 Office hours have no shortest length

`{"start":"09:30","end":"09:31"}` is saved, and so is the likely slip 10:30 for 18:30. Everything counted in working hours follows. Due times from Monday 28 December, 09:00:

| Office hours | Low client issue | Escalation (from now) | Low defect |
|---|---|---|---|
| 09:30 to 18:30 | 29 Dec 2026 | 28 Dec 2026 | 7 Jan 2027 |
| 09:30 to 10:30 | 16 Jan 2027 | 31 Dec 2026 | 10 Apr 2027 |
| 09:30 to 09:45 | 20 Mar 2027 | 14 Jan 2027 | 19 Feb 2028 |
| 09:30 to 09:31 | 8 Jun 2030 | 2 Oct 2027 | error `P0001`, "no working time found within 10 years" |

With the last one a low defect cannot get a due date, so its trigger fails. `alerts.run` and `kpi.compute_all` do finish.

Fix: a shortest length in the rule (for example 4 hours), with the reason in the message.

### M-3 The sentence of who is told is wrong for five running rules

It knows the owner, `first_also` and the ladder. Some rules tell people in their own function or trigger:

| Rule | The page says | The engine does |
|---|---|---|
| `ad_spend_cap` | "... told at once, and nobody else later." | the Digital Marketing Head is told when the cap is reached (`alerts.tell_ads_head`) |
| `roas_below_floor` | the same | the Digital Marketing Head on the second bad day |
| `integration_stale` | "The Portal Admin is told at once, and nobody else later." | the Digital Marketing Head after 1 working day, for ads data |
| `meeting_conflict` | "... and nobody else later." | the Head of Sales after 1 working day, for a client call |
| `onboarding_incomplete` | the Account Manager, then the Head of Sales | the delivery Team Leads too, at the first step |

The first two came with the merge of P3-T04; the other three were already so. A Founder who believes it adds a step that tells the same person twice, or thinks nobody watches the cap. The other 37 running rules match (small wording: L-6).

Fix: an `also` text per rule in `RULES`, added to the sentence, with a test that names the rules whose function tells more people.

### M-4 A false warning after one's own save

`saveRule` returns the escalation as Postgres orders its keys (`to, level, ...`); the page's own copy went through zod (`level, to, ...`). The two JSON texts differ, so the form takes the refreshed page for a newer version.

Steps: a rule with own steps, change any field, Save. Under "Saved. It counts from the next time the rule runs." stands "This was changed after the fields here were filled in, so it cannot be saved over. Loading the new values replaces what you typed." It happens after every save of such a rule. The value is stored correctly and saving still works.

Fix: pass the returned row through the same schema before `JSON.stringify`. Test: save with steps in database order, render again, expect no notice.

### Low

- **L-1** `36_admin_pages.sql:264`. The Founder and the Business Head can rename `settings.key` and `alert_rules.code` through the API, not on the page. Renaming `working_hours` makes every SLA function raise; renaming a rule stops it without a word (41 rules run, not 42). The column grants are older than this task, but the new check returns early when only the key changes. Refuse a changed key, code, name or schedule for signed-in callers.
- **L-2** Entries written before a column became hidden (`candidates.name`, `source`, `candidate_stages.note`) are shown with their value, while the page says "never what they were" (`audit/page.tsx:373`). `coverage.hidden` is at hand and not used for the entries. Only the Founder reads those tables' entries.
- **L-3** The weekly summary may be due Sunday 23:46 to 23:59. No run of the rule falls before the week ends, so that alert is never raised (0 hits at 23:30, 23:45, 00:00 and 00:15).
- **L-4** The time zone is saved with one click and no question, any of the names Postgres knows, `Factory` and `posix/...` included. With `Pacific/Kiritimati`, 16:30 on 26 December is the 27th for every cut-off and KPI. The page does say to keep Asia/Kolkata.
- **L-5** `120.0` passes the check for a whole number through the API. The email delay cannot read it and uses 30, while the page shows 120. Require digits only.
- **L-6** Words: "The clock on new leads" (`settings.ts:261, 267`), but open leads move too; "Once a day" (`rules.ts:533`), but the job runs at 08:00, 09:00 and 10:00; "Joiner sheet still a draft" also covers a sheet waiting for approval, whose owner is the approver.
- **L-7** A change of the description alone shows in "Earlier changes" as the same value twice (`settings/page.tsx:220`). After 300 newer changes in the table, the earlier changes of a key and the link to them vanish (`history.ts:7`).
- **L-8** "No such record. Nothing you can open has this name or number" also answers for a project code or an invoice number that does exist; the search knows only brands, tasks, people and leads. At most 5 of a kind are offered, without saying there may be more.

## Security

**Audit log, 14 roles** (rows through the policy, then the three functions):

| Caller | log rows | settings_overview (may change) | alert_rules_state (open counts) | audit_coverage |
|---|---|---|---|---|
| Founder | 629 | 25 (25) | 46 (46) | 147 |
| Business Head | 0 | 25 (25) | 46 (46) | 0 |
| Portal Admin | 167, only its tables | 25 (4) | 46 (3) | 21 |
| the other 11 roles | 0 | 0 | 0 | 0 |
| a Portal Admin who left | 0 | 0 | 0 | 0 |
| a Team Lead standing in for the Founder | 0 | 0 | not run | not run |
| not signed in | refused | refused | refused | refused |

- Insert, update, delete and truncate on the log: refused (42501) for the Founder, the Business Head and the Portal Admin.
- Every masked column of 15 tables equals the trigger's arguments. The columns no signed-in person selects directly and that are not masked are fees, project value, daily update text and sheet links: the Founder reads all of them (docs/04 §6).
- Masked values are named, not shown, in added, changed and deleted entries. The search filters on ids, keys, table, person, action and time only, never on a value, so it answers nothing about a hidden one. The page gives no count. Errors show no database text except the messages of `values_check`, which name the part and its limits.
- Links and names are read as the person; without access there is "Someone" or "A record (id)" and no link.
- Cleared candidates: name, email and source are masked in the log since `31_hiring` (checked in the trigger arguments and the function; my own insert-and-clear probe did not run, see below). For older entries see L-2.
- **Settings:** insert and delete refused for all four roles tried; every other role changes 0 rows. The Portal Admin changes its 4 keys only and cannot rename one. **Rules:** the Portal Admin changes `enabled` and `params` of its rules; severity, name, schedule, steps and "a person must close it" are refused, business rules 0 rows.
- 45 dangerous settings values tried: wrong type, extra or missing part, 1e400, negative, Arabic digits, `null` in a list, double keys. Refused with a reason, except M-1, M-2, L-3, L-4 and L-5.
- All thresholds of all 46 rules at their smallest and largest value, with the longest escalation: `alerts.run` works now and 500 days on (92 of 92).
- `threads.default_due`: the same as before for 105 pairs of type and person, also over holidays and without the setting. `alerts.params_problem` is the old text plus limits and pairs.
- All new functions have `search_path = public, pg_temp`; the private ones cannot be called by signed-in people.

## QA

- **Keys:** all 25 have words, unit and default as in the spec. "Not used yet" shows for 7 keys, and I found no reader of them in functions, edge functions or web. An unknown key keeps its shape.
- **Rules:** 46 rules, 42 run. Thresholds and "becomes high" notes match the functions.
- **Off and on:** 3 open alerts, off, next run closes 3 ("the rule was switched off"), on, next run opens 3 new ones.
- **Two people editing:** the second write changes 0 rows and the page says so.
- **Paging:** 627 entries that share 4 moments, 13 pages, new entries in between: none missing, none twice, same order. India days are right by the code and its test.
- **Speed, 400,627 rows** (`explain analyze`, as the person): 20 searches, all under 13 ms. `settings_overview` 63 ms, `alert_rules_state` 22 ms, `audit_coverage` 85 ms.
- **Pages, by reading and tests:** typed values stay after a refusal, save is off while it runs, empty, error and no-access states, a text beside every colour, named controls, `requireMe()` in every page, action and loader.
- **e2e71, line by line:** locators, texts and seeds fit; the setting, the threshold and the description are put back also after a failure. It does not search by a record's name (H-1).
- **Changed pins:** both intended. `23_platform` writes a real value instead of `"x"`; `qa_p1t13_probes` pins 365 and 366 days instead of 10,000,000. Nothing is weaker.

```
kdb: files=46 tests=1749 failed_files=0
     (45_admin_pages 60/60, 23_platform, 01_grants, 02 and 03 policy shape, triggers/audit, all of alerts/, threads/, helpers/)
web: 31 files, 530 tests passed (admin, nav, brands components, client-values, client-server)
tsc exit 0; eslint of the changed files exit 0
clientconst found 0; clientserver found 0; linkscan: the two links on these pages are underlined
```

Mutants, each in a transaction of its own, 4 of 4 caught by `45_admin_pages`: shorter time for a less serious issue allowed; standard escalation 9 hours; ignored columns named to everyone; the warning equal to the limit.

## Not checked

- No browser: axe, 375 px and the e2e spec run only on GitHub. `kdb.sh all` and `pnpm build` were not run (GitHub does).
- No real PostgREST: its filters in the address were read, not sent. A list of 40 tools makes a long address, because the old value is sent as a filter; I did not try whether it still fits.
- The insert-and-clear probe for a candidate stopped on a wrong stage name in my script, so the masking there rests on the trigger arguments and P4-T07's own tests.
- Email, push and the digest at unusual times: read, not run.

FAIL
