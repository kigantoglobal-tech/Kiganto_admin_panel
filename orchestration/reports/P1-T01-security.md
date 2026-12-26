# P1-T01 security review

Reviewer: security-reviewer. Date: 2026-12-22. Worktree `admin_panel-p1`, commit `b43dfba` (diff against `3d5c566`). Read-only: no code changed, no write SQL run, no `.env*` file read, no key value printed.

Files in the change: `supabase/migrations/20261222125112_00_core_schema.sql`, `supabase/seed.sql`, `supabase/config.jsonc` (seed paths only), `web/src/types/database.ts`, `web/.prettierignore`, `orchestration/reports/P1-T01-build.md`.

## Verdict

No High findings. Two Medium findings, both about protections that later tasks must add (P1-T03/T04 for grants, P1-T06 and P5-T06 for seed and sign-in). Neither can be exploited today: the database has no policies, no production project exists, and no deploy workflow exists. Three Low findings.

## Findings

### M1 (Medium). Only documentation keeps `seed.sql` out of production, and the documented control does not work as written

Evidence:
- `FILE_STRUCTURE.md:150` says seed.sql is "never loaded in production (`deploy-prod.yml` uses `--no-seed`)". The first lines of `seed.sql` repeat this. `.github/workflows/` has only `ci.yml`; `deploy-prod.yml` does not exist yet (BUILD_PLAN P5-T06). Nothing enforces the rule today.
- CLI 3.7.0: `supabase db push --help` has no `--no-seed`. It has `--include-seed` ("Include seed data from your config"). `--no-seed` exists only on `db reset`, and `db reset --remote` seeds unless that flag is given.
- This commit puts the production reference data and the fictional data in the same list: `config.jsonc` `db.seed.sql_paths = ["./seed/reference.sql", "./seed.sql"]`. Production needs `reference.sql` (units, departments, role profiles, KPIs, alert rules, settings). The obvious way to load it, `db push --include-seed`, also loads `seed.sql`.
- If `seed.sql` ran on production it would:
  - add `kigantoglobal.test` to `allowed_email_domains`;
  - insert 14 sign-in-ready people, including a `founder` and a `business_head` (`asha.test@…`, `bharat.test@…`);
  - set `business_units.head_person_id` (agency) and six `departments.lead_person_id` values wherever they are still null (`seed.sql:70-82`). Those posts drive approvals and reach.
- How exploitable that is depends on the sign-in method:
  - **Google only** (the docs/07 plan): low. `.test` is a reserved TLD (RFC 6761), so no one can own or verify a mailbox there.
  - **Email provider on**: High. The local `config.jsonc`, unchanged here, has the email provider on (`auth.email.enabled = true`), `enable_signup = true` and `enable_confirmations = false`. If that state reached production, anyone could sign up as `asha.test@kigantoglobal.test`. Once P1-T06 links people by `work_email`, they would get Founder reach over real data.

Fix:
1. Keep fictional data out of anything production can load:
   - give production its reference data by a path that cannot carry `seed.sql`: a reference-data migration, or `deploy-prod.yml` running `psql -f supabase/seed/reference.sql` explicitly;
   - never use `--include-seed` or `db reset` against production;
   - add a CI step that fails if `deploy-prod.yml` contains `--include-seed` or `db reset`.
2. Add a self-guard at the top of `seed.sql`, for example:

   ```sql
   do $$ begin
     if exists (select 1 from public.people where work_email::text not like '%.test') then
       raise exception 'seed.sql refuses to run: non-test people exist';
     end if;
   end $$;
   ```

   A database-level `app.environment = 'production'` setting checked here would also work.
3. Correct `FILE_STRUCTURE.md:150` and the `seed.sql` header to name the real mechanism, not `--no-seed`.
4. P1-T06 and P5-T06:
   - turn the email provider off in staging and production, or set `enable_signup = false` there;
   - the `before_user_created` hook should refuse `*.test` domains unless the environment flag says local or staging.

### M2 (Medium). `anon` and `authenticated` have every table privilege on all 113 tables, and default privileges grant the same on future tables

Evidence (read-only queries, `docker exec supabase_db_kiganto-os psql -U postgres`):

```
table privs|anon|DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE|113
table privs|authenticated|DELETE,INSERT,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE|113
default acl|postgres|public|r|{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
default acl|postgres|public|f|{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
anon can select people|t|authenticated truncate people|t
```

