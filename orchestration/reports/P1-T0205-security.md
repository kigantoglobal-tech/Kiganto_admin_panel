# P1-T02 and P1-T05 security review

Reviewer: security-reviewer. Date: 2026-12-22. Worktree `admin_panel-p1`, commits `2703657` (P1-T02) and `3f0a326` (P1-T05).

This review was read-only:
- no code changed and no `.env*` file read;
- no key value printed;
- no `supabase db reset`, `start`, `stop` or `status` run.

Every probe that wrote anything ran inside a transaction that ended in `ROLLBACK`. The last probe line shows that nothing was left behind.

Read in full: both migrations, both build reports, `supabase/tests/helpers/*.test.sql` and `supabase/tests/triggers/audit.test.sql`. Also read:
- CLAUDE.md G-02, G-04, G-06, G-07 and G-17;
- docs/07 §3, §6, §7 and §8, docs/04 (all), and docs/09 §8 (joiner panel);
- `spec/schema.json`;
- LOG.md lines 50 to 58;
- the P1-T01 security report.

**Database state during the review.** The QA agent's reset left the local database at P1-T02: the applied migrations were `20261222125112` and `20261222133231` only. So I ran the P1-T05 checks by applying `20261222133534_05_audit.sql` inside one transaction, with every probe after it, and then `ROLLBACK`. After the rollback: `audit` schema 0, probe rows 0, probe policy 0, linked people 0.

## Verdict

There are no High findings.
- **P1-T02:** 0 High, 0 Medium, 4 Low.
- **P1-T05:** 0 High, 2 Medium, 7 Low. Both Medium findings are about what `audit_log` will expose once P1-T04 (the select policy) and P1-T21 (the joiner panel) land. Neither is reachable today: `audit_log` has no select policy, so `authenticated` reads 0 rows. Each must be fixed in the task named in its fix.

---

## P1-T02: identity helpers and working-time functions

### Findings

#### P1-T02 L1 (Low). `search_path = public` leaves `pg_temp` first for relation and type names

Evidence:
- Every helper has `proconfig = search_path=public`: `current_person_id`, `my_role`, `is_top`, `in_line_of` and the 12 `work.*` functions. The catalog query shows it.
- With `pg_temp` not listed, Postgres searches it **first** for relation and data type names (not for functions or operators).
- Every relation in the bodies is schema-qualified: `public.people`, `public.settings`, `public.holidays`, and `work.day_window()`.
- Type names are not qualified, for example `jsonb`, `date` and `uuid` in casts and plpgsql declarations. A temporary type created in the same session could shadow them.
- Exploiting this needs a session that can run DDL: `authenticated` has `TEMP` on the database, but PostgREST never runs DDL for it, and only `postgres` and `supabase_admin` can log in with SQL. So it cannot be exploited today. At worst it would turn into a crash (denial of service), not a privilege gain.
- This repeats P1-T01 L1. The architect kept `search_path = public` (LOG.md line 52).

Fix: when these functions are next replaced, use `set search_path = public, pg_temp` (the form the Postgres manual recommends for `security definer`), or `''` with `pg_temp` listed last. Never add an RPC that lets API roles create temporary objects.

#### P1-T02 L2 (Low). `work.*` functions are security definer and accept any person id

Evidence (signed in as the seeded employee, `role authenticated`, rolled back):

```
employee work.person_working_days(founder)|{1,2,3,4,5,6}
ERROR:  work: person 00000000-0000-4000-8000-0000000000ff not found
```

- Any caller who can reach these functions can read anyone's `working_days`. The error message also tells them whether a person id exists.
- `work.working_days_between()` uses `generate_series(1, abs(p_to - p_from))` with no limit. The other functions stop at 3660 days.
- Not reachable through the Data API: the `work` schema is not exposed (`406 PGRST106` below), and `authenticated` has `statement_timeout=8s`.

Fix:
- Keep `work` out of `api.schemas`.
- A future public RPC that wraps these functions must pass `current_person_id()`, or check `can_see_*`, and never forward a person id chosen by the caller.
- Cap `working_days_between` at 3660 days like the others.

#### P1-T02 L3 (Low). Whoever can write `settings.working_hours` and `settings.timezone` controls every SLA

