-- P4-T08 round 2: who may approve a proposal or accept a milestone in any number of saves (S-1, Q-3, Q-5), the
-- approval is for what the approver saw (S-2), no way round the approval through a hold (Q-4), the list of secrets
-- (S-4, S-5), the newest run of each metric (Q-6). The rest of the flow is triggers/tech. Two sessions at once are
-- in the build report: a pgTAP file has only one.
begin;
select plan(70);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- 02 Business Head, 04 Operations Head (Tech by a grant), 08 the Account Manager of b1, 09 Team Lead of social
-- media (opens b1's projects). Fixtures: 91 the Tech Team Lead, 92 a developer.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('30100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
insert into public.people (id, auth_user_id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.short, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(91), 'tech.lead@kigantoglobal.test', 'Omkar Fixture', 'Omkar F.', 'team_lead', pg_temp.p(2)),
             (pg_temp.p(92), 'tech.dev@kigantoglobal.test', 'Priya Fixture', 'Priya F.', 'employee', pg_temp.p(91)))
     as v(id, mail, name, short, role, boss)
join public.departments d on d.code = 'tech';
update public.departments set lead_person_id = pg_temp.p(91) where code = 'tech';

create function pg_temp.act(p int, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'done ' || n;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(p int, q text) returns text language plpgsql as $$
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
-- Several saves of project n, one after the other, by "<person>:<columns>".
create function pg_temp.saves(n int, variadic s text[]) returns text language plpgsql as $$
declare
  x text;
  res text[] := '{}';
begin
  foreach x in array s loop
    res := res || left(pg_temp.act(split_part(x, ':', 1)::int, format('update public.projects set %s where id = %L', substr(x, strpos(x, ':') + 1), pg_temp.i(n))), 6);
  end loop;
  return array_to_string(res, ' | ');
end $$;
create function pg_temp.owner(n int) returns text language sql as $$ select format('owner_id = %L', pg_temp.p(n)) $$;
create function pg_temp.approver(n int) returns text language sql as $$ select format('approver_id = %L', pg_temp.p(n)) $$;
create function pg_temp.ask(n int) returns text language sql as $$ select format('status = ''awaiting_approval'', approver_id = %L', pg_temp.p(n)) $$;
-- What the page shows of the proposal now, and a decision on it.
create function pg_temp.seen(n int) returns jsonb language sql stable as $$
  select to_jsonb(x) from (select name, kind, brand_id, description, proposal_version from public.projects where id = pg_temp.i(n)) x;
$$;
create function pg_temp.decide(p int, n int, s jsonb, ok boolean default true, note text default null) returns text language sql as $$
  select pg_temp.act(p, format('select public.decide_project_proposal(%L, %L, %L, %L)', pg_temp.i(n), ok, note, s));
$$;
create function pg_temp.st(n int) returns text language sql stable as $$
  select concat_ws(' ', status, coalesce(right(approved_by::text, 2), '-'), case when waiting_since = now() then 'now' when waiting_since is null then '-' else 'since' end)
  from public.projects where id = pg_temp.i(n);
$$;
-- Tech projects of b1 in proposal drafting, by their owner; the wait can be put in the past as the table owner.
create function pg_temp.new(n int, o int, st text default 'proposal_drafting') returns void language sql as $$
  insert into public.projects (id, code, brand_id, unit_id, department_id, name, kind, owner_id, status, value, description)
  select pg_temp.i(n), 'T31-' || n, 'b0000000-0000-4000-8000-000000000001', d.unit_id, d.id, 'Store', 'website', pg_temp.p(o), st::public.project_status, 5000000, 'Scope v1'
  from public.departments d where d.code = 'tech';
$$;
create function pg_temp.waited(n int) returns void language sql as $$
  update public.projects set waiting_since = now() - interval '2 days' where id = pg_temp.i(n);
$$;

-- ---------------------------------------------------------------- S-1: the owner gives it away and approves it
select pg_temp.new(1, 91);
select is(pg_temp.saves(1, '4:' || pg_temp.ask(2)), 'done 1', 'the Operations Head asks; the Team Lead 91 owns the project');
select pg_temp.waited(1);
select is(pg_temp.saves(1, '91:' || pg_temp.owner(92)), 'done 1', '91 gives the ownership away');
select is(pg_temp.st(1), 'awaiting_approval - now', '... which starts the wait again');
select is(pg_temp.saves(1, '91:' || pg_temp.approver(91)), '22023:', '91 does not become its approver');
select is(pg_temp.saves(1, '4:' || pg_temp.approver(91), '8:' || pg_temp.approver(91), '2:' || pg_temp.approver(91)), '22023: | 22023: | 22023:', '... nor does anyone make 91 its approver');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(2), pg_temp.p(91), work.local_date(now()), work.local_date(now()), '{approvals}');
select matches(pg_temp.decide(91, 1, pg_temp.seen(1)), '^42501: proposal: its approver', '91 covers the approver, and still does not approve it');
select is(pg_temp.saves(1, '91:status = ''proposal_drafting''', '4:' || pg_temp.ask(91)), 'done 1 | 22023:', 'taking it back and asking again changes nothing');
select is(pg_temp.saves(1, '4:' || pg_temp.ask(2)), 'done 1', 'asked again, with the Business Head');
select is((select approval_owner_ids from public.projects where id = pg_temp.i(1)), array[pg_temp.p(91), pg_temp.p(92)], 'everyone who has owned it since the first request is kept');
select is(pg_temp.act(4, format('update public.projects set approval_owner_ids = null, approval_asker_ids = null, proposal_version = 1, needs_approval = false where id = %L', pg_temp.i(1))), 'done 1', 'typing over that record');
select is((select concat_ws(' ', cardinality(approval_owner_ids), approval_asker_ids = array[pg_temp.p(4)], needs_approval) from public.projects where id = pg_temp.i(1)), '2 t t', '... changes nothing');
select is(pg_temp.decide(2, 1, pg_temp.seen(1)), 'done 1', 'the Business Head approves it');

