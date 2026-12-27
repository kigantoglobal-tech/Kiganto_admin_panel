# P5 speed, independent check

Branch p5-speed at 8bd64ca1: `20261227010000_41_read_speed.sql` and `20261227011000_10_alert_rules_apart.sql`. Private database `spcheck`, removed. Nothing changed but this file, nothing committed.

**Result: PASS.** Nobody reads a row more or less, and writes behave as before. The pages are quick, and a failing alert rule leaves the others alone. One Low: a database connection needs about twice the memory.

## How

- **Before and after on the same database:** this branch without the two files, then the two files applied. The branch's other two new migrations are on both sides, as agreed.
- **Data:** my own, not that of `rls/91_read_speed`. Every table was grown with random rows: random links, NULL in about one of five links that may be empty, every kind of remark and alert record, steps up to level 3, ladders of all shapes.
- The SQL was judged first. I then read the first 80 lines of the build report and used none of its numbers.
- The database ran out of its 600 MB twice while I measured (Low 1). The first set of write answers was lost, so both sides of the writes were measured again on new data, with fewer similar cases.

## 1. Reading: the same rows

All 139 tables and views, compared row by row and column by column.

| Organisation | Callers | Rows read | Different |
|---|---|---|---|
| 1 | 88 | 545,584 | 28 rows, two people |
| 2: other roles, managers, leads, heads | 44 | 206,940 | none |
| 3: another mix | 42 | 176,875 | 20 rows, one of the same two |

- The differences are my test data. One access grant of each of the two ended between the runs, and tables this migration does not touch changed as well. With the grants running again, both people read organisation 1 exactly as before (138 tables each). For organisation 3 I did not repeat it; the 20 rows are that person's again, and the same grant had ended before the first reading.
- **Callers:** several people of each of the 14 roles; people with grants and covers; people who left, whose last day is today, or who are banned; anon, service_role, a login without a person, no claims.
- **NULLs:** `not in` stands only against `private.reach_no_money_kpis()`, which returns no NULL. `alerts.owner_id` cannot be NULL, so the `<>` on it is safe.

**Complaints about the Business Head (Q-45), by hand.** A real complaint, with remark, message, participant, files, review, a made-up alert and its remarks. Fifteen people: Founder, Business Head, HR, Portal Admin, people covering for the Founder (three), the Business Head, HR, the Portal Admin and the writer, the writer, their Team Lead, Talent, a banned Business Head.

- 16 ways to read and 10 ways to write: **the same answers before and after.**
- The request, its text and its files are read by the writer and the Founder only. The log has it for the Founder only. Nobody who covers gets anything, and search finds nothing.
- Only the Founder answers it or gives it to HR. Only Founders are told.
- The made-up alert was read by whoever is above its owner. No alert rule is about HR requests, so there is no such alert.

## 2. Writing: no third case

- **677,950 answers compared:** 26,075 statements (insert, update, upsert, delete, with `returning`; and the page functions) as 26 callers. Also compared: what reached the audit log, the notifications and the row itself.
  - 808 differed at first. 791 are new ids and times, which differ between two runs on the same side too. One was a deadlock between two of my own sessions.
  - 16 are one case: setting `work_sheets.person_id` to NULL. It is refused by the column now, and was refused by the policy before. Nothing is written either way.
- **A chain of 74 new records,** each read back at once, as 18 people (1,332 answers): **identical.** It has the first remark on a new alert, a new handoff, blocker, project, meeting, contract with its line, SOW with its line, invoice with its payment, ad account, post, campaign, creator, candidate; a remark on what was just made; a person added; a brand, a contract and a SOW line moved; an owner or reviewer changed away.
- `can_write_task`: the order inside one "or" changed, not the rule.

## 3. The functions that return sets

- `search_path` is pinned on every new function. Execute is with `authenticated` and `service_role` only; `alerts.ladders()` is closed to both.
- **Nobody reaches them from outside.** The API shows `public` and `graphql_public` only (`supabase/config.jsonc:15`); the sets are in `private`.
- What they return is what the caller may open. `reach_alert_posts` names people below the caller, `reach_alert_steps` the ladders that everyone signed in may read. `contract_service_facts` gives fees only to who reads that brand's fees.
- One malformed ladder would now break reading alerts for everybody, since all ladders are read together. It cannot be saved: five malformed ones, tried as the Business Head, were refused.

