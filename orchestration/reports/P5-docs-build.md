# P5 docs build report: P5-T03, P5-T06, P5-T04 (code and text parts)

Branch p5-docs, from ff75df6. Files only. Nothing was committed, created, connected, deployed or bought. No database, no hosted service, no `.env*`, no build. **Neither workflow has ever run, and no SQL in these pages has been run**: they are checked by tests that read them as text, by a shell syntax check, and against the migrations.

## For the coordinator first

- **`ci.yml` no longer runs on a push to `main` by itself.** `deploy-prod.yml` calls it, as `deploy-staging.yml` does for `staging`. Names of the four required checks on pull requests are unchanged.
- **P1-T13 is ticked, but its web half is on no branch:** there is no `web/src/components/alerts`, no `/admin/alert-rules`, and nothing in `web/` calls `alert_act`. So nobody can acknowledge or snooze an alert, and an alert that needs a manual resolve cannot be resolved.
- **Reference data would have undone the panel's role profiles.** `reference.sql` writes `role_profiles` over at each run. In production `scripts/prod/reference-before.sql` and `-after.sql` keep what people changed. **On staging it still happens.**
- `docs/07` said GitHub Team keeps the approval on a private repository. It does not (GitHub's page, 26 Dec 2026). Corrected; the deploy checks for it and stops.

## What was written

| Task | Files |
|---|---|
| P5-T03 | `docs/runbook.md`, `.github/workflows/backup.yml`, `scripts/backup-check.mjs`, `scripts/backup-prune.mjs`, `scripts/prod/restore-empty.sql` |
| P5-T06 | `.github/workflows/deploy-prod.yml`, `docs/12-production-setup.md` (with the go-live list of P5-T05), `scripts/prod-settings.mjs`, `scripts/approval-check.mjs`, `scripts/prod/reference-before.sql`, `scripts/prod/reference-after.sql` |
| P5-T04 | `docs/training/`: `everyone.md`, one page for each of the 14 roles, `README.md` with the staging sign-off table |
| Tests | `scripts/workflows.test.mjs`, `backup.test.mjs`, `prod-settings.test.mjs`, `approval-check.test.mjs` |
| Outside the three rows' write paths | `.github/workflows/ci.yml`, `scripts/smoke-app.mjs` (`SMOKE_TARGET=production` changes only which guide a message names), `scripts/README.md`, `docs/07` §5, §9, §11, §12, `FILE_STRUCTURE.md` |

**The deploy.** Off until the variable `PROD_DEPLOY` is `on`. CI, then a gate without secrets (approval exists, only `main`, values well formed), then one approval, then in one job: `app.environment = 'production'`, migrations, reference data, functions, settings, full settings check, app; then smoke checks without secrets.

**The backup.** Off until `BACKUPS` is `on`; then a missing key fails the run. Schemas `public`, `private`, `kpi`, `deliverables`; a new schema with tables fails the run and a test. Encrypted with age for a key GitHub never has; opened again after storing with a second key that lives only in that run.

## The P5-T03 row, point by point

| Point | Runbook section |
|---|---|
| Audit log against 7 years; candidates; who may, how logged | Personal data: requests and retention |
| Re-hire: exit and ban both lifted | Re-hiring someone |
| Workspace rename | A Google address was changed |
| Dashboard ban, end sessions before lifting a ban, refresh-token reuse, `jwt_expiry` | Bans and sessions |
| Soft delete of a linked account | Someone leaves today |
| Rate limits and the timing oracle | Limits against misuse |
| Drill recorded in LOG.md | Restore drill. **Not done**: a person has to do it |

## Commands and output

```
node --test scripts/            tests 71, pass 71, fail 0
bash -n on every run block      deploy-prod 20, backup 10: all parse
labels in docs/training         every bold screen word found in web/src of p5-docs, or of the branch named in the page
links in the new pages          none broken
```

Four mutants, each caught by one test in `workflows.test.mjs`: `--include-seed` in the production push; the approval check taken out; the database password echoed in the backup; the stored copy no longer compared.

`supabase db dump --dry-run` (CLI 3.7.0, a made-up local address, no connection) showed what the CLI leaves out: `auth` triggers, `cron` and `storage` are not in the shape it dumps. So a restore builds the database from the migrations and loads only rows.

## Defaults chosen

| Question | Default |
|---|---|
| Q-29 | Supabase's daily backups plus a nightly encrypted copy, 56 days; no point-in-time recovery |
| Storage | Cloudflare R2, any S3 storage works |
| Host | Vercel Pro (Mumbai); Netlify by one variable |
| Q-05, Q-06, Q-30 | `os.kiganto.com`; Founder, backup Business Head; Founder, the proposed periods |
| Repository | stays public |
| `jwt_expiry` | stays at 3,600 s |
| Timing oracle | accepted; Supabase's own limiter does not work for reads |
| Erasing from the audit log | by hand after two approvals, not as a migration, because the repository is public |

## For the user to decide or do

1. Everything in docs/12, in its order. Paid: about US$45 a month with the defaults (Q-31).
2. Contracts of clients who never were a deal: no page and no import takes them. Build a one-time load?
3. Copy uploaded files too? No backup holds them.
4. Add Sentry? The app sends nothing to it today.
5. Finance and contracts: docs/04 says Finance writes them, the deal page gives the buttons only to the Head of Sales and the Business Head.
6. The Portal Admin's role asks for a daily update, but the page refuses it for that role.
7. Do the restore drill before real data comes in.

## Other gaps found (not changed here)

- Get-started steps point to pages that do not exist: `/settings/profile`, `/settings/calendar`, `/settings/access`, `/people/me`; `/admin/alert-rules` too.
- The menu lists `/admin/settings`, `/admin/alert-rules` and `/admin/audit`; none has a page on any branch.
- Holidays: `holidays.csv` is refused and there is no page.
- Retention jobs for notifications (12 months) and `ad_spend_intraday` (90 days) are not built (Q-30).

## TODO(after merge)

- Runbook: People and roles, They work here again, Handover (P4-T09); `private.clear_candidate` (P4-T07); alert buttons and Alert rules.
- docs/12: the Business Head loads `people.csv` (P2-T11); Ads, Content calendar, SEO, KPI targets, WhatsApp, Google Ads.
- Training: each page ends with "To check before handing out". Words of Ads, Content calendar, SEO, Client reports, KPI pages, Hiring, Handover and People and roles come from those branches' unfinished code.

# Part two (2026-12-27): the open places filled

On 24b355fd (p5-docs joined with p1-foundation, Phases 3 and 4 in it). Documents only; nothing committed, no code changed. The words of holidays, contracts, full rights and recurring work were read in `p5-loose-a` (b50fb2e8), `p5-loose-b` (824ae3dd) and `p2-t11` (4bbb433e): **these pages are right once those three are merged.** Where this part says something else than part one, this part holds.

## Filled

| What | Where |
|---|---|
| All `TODO(after merge)`: none left in `docs/` | runbook, docs/12, training |
| Every role page written again: Home, five to eight jobs by day, week and month, alerts, KPIs, reviews | `docs/training/*.md` |
| Overview for the user | `docs/training/start-here.md` |
| Every background job with its India time, what is missing when it fails, and the line to run by hand; client reports; retention; known limits | `docs/runbook.md` |
| "It worked when" after each part, what costs money, what to decide first; the load order with settings, holidays, people, brands, contracts, services | `docs/12-production-setup.md` |

SQL in the pages was checked against the migrations by reading. **None of it was run.**

## Faults found in the panel, not changed

1. **Recurring work is never created.** No migration on any branch schedules `tasks.create_recurring()`: it stands only in a comment of `20261223170000_06_triggers_work.sql`. docs/02 lists it at 00:15, and the new page says "Its first tasks are created tonight". The runbook gives IT the two lines that start it, as a job named `kiganto-tasks-recurring`; use that name in the migration, then it is replaced and not doubled.
2. **The lead of a department or head of a unit cannot be set for someone who already works here.** Only the New joiner panel asks for it. Alerts, recurring work and handoffs depend on it. docs/12 has the SQL.
3. **A client loaded with `contracts.csv` has no SOW and can get none** without a deal, so it never has planned deliverables. TODO(user question).
4. **`payments.csv` cannot be used:** it wants `invoice_id`, the internal id. `invoices.csv` had the same fault and now takes `contract_number`.
5. **The Portal Admin's role asks for a daily update, but `/updates` refuses that role**, so "Daily update missing" is raised for them. Until the seed says `false`, HR unticks it on the record.
6. Wrong words: Imports says "the Portal Admin loads every sheet", and the Portal Admin's Home says imports bring in "brands, people and work". Their rows for those are refused.
7. docs/02 still lists a `housekeeping` job. It does not exist (also in the loose ends A report).
8. On staging each deploy still puts the role profiles back (part one).

Solved since part one: the alert window and its buttons, Alert rules, Settings and Audit log, the Get started links, holidays, retention, contracts of existing clients, Finance's part of a contract.

## For the merge

- `scripts/smoke-app.mjs` is changed here (`SMOKE_TARGET`) and in `p5-loose-b` (checks of the content policy). Keep both: their checks, and the messages from `HELP`. `smoke-app.test.mjs` runs on both.
- `docs/07` §9 is changed here; `FILE_STRUCTURE.md` too.
- After P2-T11 and loose ends A are both in, the Founder and the Business Head should also keep the holidays list (`keepsHolidays`); the pages name HR only.

## Still open, and why

- The restore drill, the first real run of both workflows, and every connection: they need accounts and a person.
- User questions: a one-time load of SOWs, a copy of uploaded files, Sentry, the retention periods (Q-30), and those in part one's list that are not solved above.

## Checks

```
grep "TODO(after merge)" docs          nothing
node --test scripts/                   tests 71, pass 71, fail 0
prettier --check (without web's plugin) all files of this task: clean. Older scripts and docs are not formatted by it and were left
labels                                 every bold screen word on the training pages found in web/src or in the names of the alert rules
links, and places named in the runbook none broken
```

# Part three (2026-12-27): the last changes of the panel

On 9e0164eb. Read in `p2-t11` at 37e237e3 (everything joined), which was not changed. Documents only, nothing committed. Where this part says something else than the parts before, this part holds. The pages are right once p2-t11 is merged.

## Changed

| Subject | Where |
|---|---|
| Recurring work runs by itself at 0:15: the stopgap is gone, the job is in the table | runbook, Background jobs and Known limits; team_lead |
| **Who leads what** instead of SQL | docs/12 part 10; founder, business_head, hr, start-here |
| What existing clients have signed: `sows.csv`, `sow_items.csv`, only the Founder and the Business Head; taking it back, ending it | docs/12 parts 1 and 10; runbook, A wrong import and Known limits; business_head, sales_head |
| `payments.csv` by client and invoice number | docs/12 parts 1 and 10; finance |
| The Portal Admin owes no daily update; each person sees only their own sheets | portal_admin, everyone, start-here; docs/12 |
| Ending a contract before the client's status; the invoice of the last month | runbook, Known limits; business_head, sales_head, account_manager, finance |
| The Founder approves whom the Business Head makes HR (Q-44) | founder, business_head, hr; docs/12 part 10; runbook, Re-hiring someone |
| A request about the Business Head goes to the Founder only (Q-45) | everyone, hr, founder, business_head, start-here; runbook, Known limits |
| Seven checks on `main`, and that the old fourth one must be taken out of the rule | docs/12 part 6 |

**Order of the load:** settings, holidays, people, private details, leads, what the Operations Head oversees, brands, people on brands, contracts, their services, what the clients signed, its lines, contacts, open deals, invoices, payments, the rest. What clients signed comes before the open deals, because it is refused while the client has a deal whose SOW is being agreed. **The Founder loads `people.csv`:** then nobody who is HR in it waits.

The check at the end of part 10 has three lines more: running loaded contracts without what the client signed, signed lists without a line, and people who wait to become HR. As before, no SQL was run.

## To know

- A request that only the Founder reads is closed in the panel, but whoever holds the database (IT in Supabase) or opens a backup could still read it. The runbook says so and forbids it without the Founder's yes. everyone.md says "in the panel" for that reason.
- docs/11 on this branch still names four checks; p2-t11 has the seven. Take its file at the merge.
- Faults 1 to 7 of part two are solved in p2-t11. Fault 8 stays: a deploy to staging puts the role profiles back.
- Still open for the user: a copy of uploaded files, Sentry, the retention periods (Q-30), and the questions in the reports of loose ends A and C.

## Checks

```
node --test scripts/                     tests 72, pass 72, fail 0
prettier --check                         docs/12, runbook, training: clean
```

# Part four (2026-12-27): the environment mark, and the first install rehearsed in CI

On eeed43fc, nothing committed. `alter database postgres set app.environment` is refused for the role postgres, so the first deploy would have stopped at its first step. The mark is now the row in `kiganto_environment.mark` (migration 42).

## Changed

| What | Where |
|---|---|
| The preflight, the settings check, the reference load and the backup read the row itself. The old setting counts nowhere, not even through `private.environment()`, which still falls back to it for tests | `staging-settings.mjs`, `prod-settings.mjs`, `prod/reference-before.sql`, `backup.yml`; words in both deploy workflows, README, `seed.sql` (comment only), FILE_STRUCTURE |
| The preflight answers '' without the table and with an empty table | `PREFLIGHT_QUERY`. `query_to_xml` runs with tableforest = false, not true as in the brief: with true an empty table gives an empty text, which `xpath` may refuse |
| Vault facts are a query of their own, not sent as read-only | `VAULT_QUERY`. See "The same kind of trap" |
| `NOT_COPIED` with a reason: the table may be in schema.sql, a row in data.sql fails, a schema nobody listed still fails | `backup-check.mjs`, its tests, runbook |
| SQL to copy, what one sees, typing mistakes, never change a production mark | docs/11 step 5, docs/12 part 2, docs/07 section 5, runbook |
| In a restore the mark is written after the rows are loaded, no longer before: no job runs on half a database | runbook, Way B steps 2 and 7 |
| The rehearsal: staging, restore (Way B), production | `rehearse-install.sh`, `rehearse.mjs`, a step in `ci.yml` after the pgTAP run. The SQL of the mark is taken out of the guides, so a mistake there turns CI red |
| The parser of docs/02's job table moved out of its test, so the rehearsal can use it | `scheduled-jobs.mjs` |

## The same kind of trap (rights of postgres)

- **Vault in the settings check.** Read in Supabase's public sources: the function that decrypts is taken from everyone and given back to postgres and service_role only; `/database/query/read-only` runs as `supabase_read_only_user`. The check sent `read_only: true`. If that uses the same role, the first production deploy would have stopped at "Check every setting". Not proven for `read_only: true`; the new form works either way.
- **`alter database postgres reset app.settings.jwt_secret`** was the advice of both scripts and needs the same right that is missing. It now says: stop and tell the coordinator.
- **`set session_replication_role = replica`**: allowed, seen in the coordinator's drill.
- The other statements of the guides are in `rights.sql` in the scratch folder, for the coordinator to run on the local stack.

## Checks

```
node --test scripts/       (Node 26, as CI)   tests 103, pass 102, fail 0, skipped 1 (bash -n, skipped on Windows)
bash -n scripts/rehearse-install.sh           clean
prettier --check                              clean on the files of this task
5 mutants                                     all caught
rehearse-install.sh with a fake docker and supabase: runs through; stops for a broken migration, a failed load,
                           made-up data in production, a KPI warning, an accepted seed.sql and a differing table
```

**Not run by me:** any SQL, `rehearse-install.sh` on a real stack, the new CI step, its real time.

# Part five (2026-12-27): what the go-live rehearsal taught

On e2bf18e1. Documents only, nothing committed. Source: P5-golive-build.md, the migrations 18d and 43, the import function and `golive/messages.txt`.

## Changed

| Subject | Where |
|---|---|
| How to fill and save a sheet; what each message means, word for word; 12 checks in 10 minutes; the same file twice | docs/12 part 10, three new headings; short in the README, runbook, business_head, finance, hr, sales_head |
| Leave out the four people entered by SQL; who can be a manager; addresses of the company | docs/12 parts 9 and 10; README; founder, hr; runbook, Known limits |
| The day an invoice was issued | docs/12 part 10; README; finance, account_manager; runbook |
| Two brands with one name are asked about; contacts and deals can come from a file, deals at the first stage | docs/12 part 10; business_head, sales_ops |
| The check at the end of part 10: a removed holiday no longer counts, and only a file that was checked and never applied does | docs/12 part 10. The rehearsal reads this query out of the page |
| Alerts of the first days: few and true on day one, the wave of "Get-started steps not done" three working days after signing in | docs/12 parts 12 and 13; start-here, everyone; runbook, Alerts |
| Who counts as "missing": only from the day of the first sign-in. Who never signs in is named only on the Portal Admin's Home | docs/12 part 13; everyone, hr, portal_admin, team_lead, start-here; runbook, Known limits |
| The first monthly report and the first invoices to send | docs/12 part 13; account_manager; runbook |

`templates/import/README.md` is written by `spec/spec.py`, so its text was changed there and the file made anew. Nothing else it writes changed.

## To know

- **Not in the rehearsal's report:** a row in contacts, links or deals with one changed cell is a new row for the check (`private.import_row_there` compares every filled cell). So a corrected file after a load gives doubles there. The pages say: correct in the panel.
- `golive/rehearsal.mjs` still takes "import that failed or waits" out of the answer of the check. The line has another name now and should be 0, so that line does nothing any more. Not changed: not my file, and I run no database.
- The three questions of the go-live report (never signed in, first report, managers in HR and Finance) are written as the panel does it today.

## Checks

```
node --test scripts/       tests 103, pass 102, fail 0, skipped 1 (bash -n, on Windows)
prettier --check           docs/12, runbook, training: clean
python spec/spec.py        run twice, no further change
quoted messages            every one found in messages.txt or in the code
```

**Not run:** `golive/rehearsal.mjs` with the changed query of docs/12 (needs a database). CI runs it.