These are the Supabase platform defaults. The migration has no `grant` or `revoke`, so it inherits them. RLS default-deny blocks every row today (see the clean check below). The defaults still weaken the planned design in three ways:
- **TRUNCATE ignores RLS.** Today it is reachable only through raw SQL: PostgREST never issues it, `pg_graphql` is not installed, and the only RPC is `current_person_id()`. A future `security invoker` function that runs dynamic SQL would expose it. The `DELETE` grant goes against the intent of G-02 ("no delete anywhere"); only the absence of a delete policy blocks it.
- **Column grants cannot work alongside these table grants.** docs/04 §6 hides some columns with column grants and `security_invoker` views, and says "the base table is not selectable by roles that may only see the view". In Postgres, revoking a column privilege has no effect while a table-level `SELECT` grant exists. Unless P1-T03/T04 revoke table-level `SELECT` first, every column of a visible row goes out through the Data API as soon as the row policies exist. Columns at risk:
  - `brand_contacts.email`, `phone`: docs/04 hides them from `observer` brand members, but a `can_see_brand(brand_id)` row policy would show them;
  - `opportunities.contact_email`, `contact_phone`;
  - `creators.contact_email`, `contact_phone`: Influencer department and DMH only;
  - contract and proposal fees (`contracts`, `contract_services`, `sow_items`, `proposals` `monthly_fee` and `value`): delivery roles reach these rows through `can_see_brand`;
  - `people_costs.monthly_cost`;
  - `daily_updates` and `daily_update_items` content: HR must see only `submitted_at` and `is_late`;
  - `candidates.email`;
  - `push_subscriptions.p256dh` and `auth`: must be the owner's only;
  - `integration_connections.account_ref`, `secret_ref` and `last_error`.
- **`anon` needs none of this.** Every user signs in. The grants also let anyone holding the publishable key list all 113 tables and their columns in PostgREST's OpenAPI output.

Fix (P1-T03, first RLS migration; P1-T04 for its modules):
- `revoke all on all tables in schema public from anon;`
- `revoke truncate, references, trigger, delete on all tables in schema public from authenticated;`
- for every table in docs/04 §6: `revoke select on <table> from authenticated`, then `grant select (<allowed columns>)` or expose the table only through its `security_invoker` view;
- `alter default privileges for role postgres in schema public revoke all on tables from anon;` and the same for `truncate, references, trigger, delete` from `authenticated` (also for functions to `anon`), so later migrations do not grant them again;
- give the auth hook's role (`supabase_auth_admin`) only the grants it needs;
- pin all of this in pgTAP with `table_privs_are` and `column_privs_are`, next to the "no delete" check in docs/04 §8.

### L1 (Low). `current_person_id()`: correct; small hardening available

Evidence:
- Migration lines 8-12:
  - `language plpgsql stable security definer set search_path = public`;
  - the body uses `public.people` and `auth.uid()`, both schema-qualified;
  - it filters `employment_status <> 'exited'`.
- `people.auth_user_id uuid unique` (line 144), so the scalar subquery cannot return more than one row.
- Owner `postgres`; EXECUTE for PUBLIC, `anon`, `authenticated` and `service_role`.
- `anon` and `authenticated` have no CREATE on schema `public`: `create on public|f|f`.
- Tested as `anon` and as `authenticated` with an unlinked `sub`: it returns `null`. It returns only the caller's own id, so it leaks no rows.

Fix (P1-T02, which owns the helpers):
- use `set search_path = ''`, Supabase's linter recommendation, since the body is already fully qualified;
- `revoke execute on function public.current_person_id() from anon, public`;
- call it in policies as `(select public.current_person_id())` so it runs once per statement.

### L2 (Low). Staging will accept the seeded identities

The seed is meant for staging, and `kigantoglobal.test` goes into staging's `allowed_email_domains`. If staging, which is reachable from the internet, keeps the local auth settings (email provider on, signup on, confirmations off), anyone who reads the repo can sign up as a seeded Founder once P1-T06 links people by `work_email`. Staging data is fictional, so the impact is small today. It grows if staging is ever used to rehearse real imports.

Fix (P1-T06):
- staging sign-in is Google only;
- the "staging-only test sign-in for e2e" is gated by a secret held only by CI;
- the hook allows `.test` only when the environment flag says staging or local.

### L3 (Low). `allowed_email_domains.domain` is case-sensitive `text`

Migration line 302: `domain text not null unique`. `KigantoGlobal.com` and `kigantoglobal.com` could both exist, and a case-sensitive hook comparison could refuse or admit the wrong people.

Fix (spec change, then P1-T06): make it `citext`, or add `check (domain = lower(domain))`; the hook compares `lower(split_part(email, '@', 2))`.

## Clean checks (no finding)