Evidence: `work.day_window()` and `work.time_zone()` read these keys as definer. Every reply-by, escalation and lateness calculation follows them. The spec's `settings` note says "Founder, Business Head and Portal Admin write". docs/04 §3 says Portal Admin may change settings but no business thresholds.

Fix (P1-T04 platform policies): only the Founder and the Business Head may update these two keys. Pin this in pgTAP.

#### P1-T02 L4 (Low). Exit depends only on `employment_status`

Evidence: the `current_person_id()` body checks only `p.employment_status <> 'exited'`. A person whose `exit_on` has passed but whose status was never changed keeps full access. The probe confirms that the status itself works: `exited founder|null|null|f|f|f`.

Fix (P1-T03, or the people triggers): also treat `exit_on < work.local_date(now())` as exited in `current_person_id()`. Alternatively, a nightly job sets the status on `exit_on`, and an alert fires if it is missed.

### Clean checks (no finding)

- **Security definer and qualified references: no finding.** `current_person_id`, `my_role`, `is_top` and `in_line_of`, plus the 12 `work.*` functions, are all `security definer` and `stable`, owned by `postgres` and fully qualified. `default_working_days()` is a constant (`immutable`, not definer).
- **Who can create objects: no finding.** Only `pg_database_owner`, `postgres` and `supabase_admin` can CREATE in `public`; only `postgres` and `supabase_admin` in `work`. `anon`, `authenticated` and `service_role` have no `CREATE` on the database. So no API role can plant an object for `search_path` to find.

  ```
  create on public|pg_database_owner,postgres,supabase_admin
  create on work|postgres,supabase_admin
  db create/temp|authenticated|f|t
  ```

- **Execute grants: no finding.**
  - The four identity helpers grant `EXECUTE` to `postgres`, `authenticated` and `service_role` only (`anon` and PUBLIC were revoked).
  - The `work` schema ACL is `{postgres=UC,authenticated=U,service_role=U}`.
  - No function in `public` is executable by `anon`; the catalog query returned no rows.
  - Over HTTP, straight to PostgREST inside the Docker network with no key, so the request ran as `anon`:

  ```
  OpenAPI for anon: 0 "/rpc/" paths
  anon rpc current_person_id http=401   anon rpc my_role http=401   anon rpc is_top http=401
  {"code":"42501",...,"message":"permission denied for function in_line_of"} http=401
  Accept-Profile: work  -> {"code":"PGRST106",...,"message":"Invalid schema: work"} http=406
  anon (SQL): select work.time_zone() -> ERROR: permission denied for schema work
  ```

- **Dynamic SQL: no finding.** P1-T02 has no `execute` and no `format()`.
- **`in_line_of(any_uuid)` as an oracle: no finding (informational).**
  - It returns only a boolean about the caller's own reporting line.
  - An unknown id and an id that exists but is not in the line give the same answer (`employee in_line_of founder|f`, `random uuid|f`), so it does not reveal whether an id exists.
  - Ids are random v4 uuids, so they cannot be listed by guessing.
  - The manager chain is already public: the spec's `people` note says "Everyone reads name, role, unit, department, manager".
  - Recursion stops at 6 levels, which also ends cycles (test ok 45).
- **`my_role()`, `is_top()` and `current_person_id()`: no finding.** They take no argument and return only the caller's own data, so none can be used to list other people.
- **G-04 (`user_metadata`): no finding.** No migration or test reads `user_metadata`, `raw_user_meta_data`, `app_metadata` or `auth.jwt()`. Identity comes only from `auth.uid()` matched to `people.auth_user_id`. Probe: an employee whose JWT claims `user_metadata.role = founder` and `app_metadata.role = founder` still gets `employee|f`.
- **Exited and unlinked people: no finding.** An exited Founder gets `null|null|f|f|f` (`current_person_id`, `my_role`, `is_top`, `in_line_of` of self and of a report). A `sub` with no people row gets `null|null|f`. A manager keeps the line over an exited report (test ok 37). That is intended for handover and gives the exited person nothing.
- **`session_replication_role`: no finding.** Setting it as `authenticated` fails with `permission denied to set parameter "session_replication_role"`.
- **`web/src/types/database.ts`: no finding.** The diff adds 9 lines of function signatures only.

---

## P1-T05: audit trigger and the append-only `audit_log`

### Findings