-- Whoever changes the owner or the approver while it waits, though they never owned it or asked.
select pg_temp.new(2, 92);
select is(pg_temp.saves(2, '4:' || pg_temp.ask(2)), 'done 1', 'asked by the Operations Head, of the Business Head');
select pg_temp.waited(2);
select is(pg_temp.saves(2, '91:' || pg_temp.approver(9)), 'done 1', '91 names another approver');
select is(pg_temp.st(2), 'awaiting_approval - now', '... which starts the wait again');
select is(pg_temp.saves(2, '8:' || pg_temp.approver(91)), '22023:', 'the Account Manager cannot hand it to 91 after that');
select is(pg_temp.saves(2, '8:' || pg_temp.owner(8), '8:' || pg_temp.owner(92), '4:' || pg_temp.approver(91)), 'done 1 | done 1 | 22023:', '... not after more changes either');
select is((select approval_asker_ids from public.projects where id = pg_temp.i(2)), array[pg_temp.p(4), pg_temp.p(8), pg_temp.p(91)], 'who asked and who changed the owner or the approver');
-- The approver changes the owner: they would have to name someone else.
select is(pg_temp.saves(2, '9:' || pg_temp.owner(91)), 'done 0', 'an approver who does not lead the project changes nothing (policy, unchanged)');
select pg_temp.new(3, 92);
select is(pg_temp.saves(3, '91:' || pg_temp.ask(4), '4:' || pg_temp.owner(91)), 'done 1 | 22023:', 'an approver does not change the owner and stay approver');
select is(pg_temp.saves(3, '4:' || pg_temp.owner(91) || ', ' || pg_temp.approver(2)), 'done 1', '... they hand the approval on in the same save');
select matches(pg_temp.decide(4, 3, pg_temp.seen(3)), '^42501', '... and do not decide any more');
-- A handover by a function of the database, not by a save of the page.
update public.projects set owner_id = pg_temp.p(4) where id = pg_temp.i(3);
select is((select approval_owner_ids from public.projects where id = pg_temp.i(3)), array[pg_temp.p(4), pg_temp.p(91), pg_temp.p(92)], 'an owner set by a job is kept too');

