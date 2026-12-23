-- P1-T07: two pins the Phase 1 reviews asked for (BUILD_PLAN P1-T07).
--   1. audit.attach_all() also stamps (P1-T05b QA M27, "missed by the whole suite"): a table added later
--      with created_by / updated_by gets _stamp_actor from audit.attach_all() alone, and _stamp_actor fires
--      before the table's other BEFORE ROW triggers, so they see the stamped author, never the caller's.
--      Today a broken attach_all() would fail only at the next schema change; this fails at once.
--   2. No function in public, private, audit, work or auth_hooks switches role through proconfig
--      (`set role = ...` on a function would run its body as another role, past RLS and the grants).
-- Fixtures are fictional and live in this rolled-back transaction.
begin;
select plan(6);

update public.people set auth_user_id = id where id = 'a0000000-0000-4000-8000-000000000010';

-- ---- 1. audit.attach_all() and the stamp ------------------------------------------------------------
create table public.t07_attach_probe (
  id uuid default gen_random_uuid() primary key,
  note text,
  seen_by text,
  created_at timestamptz default now() not null,
  created_by uuid,
  updated_at timestamptz default now() not null,
  updated_by uuid
);
-- A BEFORE ROW trigger of the table's own, named so that it sorts after '_stamp_actor' (as the guard_*
-- triggers do): it records the author it sees.
create function public.t07_attach_peek() returns trigger language plpgsql as $$
begin
  new.seen_by := coalesce(new.created_by::text, 'null');
  return new;
end $$;
create trigger a_peek before insert on public.t07_attach_probe for each row execute function public.t07_attach_peek();

select is((select count(*)::int from pg_trigger where tgrelid = 'public.t07_attach_probe'::regclass and tgname = '_stamp_actor'),
  0, 'a new table has no _stamp_actor before audit.attach_all()');
select ok(audit.attach_all() > 0, 'audit.attach_all() runs (as a migration that adds a table ends)');
select is(
  array(select t.tgname::text || ' ' || pg_catalog.encode(t.tgargs, 'escape') from pg_trigger t
        where t.tgrelid = 'public.t07_attach_probe'::regclass and not t.tgisinternal
          and t.tgname in ('_stamp_actor', 'audit_row_change') order by 1),
  array['_stamp_actor created_at\000created_by\000updated_at\000updated_by\000', 'audit_row_change ' ||
        (select pg_catalog.encode(t.tgargs, 'escape') from pg_trigger t
         where t.tgrelid = 'public.t07_attach_probe'::regclass and t.tgname = 'audit_row_change')],
  'audit.attach_all() alone attaches both the audit trigger and _stamp_actor, with the four stamped columns (M27)');
select is(
  (select t.tgname::text from pg_trigger t
   where t.tgrelid = 'public.t07_attach_probe'::regclass and not t.tgisinternal
     and (t.tgtype::int & 2) = 2 and (t.tgtype::int & 1) = 1  -- BEFORE, FOR EACH ROW
   order by t.tgname limit 1),
  '_stamp_actor', '_stamp_actor is the first BEFORE ROW trigger of the new table (triggers fire in name order)');

-- As the Employee (signed in), forging another author: the peek trigger sees the stamped author.
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', 'a0000000-0000-4000-8000-000000000010', 'role', 'authenticated')::text, true);
insert into public.t07_attach_probe (note, created_by, updated_by)
values ('forged', 'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select seen_by || ' ' || created_by::text || ' ' || updated_by::text from public.t07_attach_probe where note = 'forged'),
  'a0000000-0000-4000-8000-000000000010 a0000000-0000-4000-8000-000000000010 a0000000-0000-4000-8000-000000000010',
  'a signed-in insert naming another author: the later BEFORE trigger and the row both hold the signed-in person (stamped first)');

-- ---- 2. no function switches role --------------------------------------------------------------------
select is_empty(
  $$ select p.oid::regprocedure::text || ' ' || c
     from pg_proc p cross join unnest(p.proconfig) c
     where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'audit'::regnamespace,
                              'work'::regnamespace, 'auth_hooks'::regnamespace)
       and (c ~* '^role=' or c ~* '^session_authorization=') $$,
  'no function in public, private, audit, work or auth_hooks sets role (or session_authorization) in its configuration');

select * from finish();
rollback;