#### P1-T05 M1 (Medium). Personal data inside `joiner_setups.draft` is stored unmasked and can never be removed

Evidence:
- docs/09 §8 step ② ("Private 🔒", HR only): personal email, personal phone, date of birth and emergency contact autosave into `joiner_setups.draft`. They are "saved to `people_private` on Create and removed from the draft". P1-T21's acceptance criteria include "private fields are gone from the draft".
- Masking works on whole columns. It covers only the 15 spec `pii` columns and the 3 secret-like columns. `draft` is `jsonb` without the `pii` flag, so every autosave writes the full private step into `after`, and the next save writes it again in `before`.
- `audit_log` refuses update and delete for every role. So the values outlive their removal from the draft and the `people_private` rules, and they cannot be erased when someone asks for deletion (docs/07 §8).
- The P1-T04 plan lets the Founder read every audit row. docs/04 §1 and §5 allow only HR to read this data.
- Probe (signed in as HR, fictional values, rolled back):

  ```
  joiner draft in audit|joiner_setups|{"date_of_birth": "2001-02-03", "personal_email": "probe.private@mail.test", "personal_phone": "+91-00000-99999", "emergency_contact": "Probe Parent +91-00000-88888"}
  draft cleared, audit rows still holding the private values|2
  ```

- Related spec conflict: the spec note for `joiner_setups` RLS says "HR, Founder, Business Head", so the Founder and the Business Head can read the draft directly while it exists. docs/09 marks the step "HR only".

Fix:
- **Before P1-T21 ships:** mask `joiner_setups.draft` in the audit trail. Either add `('joiner_setups', 'draft')` to `audit.secret_columns()`, or add a key-level mask that replaces `personal_email`, `personal_phone`, `date_of_birth` and `emergency_contact` inside `draft` with `"[masked]"`. The audit test should pin it and assert that no private value appears in any `joiner_setups` audit row.
- **Better:** keep the private step out of `draft` altogether. Store it in an HR-only row, for example a `people_private`-shaped staging row keyed by `joiner_setup_id`, through the spec.
- **Spec:** limit `joiner_setups.draft` to HR (column grant or view in P1-T04), and fix the RLS note.

#### P1-T05 M2 (Medium). "Platform tables" for the Portal Admin would include `attachments` and `saved_views`

Evidence:
- P1-T04's plan says the Portal Admin reads `audit_log` rows "of platform tables only". In `spec/schema.json`, module `Platform` is `attachments`, `integration_connections`, `sync_runs`, `imports`, `settings`, `saved_views` and `audit_log`.
- `attachments` RLS is "Same as the record", but its audit rows carry the file name, storage path, record type and record id of every file on every business record, for example contracts, invoices and brands. docs/04 §1 says the Portal Admin sees "no business records beyond names". File names often contain client names and amounts.
- `saved_views` is "Owner; department when shared", yet its audit rows carry every person's saved filters.
- Probe:

  ```
  attachment in audit|attachments|Signed SOW - Probe Brand - fee 1.5L.pdf|contracts/probe/Signed SOW - Probe Brand - fee 1.5L.pdf|contract
  ```

Fix (P1-T04):
- The Portal Admin's audit policy names its tables explicitly, `table_name in ('integration_connections', 'imports', 'settings')`, rather than the spec module. Add `sync_runs` only if it is ever audited. `attachments` and `saved_views` stay out.
- Pin the list in pgTAP next to the Founder rule.
- If the Portal Admin must see attachment activity, give them a view with `table_name`, `action`, `at` and `actor_id` only.

#### P1-T05 L1 (Low). `ip` is the left-most `x-forwarded-for` value, which the client chooses

Evidence: the probe sent `x-forwarded-for: 192.0.2.66, 203.0.113.250` as a signed-in HR user. The row recorded `ip = 192.0.2.66`, the value the client wrote. Writes from Next.js Server Actions, the main path (docs/07 §3), will record the server's address unless the app forwards the client's. The architect accepted this (LOG.md line 58).

