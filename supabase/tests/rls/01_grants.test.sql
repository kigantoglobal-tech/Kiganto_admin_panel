-- P1-T03: grants cut back from the Supabase defaults (P1-T01 security review M2) and the hidden
-- columns of docs/04 §6 (no table-level SELECT; column grants plus security_invoker views).
-- Structure only: who may see which value is tested per user in 10_org .. 14_billing.
begin;
select plan(35);

-- ---- anon: nothing ------------------------------------------------------------------------------------
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') $$,
  'anon: no privilege on any table or view in public');
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_any_column_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') $$,
  'anon: no column privilege on any table or view in public');
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
       -- CASE: the planner may test the privilege before relkind, and only sequences have one
       and case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE') end $$,
  'anon: no privilege on any sequence in public');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'work'::regnamespace, 'audit'::regnamespace)
       and has_function_privilege('anon', p.oid, 'EXECUTE') $$,
  'anon: cannot execute any function in public, private, work or audit (helpers included; no extension member is skipped: P1-T04b, P1-T05b security L1, and 27_column_guards pins that no extension lives in public)');
select is(has_schema_privilege('anon', 'private', 'USAGE'), false, 'anon: no usage on schema private');

-- ---- authenticated: no DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN ------------------------------
select is_empty(
  $$ select c.relname || ' ' || x.priv from pg_class c
     cross join unnest(array['DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) x(priv)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_table_privilege('authenticated', c.oid, x.priv) $$,
  'authenticated: no DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN on any table or view in public');
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and has_any_column_privilege('authenticated', c.oid, 'REFERENCES') $$,
  'authenticated: no column-level REFERENCES either');

-- P1-T07 (P1-T12 re-check): notifications are written only by the definer writers (notify(), the alert
-- engine, the digest job). The insert policy is `with check (false)`; without the table grant a later
-- permissive policy cannot open it either. Reading and marking read stay (select; update of read_at).
select is(
  array[has_table_privilege('authenticated', 'public.notifications', 'INSERT'),
        has_any_column_privilege('authenticated', 'public.notifications', 'INSERT'),
        has_table_privilege('authenticated', 'public.notifications', 'SELECT'),
        has_column_privilege('authenticated', 'public.notifications', 'read_at', 'UPDATE')],
  array[false, false, true, true],
  'notifications: authenticated has no INSERT, table or column level (P1-T07); it keeps SELECT and UPDATE of read_at');

-- P1-T07 round 2 (security M-1): no write privilege where RLS refuses every write of that kind. Generic: a
-- table added later whose INSERT (or UPDATE) policies are all false, or that has none, fails here until a
-- migration revokes the grant (as 20261224203000_07_write_grants does).
create function pg_temp.all_false(p_table text, p_cmd text) returns boolean language sql stable as $$
  select coalesce(bool_and(case when p_cmd = 'INSERT' then p.with_check = 'false'
                                else p.qual = 'false' or p.with_check = 'false' end), true)
  from pg_policies p
  where p.schemaname = 'public' and p.tablename = p_table and p.cmd in (p_cmd, 'ALL');
$$;
select is_empty(
  $$ select c.relname || ' ' || r.rolname || ' ' || x.cmd from pg_class c
     cross join (values ('INSERT'), ('UPDATE')) x(cmd)
     cross join (select rolname from pg_roles where rolname in ('authenticated', 'anon')) r
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
       and pg_temp.all_false(c.relname, x.cmd)
       and has_any_column_privilege(r.rolname, c.oid, x.cmd) $$,
  'no table whose INSERT (or UPDATE) policies are all false, or absent, grants INSERT (or UPDATE) to authenticated or anon, table or column level (P1-T07 round 2, security M-1)');
select is(
  array[pg_temp.all_false('notifications', 'INSERT'), pg_temp.all_false('alerts', 'INSERT'),
        pg_temp.all_false('task_events', 'UPDATE'), pg_temp.all_false('tasks', 'INSERT'),
        pg_temp.all_false('tasks', 'UPDATE'), pg_temp.all_false('push_subscriptions', 'INSERT')],
  array[true, true, true, false, false, false],
  'the scan sees refusing policies (notifications and alerts insert, task_events update) and real ones (tasks; P1-T11 push_subscriptions insert)');
select is(
  array[has_column_privilege('authenticated', 'public.attachments', 'checked_mime', 'INSERT'),
        has_column_privilege('authenticated', 'public.attachments', 'checked_mime', 'UPDATE'),
        has_table_privilege('authenticated', 'public.attachments', 'INSERT')]
  || array(select has_column_privilege('authenticated', 'public.attachments', a.attname, 'INSERT')
           from pg_attribute a where a.attrelid = 'public.attachments'::regclass and a.attnum > 0
             and not a.attisdropped and a.attname not in ('checked_mime', 'removed_at') order by a.attnum)
  || has_any_column_privilege('authenticated', 'public.attachments', 'UPDATE')
  || has_column_privilege('authenticated', 'public.attachments', 'removed_at', 'INSERT'),
  array[false, false, false, true, true, true, true, true, true, true, true, true, true, true, false, false],
  'attachments.checked_mime and removed_at (P5): no INSERT or UPDATE for authenticated (security L-1); every other column is insertable (the panel''s upload)');

-- ---- default privileges for objects created later (by postgres, in public) ---------------------------
select is_empty(
  $$ select d.defaclobjtype::text || ' ' || a.privilege_type
     from pg_default_acl d cross join aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
       and a.grantee = 'anon'::regrole $$,
  'default privileges: nothing for anon on new tables, sequences or functions in public');
select is_empty(
  $$ select a.privilege_type
     from pg_default_acl d cross join aclexplode(d.defaclacl) a
     where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
       and d.defaclobjtype = 'r' and a.grantee = 'authenticated'::regrole
       and a.privilege_type in ('DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN') $$,
  'default privileges: no DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN for authenticated on new tables');

-- The same, on real objects created now (rolled back with the test).
create table public.t03_grants_probe (id int);
create sequence public.t03_grants_probe_seq;
select is(has_table_privilege('anon', 'public.t03_grants_probe', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'),
  false, 'a table created later: anon has no privilege');
select is(has_table_privilege('authenticated', 'public.t03_grants_probe', 'DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN'),
  false, 'a table created later: authenticated has no DELETE, TRUNCATE, REFERENCES, TRIGGER or MAINTAIN');
select is(has_table_privilege('authenticated', 'public.t03_grants_probe', 'SELECT')
          and has_table_privilege('authenticated', 'public.t03_grants_probe', 'INSERT')
          and has_table_privilege('authenticated', 'public.t03_grants_probe', 'UPDATE'),
  true, 'a table created later: authenticated keeps SELECT, INSERT and UPDATE (its RLS policies decide)');
select is(has_sequence_privilege('anon', 'public.t03_grants_probe_seq', 'USAGE,SELECT,UPDATE'),
  false, 'a sequence created later: anon has no privilege');

-- ---- hidden columns (docs/04 §6): no table-level SELECT, column grants -------------------------------
select is_empty(
  $$ select t from unnest(array['people', 'people_private', 'people_costs', 'brand_contacts', 'contracts',
                                'contract_services', 'opportunities', 'proposals', 'projects']) t
     where has_table_privilege('authenticated', ('public.' || t)::regclass, 'SELECT') $$,
  'the eight tables with hidden columns (projects since P1-T14 round 2), and people (auth_user_id), have no table-level SELECT for authenticated');
select is_empty(
  $$ select t from unnest(array['people_private', 'people_costs', 'brand_contacts', 'contracts',
                                'contract_services', 'opportunities', 'proposals', 'projects']) t
     where not (has_table_privilege('authenticated', ('public.' || t)::regclass, 'INSERT')
                and has_table_privilege('authenticated', ('public.' || t)::regclass, 'UPDATE')) $$,
  'they keep table-level INSERT and UPDATE (rows are still decided by RLS)');

-- Exactly the hidden columns are not selectable; every other column is. A column added later stays
-- hidden until a migration grants it, and this pin fails until it is listed.
create function pg_temp.not_selectable(t text) returns text[] language sql as $$
  select coalesce(array_agg(a.attname::text order by a.attnum), '{}')
  from pg_attribute a
  where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
    and not has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT');
$$;
select is(pg_temp.not_selectable('people_private'),
  '{personal_email,personal_phone,date_of_birth,emergency_contact,documents_due_on}'::text[],
  'people_private: only person_id and documents_complete are selectable');
select is(pg_temp.not_selectable('people_costs'), '{monthly_cost}'::text[],
  'people_costs: every column but monthly_cost is selectable');
select is(pg_temp.not_selectable('brand_contacts'), '{email,phone}'::text[],
  'brand_contacts: every column but email and phone is selectable');
select is(pg_temp.not_selectable('contracts'), '{monthly_fee,one_time_fee,performance_terms}'::text[],
  'contracts: every column but monthly_fee, one_time_fee and performance_terms is selectable');
select is(pg_temp.not_selectable('contract_services'), '{monthly_fee,one_time_fee}'::text[],
  'contract_services: every column but monthly_fee and one_time_fee is selectable');
select is(pg_temp.not_selectable('opportunities'), '{contact_email,contact_phone}'::text[],
  'opportunities: every column but contact_email and contact_phone is selectable');
select is(pg_temp.not_selectable('proposals'), '{value,monthly_value,below_billing_rule}'::text[],
  'proposals: every column but value, monthly_value and below_billing_rule is selectable (P2-T02: the flag gives the price away)');
select is(pg_temp.not_selectable('projects'), '{value}'::text[],
  'projects: every column but value is selectable (P1-T14 round 2: value for the Team Lead and above and Finance, view projects_public)');
select is(pg_temp.not_selectable('people'), '{auth_user_id}'::text[],
  'people: every column but auth_user_id is selectable (LOG.md P1-T03 decision 6)');

-- people.auth_user_id: linked only by the P1-T06 trigger, never written by authenticated.
select is(
  array(select a.attname || ' ' || x.priv
        from pg_attribute a cross join unnest(array['INSERT', 'UPDATE']) x(priv)
        where a.attrelid = 'public.people'::regclass and a.attnum > 0 and not a.attisdropped
          and not has_column_privilege('authenticated', a.attrelid, a.attnum, x.priv)
        order by a.attnum, x.priv),
  '{"id UPDATE","auth_user_id INSERT","auth_user_id UPDATE","created_at UPDATE","created_by UPDATE"}'::text[],
  'people: authenticated never inserts or updates auth_user_id (nor updates id, created_at, created_by); no table-level INSERT or UPDATE');

-- ---- the *_public views ----------------------------------------------------------------------------------
select is(
  array(select c.relname::text from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
          and c.relname like '%\_public' and c.reloptions @> array['security_invoker=true']
        order by 1),
  '{brand_contacts_public,candidates_public,contract_services_public,contracts_public,creators_public,daily_updates_public,hr_requests_public,joiner_setups_public,leave_requests_public,meeting_participants_public,opportunities_public,people_costs_public,people_private_public,projects_public,proposals_public,work_sheets_public}'::text[],
  'the sixteen *_public views exist and run as the caller (security_invoker): seven from P1-T03, eight from P1-T04, one from P1-T14');
select is_empty(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
       and not coalesce(c.reloptions @> array['security_invoker=true'], false) $$,
  'no view in public runs with its owner''s rights');
select is_empty(
  $$ select v || ' ' || x.priv
     from unnest(array['people_private_public', 'people_costs_public', 'brand_contacts_public', 'contracts_public',
                       'contract_services_public', 'opportunities_public', 'proposals_public', 'projects_public']) v
     cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) x(priv)
     where has_table_privilege('authenticated', ('public.' || v)::regclass, x.priv) $$,
  'the *_public views are read-only for authenticated');
select ok(
  (select bool_and(has_table_privilege('authenticated', ('public.' || v)::regclass, 'SELECT'))
   from unnest(array['people_private_public', 'people_costs_public', 'brand_contacts_public', 'contracts_public',
                     'contract_services_public', 'opportunities_public', 'proposals_public', 'projects_public']) v),
  'authenticated can select from the *_public views');

-- ---- the accessors behind the views ------------------------------------------------------------------
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname like '%\_hidden'),
  17, 'seventeen accessors in schema private (seven from P1-T03, eight from P1-T04, one from P1-T14, proposal_below_hidden from P2-T02)');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'private'::regnamespace and p.proname like '%\_hidden'
       and (not p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=public, pg_temp']
            or not has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'accessors: security definer, stable, search_path = public, pg_temp, executable by authenticated (the views call them as the caller)');

select * from finish();
rollback;