-- An owner who never asked, covering the approver (review mutant 1).
select pg_temp.new(4, 91);
select is(pg_temp.saves(4, '8:' || pg_temp.ask(4)), 'done 1', 'asked by the Account Manager, of the Operations Head');
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(4), pg_temp.p(91), work.local_date(now()), work.local_date(now()), '{approvals}'),
       (pg_temp.p(4), pg_temp.p(9), work.local_date(now()), work.local_date(now()), '{approvals}');
select matches(pg_temp.decide(91, 4, pg_temp.seen(4)), '^42501', 'the owner covers the approver: refused');

-- One save that gives the project away and asks for the approval.
select pg_temp.new(9, 91);
select is(pg_temp.saves(9, '4:' || pg_temp.owner(92) || ', ' || pg_temp.ask(91)), '22023:', 'the owner until this very save is not its approver');
select is(pg_temp.saves(9, '4:' || pg_temp.owner(92) || ', ' || pg_temp.ask(2)), 'done 1', '... with the Business Head as approver it is asked');
select is(pg_temp.saves(9, '8:' || pg_temp.approver(91)), '22023:', '... and nobody names that owner later');

-- ---------------------------------------------------------------- Q-3 and the Business Head
select pg_temp.new(5, 92);
select is(pg_temp.saves(5, '91:' || pg_temp.ask(91)), '22023:', 'whoever asks does not name themself');
select is(pg_temp.val(91, format('select string_agg(right(person_id::text, 2), '' '' order by person_id) from public.tech_project_people(%L) where can_approve', pg_temp.i(5))), '01 02 04 09', '... and is not in the list they choose from (P2-T11)');
select is(pg_temp.val(4, format('select string_agg(right(person_id::text, 2), '' '' order by person_id) from public.tech_project_people(%L) where can_approve', pg_temp.i(5))), '01 02 09 91', '... which is made for the person asking (P2-T11)');
update public.projects set owner_id = pg_temp.p(2) where id = pg_temp.i(5);
select is(pg_temp.saves(5, '2:' || pg_temp.ask(2)), 'done 1', 'the Business Head asks themself, on a project they own');
select is(pg_temp.decide(2, 5, pg_temp.seen(5)), 'done 1', '... and approves it (user decision)');

-- ---------------------------------------------------------------- S-2: approved as seen
create temp table shown (at text primary key, s jsonb) on commit drop;
insert into shown values ('first', pg_temp.seen(4));
delete from public.notifications where record_id = pg_temp.i(4);
select is(pg_temp.saves(4, '91:description = ''Scope v2'''), 'done 1', 'the scope changes while it waits');
select matches(pg_temp.decide(4, 4, (select s from shown where at = 'first')), '^22023: proposal: it changed after this page was opened', 'approving the page that showed the old scope is refused');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || title || '. ' || body, ' | ' order by recipient_id) from public.notifications where record_id = pg_temp.i(4)),
  '04 Proposal changed: T31-4. It changed while it waits for your approval. Read it again before you decide. | 09 Proposal changed: T31-4. It changed while it waits for your approval. Read it again before you decide.',
  'the approver and whoever covers them are told (not 91, who made the change), and not what changed');
insert into shown values ('second', pg_temp.seen(4));
delete from public.notifications where record_id = pg_temp.i(4);
select is(pg_temp.saves(4, '8:value = 99900000'), 'done 1', 'the Account Manager changes the value, which the Operations Head may not read');
select is(pg_temp.val(4, format('select concat_ws('' '', value is null, (select proposal_version from public.projects where id = p.id)) from public.projects_public p where id = %L', pg_temp.i(4))), 't 3', '... they read a new version and no value');
select is(pg_temp.decide(4, 4, (select s from shown where at = 'second')), '22023: proposal: it changed after this page was opened; read it again, then decide', '... and are refused, with no word about the value');
select is((select count(*)::int from public.notifications where record_id = pg_temp.i(4) and title = 'Proposal changed: T31-4' and concat(title, body) !~* 'value|999'), 3, '... the approver and both covers told, with no word about it either');
select matches(pg_temp.decide(4, 4, null), '^22023: proposal: it changed', 'an approval that says nothing of what was seen is refused');
select matches(pg_temp.decide(4, 4, pg_temp.seen(4) || '{"name": "Shop"}'), '^22023: proposal: it changed', 'nor with the right version and another name');
select is(pg_temp.saves(4, '91:health = ''green'''), 'done 1', 'a change of something else');
select is(pg_temp.decide(4, 4, pg_temp.seen(4) || '{"proposal_version": 3}'), 'done 1', '... does not stand in the way');
select is(pg_temp.saves(4, '8:value = 100'), 'done 1', 'a change of the value after the approval');
select is(pg_temp.st(4), 'awaiting_approval - now', '... asks for it again (review mutant 2)');
select is(pg_temp.decide(4, 4, (select s from shown where at = 'first'), false, 'Too dear'), 'done 1', 'returning it needs no version: it approves nothing');

