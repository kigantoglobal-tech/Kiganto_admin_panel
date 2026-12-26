-- P4-T08: proposal_approval_waiting (20261226081000): raise, dedupe, resolve, escalate, who owns it, who reads
-- it, and no project name in the text (docs/02 F26, docs/03 §5). Projects only: a sales proposal raises none.
begin;
select plan(21);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('30900000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.k(n int) returns text language sql immutable as $$ select 'proposal_approval_waiting:' || pg_temp.i(n) $$;
create function pg_temp.run(t timestamptz) returns void language sql as $$
  select null::void from alerts.run('daily', t, 'proposal_approval_waiting');
$$;
-- "<live alerts> <all episodes> <owner nn> <severity> <level>".
create function pg_temp.a(n int) returns text language sql stable as $$
  select concat_ws(' ', count(*) filter (where state = 'open'), count(*),
                   string_agg(right(owner_id::text, 2) || ' ' || severity || ' ' || escalation_level, ',') filter (where state = 'open'))
  from public.alerts where dedupe_key = pg_temp.k(n);
$$;
create function pg_temp.told(n int) returns text language sql stable as $$
  select coalesce(string_agg(x.kind || ' ' || right(x.recipient_id::text, 2), ', ' order by x.kind, x.recipient_id), '')
  from public.notifications x join public.alerts a on a.id = x.alert_id where a.dedupe_key = pg_temp.k(n);
$$;
create function pg_temp.as_person(p int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- Wed 13 Jan 2027, 12:00 IST. Tech projects of b1, approver as named: 1 the Operations Head; 2 the Sales executive,
-- who cannot open it; 3 the Business Head; 4 the Operations Head, already approved; 5 still drafting; 6 nobody.
insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status, waiting_since, approver_id, approved_at)
select pg_temp.i(v.n), 'T39-' || v.n, 'b0000000-0000-4000-8000-000000000001', d.unit_id, d.id, 'HIDDENNAME', 'website', pg_temp.p(2),
       v.st::public.project_status, v.since, pg_temp.p(v.approver), v.ok
from (values (1, 'awaiting_approval', timestamptz '2027-01-13 12:00+05:30', 4, null::timestamptz),
             (2, 'awaiting_approval', timestamptz '2027-01-13 12:00+05:30', 6, null),
             (3, 'awaiting_approval', timestamptz '2027-01-13 12:00+05:30', 2, null),
             (4, 'awaiting_approval', timestamptz '2027-01-13 12:00+05:30', 4, timestamptz '2027-01-14 12:00+05:30'),
             (5, 'proposal_drafting', timestamptz '2027-01-01 12:00+05:30', 4, null),
             (6, 'awaiting_approval', timestamptz '2027-01-13 12:00+05:30', null, null)) as v(n, st, since, approver, ok)
join public.departments d on d.code = 'tech';
insert into public.opportunities (id, code, company_name, source, owner_id, stage, stage_entered_at) values
  (pg_temp.i(50), 'OPP-T39', 'HIDDENNAME', 'website', pg_temp.p(6), 'proposal', '2027-01-01 12:00+05:30');
insert into public.proposals (id, opportunity_id, version, status) values (pg_temp.i(51), pg_temp.i(50), 1, 'in_review');

select is((select r.bucket || ' ' || a.severity || ' ' || (a.params ->> 'days') from alerts.registry_sales() r join public.alert_rules a on a.code = r.code where r.code = 'proposal_approval_waiting'),
  'daily medium 3', 'registered: daily, medium, 3 days (spec A)');
select pg_temp.run('2027-01-16 11:59+05:30');
select is((select count(*)::int from public.alerts where rule_code = 'proposal_approval_waiting'), 0, 'quiet a minute before 3 days');
select pg_temp.run('2027-01-16 12:00+05:30');
select is(pg_temp.a(1), '1 1 04 medium 0', 'raised at 3 days, for the approver');
select is((select title || ' | ' || detail || ' | ' || link_path || ' | ' || record_type from public.alerts where dedupe_key = pg_temp.k(1)),
  'Project waiting for approval: T39-1 | Waiting since 13 Jan 12:00. The proposal is not sent before it is approved. | /tech/projects/T39-1 | project', 'its words and its link');
select is(pg_temp.a(2), '1 1 02 medium 0', 'an approver who cannot open the project: the Business Head has it');
select is(pg_temp.a(6), '1 1 02 medium 0', 'no approver: the Business Head has it');
select is(array[pg_temp.a(4), pg_temp.a(5)], '{0 0,0 0}'::text[], 'not once approved, nor while drafted');
select is((select count(*)::int from public.alerts where rule_code = 'proposal_approval_waiting' and record_type <> 'project'), 0, 'and never about a sales proposal (Q-15)');
select is((select count(*)::int from public.alerts a left join public.alert_events e on e.alert_id = a.id left join public.notifications n on n.alert_id = a.id
           where concat(a.title, a.detail, a.link_path, a.link_query, e.note, n.title, n.body) like '%HIDDENNAME%'), 0, 'the project''s name is not in the alert');
select is(pg_temp.told(1), 'alert_raised 04', 'the approver is told');
select is((select string_agg(lpad(n::text, 2, '0'), ' ' order by n) from generate_series(1, 14) n
           where pg_temp.as_person(n, format('select count(*) from public.alerts where dedupe_key = %L', pg_temp.k(1))) <> '0'),
          (select string_agg(lpad(n::text, 2, '0'), ' ' order by n) from generate_series(1, 14) n
           where pg_temp.as_person(n, format('select count(*) from public.projects where id = %L', pg_temp.i(1))) <> '0'),
  'for the 14 roles: read by exactly those who can open the project');
select pg_temp.run('2027-01-16 13:00+05:30');
select is(pg_temp.a(1), '1 1 04 medium 0', 'dedupe: the next run opens no second alert');
-- 9 working hours from Sat 16 Jan 12:00: 6.5 that day, 2.5 on Monday, so Mon 18 Jan 12:00.
select pg_temp.run('2027-01-18 11:59+05:30');
select is(pg_temp.a(1), '1 1 04 medium 0', 'under 1 working day more: not escalated');
select pg_temp.run('2027-01-18 12:00+05:30');
select is(pg_temp.a(1), '1 1 04 medium 3', 'after 1 working day more: escalated');
select is(pg_temp.told(1), 'alert_escalated 02, alert_raised 04', '... to the Business Head');
select is(pg_temp.told(3), 'alert_raised 02', 'an approver who is the Business Head is told once');

-- Approved, returned, sent again.
select is(pg_temp.as_person(4, format('select public.decide_project_proposal(id, true, null, jsonb_build_object(''name'', name, ''kind'', kind, ''brand_id'', brand_id, ''description'', description, ''proposal_version'', proposal_version))::text from public.projects where id = %L', pg_temp.i(1))), '', 'the approver approves');
select is(pg_temp.as_person(2, format('select public.decide_project_proposal(%L, false, ''Add a timeline'')::text', pg_temp.i(2))), '', 'the Business Head returns the other');
select pg_temp.run('2027-01-18 13:00+05:30');
select is((select string_agg(state || ' ' || resolution_note, ' | ') from public.alerts where dedupe_key in (pg_temp.k(1), pg_temp.k(2))),
  'auto_resolved Cleared: it was approved or returned. | auto_resolved Cleared: it was approved or returned.', 'both clear themselves');
update public.projects set status = 'awaiting_approval', waiting_since = '2027-01-18 14:00+05:30' where id = pg_temp.i(2);
select pg_temp.run('2027-01-21 13:59+05:30');
select is(pg_temp.a(2), '0 1', 'sent again: the 3 days start again');
select pg_temp.run('2027-01-21 14:00+05:30');
select is(pg_temp.a(2), '1 2 02 medium 0', '... and then it is a new episode');

select * from finish();
rollback;