Fix:
- Take the address appended by the trusted proxy (the right-most hop), or a header the platform sets and the client cannot (check on staging what Supabase's gateway sends).
- Treat `ip` as a hint in the UI and the runbook, never as proof.

#### P1-T05 L2 (Low). `service_role` can insert any history, not only events

Evidence:

```
service_role forged row accepted|founder|update|contracts|198.51.100.9
```

`service_role` inserted an `update` row on `contracts` under the Founder's id, with invented before and after images (`monthly_fee` 1 to 2) and an invented ip. It cannot update or delete rows, cannot disable the trigger (`must be owner of table audit_log`) and cannot set `session_replication_role`. The architect accepted this (LOG.md line 58), but the edge functions only need to write `sign_in`, `export` and `impersonate_view` rows.

Fix:
- Add a `before insert` row trigger on `audit_log` that raises when `current_user <> 'postgres'` and `action` is not one of `sign_in`, `export` or `impersonate_view`. The definer row trigger inserts as `postgres`; edge functions insert as `service_role`.
- Alternatively, revoke `insert` and give `service_role` a definer `audit.log_event(action, table_name, record_id, actor_id)` that checks the action and that the actor exists in `people`.

#### P1-T05 L3 (Low). The definer trigger functions also use `search_path = public`

Evidence: `log_row_change` and `log_truncate` run as `postgres` with `search_path=public`. Their bodies use only `public.people`, `public.audit_log`, `auth.uid()`, `current_setting()` and built-in jsonb functions. The non-definer helpers (`pii_columns`, `trigger_args`, `attach`, `attach_all`) read `pg_class`, `pg_attribute`, `pg_index` and `pg_description` without qualification. Only the migration owner can execute them (ACL `{postgres=X}`), so a caller cannot hijack them. Same reasoning as P1-T02 L1.

Fix: `set search_path = public, pg_temp` on the two definer functions. Qualify the catalog tables as `pg_catalog.pg_class` and so on.

#### P1-T05 L4 (Low). What the two planned readers will see unmasked

The Founder reads every row. These columns go to the Founder unmasked although row rules hide them:
- Owner-only tables:
  - `push_subscriptions.endpoint` and `user_agent` (probe: `push in audit|https://push.example/probe-endpoint|[masked]|[masked]|Probe browser`). The endpoint is a capability URL; sending a push still needs the VAPID private key;
  - `person_settings`, `notification_preferences`, and `saved_views` (`filters`).
- `thread_messages.body`, `original_body` and `attachments` on every thread, including threads on `person` records. The spec's `threads` note says those never widen visibility.
- `people_private.documents_due_on`. The Founder may read `documents_complete` only; the due date follows from `joined_on`, so this is minor.

The columns the brief asked about:
- **Fees** (`contracts`, `contract_services`, `proposals`, `opportunities.expected_monthly_value`, `campaign_creators.fee`, `creators.rate_card`, `invoices`, `payments`, `projects.value`): unmasked. The Founder may read them. The Portal Admin does not get them, because none is a platform table.
- **Private notes** (`brands.notes`, `alerts.ack_note`, `access_requests` and `setup_requests` notes, `calls.notes`, `joiner_setups.welcome_note`, `performance_reviews.strengths` and `improvements`): unmasked. The Founder may read them; the Portal Admin does not get them.
- **Daily update content** (`completed`, `in_progress`, `pending`, `blocker`, `next_step`, `dept_fields`): unmasked. The Founder may read it; HR is not a reader.
- **`people_costs`:** `monthly_cost` is masked, because it is `pii` (probe: `people_costs in audit|[masked]|…|2027-01-01`). `person_id` and `effective_from` are not masked, so they show that a cost change happened and when.
- **Portal Admin, on the explicit table list in M2:** `integration_connections.account_ref` and `last_error`, `imports.errors`, and `settings` values. The Portal Admin can already read all of these directly. `secret_ref` is masked.

All of this is safe only while the select policy stays exactly "Founder, plus the Portal Admin on the M2 list". Any wider reader would get the docs/04 §6 columns:
- HR would get daily update content;
- delivery roles would get fees;
- a "history" tab on records would show both.

Fix:
- **P1-T04:** pin the `audit_log` select policy in pgTAP.
- Add a comment in `05_audit.sql`: a new reader needs the §6 columns masked first.
- **Optional:** mask `push_subscriptions.endpoint` too.

#### P1-T05 L5 (Low). No check that every spec `pii` column has the comment marker

Evidence:
- Masking reads the "[restricted personal data]" comment. Test ok 11 compares the database's markers with a hand-written list of 15, not with `spec/schema.json`.
- `00_spec_columns.test.sql` has no `col_description` check (`grep -c` returns 0).
- So suppose a future migration adds a `pii` column but leaves out the generated `comment on column` line. Every test still passes, and the column goes into the log unmasked.
- Today the database matches the spec: 15 markers, 15 spec `pii` columns, and 18 masked trigger arguments (15 + 3).

Fix: do the architect's "later option" now. `spec.py` should emit one `col_description(...) like '%[restricted personal data]%'` assertion per `pii` column into `00_spec_columns.test.sql`, before the next `pii` column is added.

#### P1-T05 L6 (Low). Keeping rows forever and refusing every update clashes with retention and erasure

Evidence:
- The trigger refuses update, delete and truncate for every role, including the owner.
- Personal data outside the `pii` columns stays forever:
  - external people's names (`candidates.name`, `brand_contacts.name`, `opportunities.contact_name`, `creators.name` and `manager_name`);
  - thread bodies and meeting agendas;
  - whatever `imports.errors` repeats from an uploaded file.
- docs/07 §8 plans to delete candidates who are not hired after 12 months, to anonymise personal columns on request, and to keep `audit_log` for 7 years. None of that can reach the audit copies without an owner-run migration that disables the trigger.

Fix:
- Write the erasure and retention procedure into the runbook: an architect-approved migration that disables `audit_log_append_only`, rewrites or deletes the named rows, and re-enables it, recorded in LOG.md per G-17.
- Consider masking external contacts' and candidates' names in the audit.
- The import task must never repeat cell values of `pii` or fee columns in `imports.errors`.

#### P1-T05 L7 (Low). Writes to the excluded tables leave no trace

Evidence:
- `audit.excluded_tables()` covers 10 tables: `audit_log`, the 4 raw metrics tables, `kpi_measurements`, `work_sheet_rows`, `sync_runs`, `notifications` and `alert_events`.
- P1-T13 will also add an "ignored columns" entry for the alert engine's `last_seen_at` refresh.
- Both are safe only while people cannot write those tables or columns.

Fix:
- **P1-T04:**
  - no insert or update policy for `authenticated` on the excluded tables;
  - `notifications` gets a column grant on `done_at` and `snoozed_until` only, limited to the recipient's own rows.
- **P1-T13:** skip only updates in which every changed column is on the ignored list, and keep that list to engine-only columns.
- Pin both in pgTAP.

### Clean checks (no finding)

- **The trigger cannot be abused through table names or columns: no finding.**
  - `log_row_change` takes the table from `tg_table_name` and the masked columns from `tg_argv`, both fixed when the trigger was created. Neither comes from the caller. Row values go in only as jsonb data.
  - `audit.attach` builds its DDL with `format('%s', regclass)` (a quoted identifier) and `quote_literal`, and only `postgres` can run it.
  - API roles cannot call or attach the trigger function. Every audit function's ACL is `{postgres=X/postgres}`, and the `audit` schema ACL is `{postgres=UC/postgres}`.

  ```
  exec log_row_change|authenticated|f|f
  authenticated: create trigger forge ... execute function audit.log_row_change('id') -> ERROR: permission denied for schema audit
  authenticated: select audit.mask(...) -> ERROR: permission denied for schema audit
  ```

- **Append-only, role by role: no finding.**

  | Role | select | insert | update, delete, truncate | Other routes |
  |---|---|---|---|---|
  | anon | `permission denied for table audit_log` | denied | denied (no grant) | no usage on `audit` |
  | authenticated | granted; 0 rows (RLS on, 0 policies until P1-T04), even signed in as the Founder | denied (`GRANT INSERT … TO authenticated` hint) | denied (no grant, and the trigger) | `setval` gives `permission denied for sequence audit_log_id_seq`; cannot attach the trigger function |
  | service_role | all rows (`rolbypassrls`) | allowed (see L2) | denied (no grant, and the trigger) | `must be owner of table audit_log`; `permission denied to set parameter "session_replication_role"` |
  | postgres (owner) | all | allowed | refused by `audit_log_append_only`, a `before update or delete or truncate` statement trigger (tests ok 57 to 60) | can disable or drop the trigger: accepted, G-17 |

  The sequence ACL is `{postgres=rwU/postgres}` only. Table grants: `authenticated=SELECT`, `service_role=INSERT,SELECT`, and nothing for `anon`.
- **Coverage: no finding.** 103 tables have `audit_row_change` and 103 have `audit_truncate`; 0 triggers are disabled. Every update that changes nothing writes no row.
- **Masking against `spec/schema.json`: no finding for whole columns.**
  - The masked trigger arguments are exactly the spec's 15 `pii` columns plus `push_subscriptions.p256dh` and `auth` and `integration_connections.secret_ref`, 18 in all.
  - `people_costs.monthly_cost`, the only salary-like field, is masked.
  - `jsonb` and free-text columns are not covered (M1, L4 and L6).
- **Actor: no finding.**
  - `actor_id` comes from `auth.uid()` matched to `people.auth_user_id`, never from `user_metadata`.
  - An exited person's write is still attributed to them (test ok 53).
  - The xff probe row shows `actor_id` and `actor_role = hr` filled in by the trigger. `authenticated` cannot insert an actor of its own choosing.
- **Schema exposure: no finding.**
  - PostgREST has `PGRST_DB_SCHEMAS=public,graphql_public` and `PGRST_DB_EXTRA_SEARCH_PATH=public,extensions`, the same as `config.jsonc` `api.schemas` and `extra_search_path`.
  - `Accept-Profile: audit` gives `406 PGRST106 Invalid schema: audit`; `work` gives the same.
  - `pg_graphql` is not installed (extensions: `citext`, `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`).
  - The `supabase_realtime` publication has 0 tables.
  - After 05, `anon` holds no privilege on `audit_log`. Nothing new is reachable by `anon`; P1-T01 M2's table grants on the other tables are still P1-T03's job.
- **Masked values do not leak: no finding.** `"[masked, changed]"` shows only that a value changed. Null stays null, and test ok 29 finds no pii value in any audit row.

---

## Secrets (both commits)

No finding.

```
$ git show 2703657 3f0a326 | grep -nE "sbp_|sb_secret_|eyJ|sk_live|-----BEGIN|AIza|ya29\."
(no output, exit 1)
```

`service_role` appears only as a role name, in grants, tests and report text. No key appears. The probes used fictional values only (`*.test`, `example`, RFC 5737 addresses).

## Commands run

- `git log`, `git show --stat`, `git show` of both commits and the secret grep; `grep` for `user_metadata`, `raw_user_meta`, `app_metadata` and `auth.jwt()` in `supabase/migrations` and `supabase/tests`.
- `python` over `spec/schema.json`: `pii` columns, sensitive column names, tables by module, and RLS notes.
- `docker exec supabase_db_kiganto-os psql -U postgres`, read-only (`begin read only … rollback`):
  - `pg_proc` (`prosecdef`, `proconfig`, ACL), `pg_namespace` ACL, and `has_schema_privilege`, `has_function_privilege`, `has_database_privilege` for `anon`, `authenticated` and `service_role`;
  - `pg_default_acl`, `pg_roles` (`rolbypassrls`, `rolconfig`), `pg_extension` and `pg_publication_tables`.
- Rolled-back probes:
  - identity as `anon`, the employee, the team lead, an exited Founder, a JWT with `user_metadata` claiming founder, and an unlinked `sub`;
  - `work.*` as `anon` and `authenticated`;
  - `session_replication_role`.
- One rolled-back transaction that applied `20261222133534_05_audit.sql` and then ran:
  - the catalog checks (functions, ACLs, grants, RLS, sequence, triggers, masked arguments against the pii markers);
  - the `anon`, `authenticated` and `service_role` abuse probes;
  - the ip spoof through a temporary insert policy on `holidays`;
  - the `joiner_setups.draft`, `attachments`, `push_subscriptions` and `people_costs` capture probes.
- After the rollback: `after rollback|0|0|0|0`.
- `docker inspect` of `supabase_rest_kiganto-os`, filtered to `PGRST_DB_SCHEMAS`, `PGRST_DB_EXTRA_SEARCH_PATH` and `PGRST_DB_ANON_ROLE` (no other variable printed).
- `curl` from inside the db container to `http://supabase_rest_kiganto-os:3000`, with no key, so every request ran as `anon`:
  - the OpenAPI root;
  - RPC calls to the four helpers;
  - `Accept-Profile: work` and `Accept-Profile: audit`.

PASS