-- ---------------------------------------------------------------- Q-4: no way round through a hold
select pg_temp.new(6, 92);
select is(pg_temp.saves(6, '91:status = ''on_hold''', '91:status = ''live''', '91:status = ''planning''', '91:status = ''active'''), 'done 1 | 22023: | 22023: | 22023:', 'drafting, on hold, then any later step: refused');
select matches(pg_temp.act(91, format('update public.projects set status = ''build'' where id = %L', pg_temp.i(6))), 'was never approved, so it goes back to proposal drafting', '... with the reason');
select is(pg_temp.saves(6, '91:status = ''cancelled''', '91:status = ''planning''', '91:status = ''proposal_drafting'''), 'done 1 | 22023: | done 1', 'nor through a cancellation; back to drafting is open');
select is(pg_temp.saves(6, '91:' || pg_temp.ask(4)), 'done 1', 'asked');
select is(pg_temp.decide(4, 6, pg_temp.seen(6)), 'done 1', 'approved');
select is(pg_temp.saves(6, '91:status = ''proposal_sent''', '91:status = ''on_hold''', '91:status = ''build'''), 'done 1 | done 1 | done 1', 'once approved, a hold leads back to any step');
select pg_temp.new(7, 92, 'planning');
select is(pg_temp.saves(7, '91:status = ''on_hold''', '91:status = ''build'''), 'done 1 | done 1', 'a project that started at planning has no proposal to approve');

-- ---------------------------------------------------------------- Q-5: one's own milestone
create function pg_temp.ms(p int, n int, st text) returns text language sql as $$
  select left(pg_temp.act(p, format('update public.milestones set status = %L where id = %L', st, pg_temp.i(n))), 6);
$$;
select pg_temp.new(8, 91);
insert into public.project_members (project_id, person_id) values (pg_temp.i(8), pg_temp.p(92));
insert into public.milestones (id, project_id, name, due_on) values
  (pg_temp.i(81), pg_temp.i(8), 'Beta', '2027-02-01'), (pg_temp.i(82), pg_temp.i(8), 'Launch', '2027-03-01'), (pg_temp.i(83), pg_temp.i(8), 'Later', '2027-04-01');
select is(pg_temp.ms(92, 81, 'submitted'), 'done 1', 'the developer hands in a milestone; the Team Lead 91 owns the project');
select is(pg_temp.saves(8, '91:' || pg_temp.owner(92)), 'done 1', '91 gives the ownership away');
select is(pg_temp.ms(91, 81, 'accepted'), '42501:', '... and does not accept the milestone');
select is(pg_temp.ms(92, 81, 'in_progress') || ' | ' || pg_temp.ms(92, 81, 'submitted') || ' | ' || pg_temp.ms(91, 81, 'accepted'), 'done 1 | done 1 | 42501:', '... not after it is handed in again either');
select is(pg_temp.saves(8, '4:' || pg_temp.owner(91), '4:' || pg_temp.owner(92)) || ' | ' || pg_temp.ms(4, 81, 'accepted'), 'done 1 | done 1 | 42501:', 'nor whoever changed the owner while it waits');
select is(pg_temp.ms(8, 81, 'accepted'), 'done 1', 'the Account Manager accepts it');
select is(pg_temp.ms(91, 82, 'submitted') || ' | ' || pg_temp.ms(91, 82, 'accepted'), 'done 1 | 42501:', 'whoever hands a milestone in does not accept it');
select is(pg_temp.act(91, format('update public.milestones set accept_barred_ids = null where id = %L', pg_temp.i(82))) || ' | ' || pg_temp.ms(91, 82, 'accepted'), 'done 1 | 42501:', '... and does not wipe that record');
select is((select accept_barred_ids from public.milestones where id = pg_temp.i(83)), null, 'a milestone nobody handed in bars nobody');
update public.projects set owner_id = pg_temp.p(2) where id = pg_temp.i(8);
select is(pg_temp.ms(2, 83, 'submitted') || ' | ' || pg_temp.ms(2, 83, 'accepted'), 'done 1 | done 1', 'the Business Head accepts their own (user decision)');

