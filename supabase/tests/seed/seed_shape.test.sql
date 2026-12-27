-- Seed contract from BUILD_PLAN P1-T01, written by qa-tester. The RLS suite (P1-T07) counts
-- rows from this seed, so its shape is pinned here: 14 people (one per app_role), 6 brands with
-- exactly 1 internal, 8 opportunities in 8 different stages, 40 tasks. Also the invariants the
-- RLS tests rely on (reporting lines, no linked auth users) and G-13 (fictional data only).
-- A task that changes the seed shape updates these numbers, with the architect's note in LOG.md.
begin;
select plan(24);

-- People: one per role, reporting lines, nothing linked to auth yet, nothing real.
select is((select count(*)::int from public.people), 14, 'seed: 14 people');
select is_empty(
  $$ select r::text from unnest(enum_range(null::public.app_role)) r
     except select role::text from public.people $$,
  'seed: every app_role has a person'
);
select is_empty(
  $$ select role::text from public.people group by role having count(*) > 1 $$,
  'seed: no app_role is held by two people'
);
select results_eq(
  $$ select role::text from public.people where manager_id is null $$,
  $$ values ('founder') $$,
  'seed: only the founder has no manager'
);
select is(
  (with recursive up(id) as (
     select id from public.people where manager_id is null
     union all
     select p.id from public.people p join up on p.manager_id = up.id
   ) select count(*)::int from up),
  14,
  'seed: every person reaches the founder through manager_id (no cycles, no broken lines)'
);
select is(
  (select count(*)::int from public.people p join public.people m on m.id = p.manager_id
   where m.employment_status <> 'active'),
  0,
  'seed: every manager is active'
);
select is((select count(*)::int from public.people where auth_user_id is not null), 0,
  'seed: people.auth_user_id is left null (linked at first sign-in)');
select is((select count(*)::int from public.people where work_email::text !~ '@kigantoglobal\.test$'), 0,
  'seed: work emails use the reserved kigantoglobal.test domain');
select is((select count(*)::int from public.people where work_phone is not null), 0,
  'seed: no phone numbers');
select is(
  (select count(*)::int from public.people p
   join public.departments d on d.id = p.department_id where d.unit_id <> p.unit_id),
  0,
  'seed: a person''s unit matches their department''s unit'
);

-- Brands.
select is((select count(*)::int from public.brands), 6, 'seed: 6 brands');
select is((select count(*)::int from public.brands where kind = 'internal'), 1, 'seed: exactly 1 internal brand');
select is((select count(*)::int from public.brands where health in ('amber', 'red') and health_reason is null), 0,
  'seed: amber and red brands carry a health reason');

-- Opportunities.
select is((select count(*)::int from public.opportunities), 8, 'seed: 8 opportunities');
select is((select count(distinct stage)::int from public.opportunities), 8, 'seed: opportunities sit in 8 different stages');

-- Tasks.
select is((select count(*)::int from public.tasks), 40, 'seed: 40 tasks');
select is((select count(*)::int from public.tasks where status = 'blocked' and (blocked_reason is null or blocked_needed_from is null)), 0,
  'seed: blocked tasks say why and who can unblock');
select is((select count(*)::int from public.tasks where status = 'cancelled' and cancelled_reason is null), 0,
  'seed: cancelled tasks say why');
select is(
  (select count(*)::int from public.tasks t,
     unnest(array[t.acknowledged_at, t.started_at, t.submitted_at, t.reviewed_at, t.approved_at, t.closed_at]) x
   where x > now()),
  0,
  'seed: no task event time lies in the future'
);
select is(
  (select count(*)::int from public.tasks where
     acknowledged_at > coalesce(started_at, acknowledged_at) or started_at > coalesce(submitted_at, started_at)
     or submitted_at > coalesce(reviewed_at, submitted_at) or reviewed_at > coalesce(approved_at, reviewed_at)
     or approved_at > coalesce(closed_at, approved_at)),
  0,
  'seed: task status timestamps run in order'
);
select is(
  (select count(*)::int from public.tasks t join public.departments d on d.id = t.department_id where t.unit_id <> d.unit_id),
  0,
  'seed: a task''s unit matches its department''s unit'
);

-- G-13: nothing real in the seeded business rows.
select is(
  (select count(*)::int from (
     select row_to_json(x)::text j from public.people x
     union all select row_to_json(x)::text from public.brands x
     union all select row_to_json(x)::text from public.opportunities x
     union all select row_to_json(x)::text from public.tasks x
   ) r
   where r.j ~* '(kiganto(?!global\.test)|biganto|@(gmail|yahoo|outlook|hotmail)\.|\+91|udyog|gurugram)'),
  0,
  'seed: no real company domain, handle, address, personal mail or phone (G-13)'
);
select is(
  (select count(*)::int from (
     select row_to_json(x)::text j from public.people x
     union all select row_to_json(x)::text from public.brands x
     union all select row_to_json(x)::text from public.opportunities x
     union all select row_to_json(x)::text from public.tasks x
   ) r, regexp_matches(r.j, '(?:@|https?://)[a-z0-9.-]+\.([a-z]+)', 'gi') m
   where lower(m[1]) not in ('test', 'example')),
  0,
  'seed: every email and link uses a reserved .test or .example domain (G-13)'
);

-- Foreign keys are real constraints, so the seed cannot hold orphans.
select is(
  (select count(*)::int from pg_constraint c join pg_namespace n on n.oid = c.connamespace
   where n.nspname = 'public' and c.contype = 'f' and not c.convalidated),
  0,
  'every public foreign key is validated'
);

select * from finish();
rollback;