## 4. Speed

Volume of `93_volume.sql` (30,040 tasks, 7,000 remarks, 28,000 messages, 12,000 alerts), the branch as it is, 158 migrations.

| Statement, worst of the 14 roles | First review | Now |
|---|---|---|
| `/updates` board, 7 days | 5 to 7.6 s | 8 ms |
| Home, board tiles | 9.9 to over 12 s | 7 and 8 ms |
| Inbox list | 14 to 26 s | 90 ms |
| Alerts tab (`my_alerts`) | 2.0 to 3.5 s | 247 ms |
| Everything else in `94_page_statements.sql` | up to over 12 s | at most 216 ms ("waiting for my decision", Team Lead) |

- **After 20261227031000:** the board over 31 days takes 6 to 16 ms; a 12-week summary board 35 ms; three home tiles of `private.home_facts` together 151 ms.
- **Once per row?** I counted the function calls of every page statement. No `can_see_` or `can_read_` function runs per row in any of them.
- **Still per row, no page suffers:** the views `meeting_participants_public` (25 s) and `daily_updates_public` (2.4 s), when read whole as the Digital Marketing Head. The pages ask them for one meeting or one update. A page that lists them would need a set.
- **Live updates:** for each changed row the policy runs once per subscriber. For one message that takes 1.3 to 5.7 ms now (0.8 to 3.5 ms before), for one remark 0.8 to 4.0 ms (0.9 to 3.1 ms), for a notification 0.1 ms as before. The same rows are visible to the 14 roles. Alerts are not sent live, which is good: one costs up to 16 ms (5.7 ms before).
- Not touched, and empty in this volume: the policies of `reviews`, `attachments`, `saved_views`, `creator_outreach`; also `audit_log` and the storage policy for files. They ask per row.

## 5. A failing alert rule

`task_overdue`, with open alerts of its own, broken in these ways. All 43 rules then ran.

| Broken how | Other rules | Its own alerts |
|---|---|---|
| Error with a name in message, detail and hint | as in a clean run | as they were |
| Good rows first, then a row of the wrong type, or one the table refuses | the same | as they were |
| A name where an id belongs | the same | as they were |
| Rows without a title | the same | those rows left out, the rest handled |
| The notice cannot be written | the same | as they were |
| Two rules fail in one run | the same | - |
| The run is cancelled | the whole run stops | - |

"The same" covers alerts, history and notices of every other rule. **No warning and no answer held text from a record:** only the rule, the error code and a column name.

## Finding

### Low 1: a connection needs about twice the memory

- **Why:** the policy of a parent is now part of the plan of each child. Reading `message_reactions` plans the messages, the remarks, and every kind of record a remark can be on. Planning memory went from under 0.5 MB to 4 MB (`threads`), 8 MB (`alerts`, `thread_messages`), 16 MB (`message_reactions`, `alert_events`, an update of `alerts`).
- **Measured:** each public function once, then twice more, on one connection:

| Caller | Before | After |
|---|---|---|
| Founder | 82 MB | 142 MB |
| Team Lead | 59 MB | 123 MB |
| Employee | 45 MB | 114 MB |

  All page statements as all 14 roles leave one connection at 98 MB. The limit of 600 MB was passed twice, with eight and with five busy sessions; before the migration seven and five were fine. My sessions do far more on one connection than a page does.
- **What to do:** nothing in the SQL now. On staging, look at the memory of the database with the pages in use, before the size of the production database is chosen, and keep the number of API connections in step with it. If it is short, the first plans to shorten are `message_reactions` and `alert_events`.

## Not checked

- The full suites, `91_read_speed` and `14_rules_apart`: GitHub runs them.
- The hosted database: its memory, its connection pool, and `jit = off` for `authenticated`.
- `alert_window`, making a task from an alert and similar functions have times and new ids in their answers. Yes or no, and refusals, were compared; the text was not.
- The Realtime service itself; only the read it makes for each subscriber (section 4).

PASS