-- ---------------------------------------------------------------- S-4, S-5: secrets
select is(array(select x from unnest(array[
    'Password (admin): ' || 'Admin@123', 'login: admin / ' || 'Admin@123', 'pass: ' || 'Kiganto@123', 'pw=' || 'Kiganto@123', 'password - ' || 'Kiganto@123',
    'PASSWORD => ' || 'Abc12345', 'the password is ' || 'Kiganto@123', 'OTP ' || '483920', 'Authorization: Bearer ' || 'abc123def456ghi7', 'https://example.com/x?a=1&key=' || 'abc123def456',
    'EAAB' || 'wzLixnjYBO0123456789', 'SG.' || 'abcdefghijkl.mnopqrstuv', 'whsec_' || 'abcdefghijkl1234', 'Aadhaar number: ' || '1234 5678 9012', 'token: ' || 'a1b2c3d4e5f6'
  ]) x where not private.looks_like_secret(x)), '{}'::text[], 'the forms the review found, and their neighbours');
select is(array(select x from unnest(array[
    'OTP: 6-digit code is not sent', 'token: v2-rotation', 'API key is SHA-256 hashed now', 'Password: 8-character minimum is not checked', 'Login: button does nothing',
    'Bearer authentication fails', 'First pass - 3 tests left', 'Aadhaar upload is not needed', 'Order 123456789012 shows twice', 'Pin code field is empty', 'https://example.com/?key=home'
  ]) x where private.looks_like_secret(x)), '{}'::text[], 'ordinary words about them');
select is(pg_temp.act(91, format('insert into public.project_members (project_id, person_id, role) values (%L, %L, %L)', pg_temp.i(7), pg_temp.p(92), 'admin password: ' || 'Hunter2!!x')),
  '22023: project_members.role: looks like a password, key, login or account number; leave it out (G-06, G-07)', 'what a member does holds no password');
select is(pg_temp.act(91, format('insert into public.project_members (project_id, person_id, role) values (%L, %L, ''  Developer '')', pg_temp.i(7), pg_temp.p(92))), 'done 1', '... and takes plain words');

-- ---------------------------------------------------------------- Q-6: the newest run of each metric
insert into public.evaluations (project_id, metric, value, run_at) values (pg_temp.i(7), 'groundedness', 0.5, '2025-01-01');
insert into public.evaluations (project_id, metric, value, run_at)
select pg_temp.i(7), case when n % 2 = 0 then 'Accuracy' else 'accuracy' end, n, timestamptz '2026-01-01' + n * interval '1 hour' from generate_series(1, 250) n;
select is(pg_temp.val(91, format('select string_agg(metric || '' '' || value, '', '' order by metric) from public.tech_latest_evaluations(%L)', pg_temp.i(7))), 'Accuracy 250, groundedness 0.5',
  'the newest run of each metric, also one from before 250 others');
select is((select string_agg(lpad(n::text, 2, '0'), ' ' order by n) from generate_series(1, 14) n
           where pg_temp.val(n, format('select count(*)::text from public.tech_latest_evaluations(%L)', pg_temp.i(7))) <> '0'),
          (select string_agg(lpad(n::text, 2, '0'), ' ' order by n) from generate_series(1, 14) n
           where pg_temp.val(n, format('select count(*)::text from public.projects where id = %L', pg_temp.i(7))) <> '0'), 'for the 14 roles: read by exactly those who can open the project');

select * from finish();
rollback;