- **Fictional seed (G-13): no finding.**
  - People are "<first name> Test". Prospect contacts are "<first name> Sample". Brands and prospects use placeholder words (Demo, Test, Sample, Mock, Placeholder, Trial, Example, Fixture, Stub, Mockup, Sandbox, Dummy, Pretend), and every legal name ends "(fictional)". Reasons and notes say "(fictional)".
  - Checked against the real facts in `docs/00-company-profile.md`: Kiganto and Biganto names, `kiganto.com`, `hello@kiganto.com`, the phone number, the Gurugram address and the Instagram handles. None appears in `seed.sql`. The internal brand is the fictional "Demo Internal Lab", not a real one (Q-14).
  - `docs/sources/*.txt` contains no person names and no seed first or brand names (0 hits each).
  - Some first names also appear in `prototype/index.html`, which is itself placeholder data, with different surnames, so they identify no one.
- **Emails, URLs and identifiers (G-07): no finding.**
  - Emails: 14 on `kigantoglobal.test`, and 8 on `<prospect>.test`.
  - URLs: only `*.example`.
  - No phone numbers, PAN, GSTIN, Aadhaar-like or card-like digit runs, IFSC, `kiganto.com`, `gmail`, `outlook` or `yahoo` (regex scan; the only digit hit is the UUID prefix literal on line 196).
  - The schema has no column for passwords, OTPs, bank, card, PAN or Aadhaar data: `secret_ref` holds a Vault name and `rate_card` holds prices.
  - `reference.sql` (now wired into the seed) inserts no allowed domain, no emails and no URLs.
- **RLS on every table: no finding.**
  - The migration matches `spec/schema.sql` (`cmp` identical). It has 113 `create table` statements, 113 `enable row level security`, 0 `create policy`, 0 views, 0 grants or revokes, 0 publications, and 1 function.
  - Live database: 113 tables, 113 with RLS on, 0 policies, 0 views, and the `supabase_realtime` publication has 0 tables.
- **anon and authenticated read nothing: no finding.** Read-only transaction, rolled back. Totals are summed over all 113 tables:

  ```
  postgres total rows over all public tables|536
  whoami|anon
  anon total rows over all public tables|0
  anon people|0
  anon current_person_id|null
  whoami|authenticated|00000000-0000-4000-8000-0000000000aa
  authenticated total rows over all public tables|0
  authenticated people|0
  authenticated people_private|0
  authenticated allowed_email_domains|0
  authenticated current_person_id|null
  ```

  Writes were not tried, because this review runs no write SQL. With RLS on and no policy, Postgres refuses INSERT and lets UPDATE and DELETE touch 0 rows. TRUNCATE is the exception (M2). I did not call PostgREST over HTTP: that needs the API key, which this review does not read.
- **Secrets in the commit (G-06): no finding.**
  - `git show b43dfba | grep -nE "sbp_|sb_secret_|eyJ|sk_live|-----BEGIN|AIza|ya29\."` gives no output (exit 1).
  - `git log -p 3d5c566..b43dfba` has 0 matches for the same patterns.
  - `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN" b43dfba` finds only the CI guard text, a config comment and the `.env.example` comment, with no values.
- **`web/src/types/database.ts`: no finding.**
  - It contains type aliases (`Json`, `Database`, `Tables`, `TablesInsert`, `TablesUpdate`, `Enums`, `CompositeTypes`) and `export const Constants`, which holds enum value arrays only.
  - It has no URLs, emails, keys, `process.env`, imports or fetches.
  - The only function type is `current_person_id`.
- **Prohibited personal data in the schema: no finding.** `people_private` holds personal email, phone, date of birth and emergency contact, all marked restricted. Its table comment says no salary, bank or ID numbers are stored.
- **Realtime, storage, edge functions and views:** none in this change. Not applicable.

## Commands run

- `git show --stat b43dfba`, `git show b43dfba -- supabase/config.jsonc web/.prettierignore`.
- `cmp` of the migration against `spec/schema.sql`, and `grep` counts on the migration.
- Seed scans with `grep` regexes for PAN, GSTIN, Aadhaar, phone and IFSC patterns, and for email and URL domains.
- Name and brand cross-check against `docs/`, `docs/sources/`, `QUESTIONS.md`, `prototype/` and `spec/spec.py`.
- Secret greps over the commit, the commit range and the tree.
- `supabase db push --help` and `supabase db reset --help` (CLI 3.7.0).
- Read-only `psql` in `begin read only … rollback` transactions:
  - `pg_class.relrowsecurity`, `pg_policies`, `pg_proc` (security definer, `proconfig`, ACL);
  - `information_schema.role_table_grants`, `pg_default_acl`, `pg_publication`, `pg_extension`;
  - `has_schema_privilege` and `has_table_privilege`;
  - row counts after `set local role anon` and `set local role authenticated` with `request.jwt.claims`.
- The database container restarted twice during the review (another agent's reset). The visibility test was re-run after it came back healthy; the seed was present (14 people, 6 brands, 8 opportunities, 40 tasks).

PASS
