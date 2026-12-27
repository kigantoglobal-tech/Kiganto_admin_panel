-- P1-T04b: column write guards, part 2 (supabase/migrations/20261223120000_05c_column_guards.sql): the
-- role-limited columns of the P1-T04 draft column list and the system columns of daily updates. Same
-- harness and the same rule as 27_column_guards: for each guard, an allowed column change passes and a
-- change to another column by that role fails, as each of the 14 seeded users (pg_temp.matrix). The
-- guard list itself is pinned in 27_column_guards, section 0.
--   1 daily_updates (submitted_at, is_late: P1-T04 security round 1)
--   2 candidates (a hiring Team Lead changes no details: P1-T04 security L-6; stages: P4-T07, triggers/hiring)
--   3 saved_views.shared (Team Lead)       4 meetings.organizer_id (frozen; kind by the organiser)
--   5 decisions (owner frozen; decided by the Founder or the BH)   6 budget_plans.approved_by (DMH, AM)
--   7 content_items (TL, AM and synced columns)                    8 campaign_creators (TL columns)
-- Fixtures are fictional, inserted as postgres in this rolled-back transaction.
begin;
select plan(32);

-- ---- sign-in (the harness of 24_security_r2 and 25_workflow_integrity) ---------------------------------
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users values
  (1, 'founder', 'a0000000-0000-4000-8000-000000000001'), (2, 'bh', 'a0000000-0000-4000-8000-000000000002'),
  (3, 'dmh', 'a0000000-0000-4000-8000-000000000003'), (4, 'oh', 'a0000000-0000-4000-8000-000000000004'),
  (5, 'hos', 'a0000000-0000-4000-8000-000000000005'), (6, 'exec', 'a0000000-0000-4000-8000-000000000006'),
  (7, 'ops', 'a0000000-0000-4000-8000-000000000007'), (8, 'am', 'a0000000-0000-4000-8000-000000000008'),
  (9, 'tl', 'a0000000-0000-4000-8000-000000000009'), (10, 'emp', 'a0000000-0000-4000-8000-000000000010'),
  (11, 'hr', 'a0000000-0000-4000-8000-000000000011'), (12, 'talent', 'a0000000-0000-4000-8000-000000000012'),
  (13, 'fin', 'a0000000-0000-4000-8000-000000000013'), (14, 'admin', 'a0000000-0000-4000-8000-000000000014');

create function pg_temp.run_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    raise exception using errcode = 'XT003', message = n::text;  -- always undo the statement
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.keep_as(p uuid, q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := n::text;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

create function pg_temp.val_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then
    res := sqlstate;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- The message of the refusal (to show which layer refused).
create function pg_temp.msg_as(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'no error';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    raise exception using errcode = 'XT003', message = 'no error';
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- kept(k, v): a kept write's answer, read by the next statement (a scalar subquery in the same
-- statement as the write may be evaluated before it).
create temp table kept (k text primary key, v text) on commit drop;

create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.run_as(u.id, q), ' | ' order by u.n) from pg_temp.users u;
$$;

create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;

select is(
  array(select p.role::text from pg_temp.users u join public.people p on p.id = u.id order by u.n),
  '{founder,business_head,digital_marketing_head,operations_head,sales_head,sales_exec,sales_ops,account_manager,team_lead,employee,hr,talent,finance,portal_admin}'::text[],
  'the 14 seeded users hold the 14 roles in the order used below');

create function pg_temp.dept(code text) returns uuid language sql as $$
  select id from public.departments where departments.code = dept.code;
$$;

-- =====================================================================================================
-- 1. daily_updates: submitted_at is the database's first-submission time; is_late is derived
-- =====================================================================================================
select is(pg_temp.matrix($q$ insert into public.daily_updates (person_id, work_date, completed, submitted_at, is_late)
                             values (public.current_person_id(), current_date - 3, 'x', now() - interval '4 days', false) $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 1 1 1 42501'), 'control: everyone files their own daily update but the Portal Admin, who has none (docs/04 §3)');
insert into kept select 'DU1', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ insert into public.daily_updates (id, person_id, work_date, completed, submitted_at, is_late)
     values ('28e10000-0000-4000-8000-000000000001', public.current_person_id(),
             (select max(g)::date from generate_series(current_date - 12, current_date - 3, interval '1 day') g
              where work.is_working_day(g::date, public.current_person_id())),
             'Posted', now() - interval '4 days', false) $q$);
select is((select v from kept where k = 'DU1') || ' ' ||
          (select (submitted_at = now())::text || ' ' || is_late::text from public.daily_updates where id = '28e10000-0000-4000-8000-000000000001'),
  '1 true true', 'the Employee''s backdated submission for a working day at least three days back: the database records now() and is_late true (P1-T15: a day not owed is never late, so the day is a working day)');
insert into kept select 'DU2', pg_temp.keep_as('a0000000-0000-4000-8000-000000000010',
  $q$ update public.daily_updates set completed = 'Posted two reels', submitted_at = now() - interval '9 days', is_late = false
     where id = '28e10000-0000-4000-8000-000000000001' $q$);
select is((select v from kept where k = 'DU2') || ' ' ||
          (select completed || ' ' || (submitted_at = now())::text || ' ' || is_late::text from public.daily_updates where id = '28e10000-0000-4000-8000-000000000001'),
  '1 Posted two reels true true', 'the author edits the text; submitted_at and is_late keep the database''s values');
insert into kept select 'DU3', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
  $q$ insert into public.daily_updates (id, person_id, work_date, completed, is_late)
     values ('28e10000-0000-4000-8000-000000000002', public.current_person_id(), (now() at time zone 'Asia/Kolkata')::date + 1, 'Draft', true) $q$);
select is((select v from kept where k = 'DU3') || ' ' ||
          (select coalesce(submitted_at::text, 'null') || ' ' || coalesce(is_late::text, 'null') from public.daily_updates where id = '28e10000-0000-4000-8000-000000000002'),
  '1 null null', 'an unsubmitted draft is not late (is_late is not the author''s to set)');
insert into kept select 'DU4', pg_temp.keep_as('a0000000-0000-4000-8000-000000000009',
  $q$ update public.daily_updates set submitted_at = '2000-01-01' where id = '28e10000-0000-4000-8000-000000000002' $q$);
select is((select v from kept where k = 'DU4') || ' ' ||
          (select coalesce(submitted_at::text, 'null') || ' ' || coalesce(is_late::text, 'null') from public.daily_updates where id = '28e10000-0000-4000-8000-000000000002'),
  '42501 null null', 'submitting tomorrow''s (IST) update today is refused (P1-T04b round 3, security L-4); the draft stays unsubmitted');

-- =====================================================================================================
-- 2. candidates (L-6)
-- =====================================================================================================
-- CA1 for the social media requisition (its TL hires): Talent, HR, top read it. Since P4-T07 every stage goes through move_candidate.
insert into public.requisitions (id, department_id, role_title, requested_by) values
  ('28e20000-0000-4000-8000-000000000001', pg_temp.dept('social_media'), 'Content writer', 'a0000000-0000-4000-8000-000000000009');
insert into public.candidates (id, requisition_id, name, email) values
  ('28e20000-0000-4000-8000-000000000002', '28e20000-0000-4000-8000-000000000001', 'Candidate One', 'cand.one@kigantoglobal.test');
select is(pg_temp.matrix($q$ update public.candidates set stage = 'screened' where id = '28e20000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 0 42501 0 42501 42501 0 0'), 'P4-T07: nobody writes the stage directly (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.matrix($q$ update public.candidates set email = 'other@kigantoglobal.test' where id = '28e20000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 0 42501 1 0 0'), 'L-6: the hiring TL never overwrites the email it cannot read; HR reads (P4-T07) (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.candidates set name = 'Renamed' where id = '28e20000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 0 0 0 0 0 0 42501 0 42501 1 0 0'), 'the hiring TL changes no details (P2-T11: the Founder too)');

-- =====================================================================================================
-- 3. saved_views.shared (spec @tl)
-- =====================================================================================================
select is(pg_temp.matrix($q$ insert into public.saved_views (person_id, page_key, name, filters, shared)
                             values (public.current_person_id(), 'tasks', 'Mine', '{}', true) $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'saved_views: only a Team Lead files a view shared with the department (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ insert into public.saved_views (person_id, page_key, name, filters)
                             values (public.current_person_id(), 'tasks', 'Mine', '{}') $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 1 1 1 1'), 'control: everyone files a private view');
insert into public.saved_views (id, person_id, page_key, name, filters)
select ('28e30000-0000-4000-8000-0000000000' || lpad(u.n::text, 2, '0'))::uuid, u.id, 'tasks', 'Mine', '{}' from pg_temp.users u;
select is(pg_temp.matrix($q$ update public.saved_views set shared = true where person_id = public.current_person_id() $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501'),
  'saved_views: only a Team Lead shares its own view (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.saved_views set name = 'Renamed' where person_id = public.current_person_id() $q$),
  pg_temp.want('1 1 1 1 1 1 1 1 1 1 1 1 1 1'), 'control: everyone renames their own view');

-- =====================================================================================================
-- 4. meetings: the organiser is fixed (and so the kind is the organiser's)
-- =====================================================================================================
-- MT1: a client call on b1 organised by the AM, with the TL as participant.
insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id, brand_id) values
  ('28e40000-0000-4000-8000-000000000001', 'client_call', 'Demo foods monthly', now() + interval '1 day', now() + interval '1 day 1 hour',
   'a0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000001');
insert into public.meeting_participants (meeting_id, person_id) values
  ('28e40000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000009');
select is(pg_temp.matrix($q$ update public.meetings set kind = 'internal' where id = '28e40000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 1 0 0 0 0 0 0'), 'meetings: the organiser (the AM) changes the kind; nobody else writes MT1');
select is(pg_temp.msg_as('a0000000-0000-4000-8000-000000000008',
    $q$ update public.meetings set organizer_id = 'a0000000-0000-4000-8000-000000000009' where id = '28e40000-0000-4000-8000-000000000001' $q$),
  'meetings.organizer_id: the organiser is fixed when the meeting is booked (only the organiser changes its kind and details) (docs/04 §3)',
  'meetings: the organiser cannot hand MT1 over (refused by the guard, before the policy''s own check)');
select is(pg_temp.matrix($q$ update public.meetings set organizer_id = public.current_person_id() where id = '28e40000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('0 0 0 0 0 0 0 1 0 0 0 0 0 0'), 'meetings: nobody takes MT1 over by naming themselves organiser (the AM''s own name is a no-op)');

-- =====================================================================================================
-- 5. decisions: the raiser is fixed; the Founder or the Business Head decides
-- =====================================================================================================
-- DEC1 on b1, raised by the AM for the Founder.
insert into public.decisions (id, title, owner_id, decider_id, required_by, brand_id) values
  ('28e50000-0000-4000-8000-000000000001', 'Pause b1 Google ads?', 'a0000000-0000-4000-8000-000000000008',
   'a0000000-0000-4000-8000-000000000001', current_date + 5, 'b0000000-0000-4000-8000-000000000001');
select is(pg_temp.matrix($q$ update public.decisions set context = 'More data' where id = '28e50000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 1 0 0 0 0 0 0'), 'control: DEC1''s writers (Founder, BH, the raiser AM) add context');
select is(pg_temp.matrix($q$ update public.decisions set status = 'decided', decision = 'Pause for two weeks' where id = '28e50000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 42501 0 0 0 0 0 0'), 'decisions: only the Founder or the BH decides (spec status, decision @founder/bh)');
select is(pg_temp.matrix($q$ update public.decisions set owner_id = 'a0000000-0000-4000-8000-000000000009' where id = '28e50000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 42501 0 0 0 0 0 0'), 'decisions: the raiser is fixed (owner_id @sys), for every writer');
select is(pg_temp.matrix($q$ insert into public.decisions (title, owner_id, decider_id, required_by, decision)
                             values ('x', public.current_person_id(), 'a0000000-0000-4000-8000-000000000001', current_date + 5, 'Yes') $q$),
  pg_temp.want('1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501'),
  'decisions: a raiser (DMH, OH, Head of Sales, AM, TL) never files a decision already decided');

-- =====================================================================================================
-- 6. budget_plans.approved_by (spec @dmh/am)
-- =====================================================================================================
insert into public.budget_plans (id, brand_id, month, total, splits) values
  ('28e60000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002', '2027-01-01', 20000000, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]');
select is(pg_temp.matrix($q$ update public.budget_plans set total = total + 1 where id = '28e60000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('1 1 0 0 0 0 0 1 1 0 0 0 0 0'), 'control: BP1''s writers (BH, AM, TL) change it (P2-T11: the Founder too)');
select is(pg_temp.matrix($q$ update public.budget_plans set approved_by = public.current_person_id() where id = '28e60000-0000-4000-8000-000000000001' $q$),
  pg_temp.want('42501 42501 0 0 0 0 0 42501 42501 0 0 0 0 0'), 'budget_plans: nobody writes approved_by, the AM neither (P3-T10: approve_budget_plan(), triggers/competitors_budget) (P2-T11: the Founder reaches the row now, and the guard refuses)');
select is(pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.budget_plans (brand_id, month, total, splits, approved_by)
        values ('b0000000-0000-4000-8000-000000000002', '2027-02-01', 1, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]', public.current_person_id()) $q$)
  || ' ' || pg_temp.run_as('a0000000-0000-4000-8000-000000000009',
    $q$ insert into public.budget_plans (brand_id, month, total, splits) values ('b0000000-0000-4000-8000-000000000002', '2027-02-01', 1, '[{"channel": "Meta", "share_pct": 70, "reason": "Fixture"}, {"channel": "Google", "share_pct": 30, "reason": "Fixture"}]') $q$),
  '42501 1', 'budget_plans: the TL files a plan, never an approved one');

-- =====================================================================================================
-- 7. content_items (spec filled-by: owner, designer, QC, publish_correct @tl; client approval @am;
--    reach, engagements synced)
-- =====================================================================================================
insert into public.social_accounts (id, brand_id, platform, handle) values
  ('28e70000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'instagram', 't04b_demo_foods');
insert into public.content_items (id, brand_id, social_account_id, format, title, planned_publish_at, owner_id) values
  ('28e70000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', '28e70000-0000-4000-8000-000000000001',
   'reel', 'Soup of the week', now() + interval '2 days', 'a0000000-0000-4000-8000-000000000010');
select is(pg_temp.matrix($q$ update public.content_items set caption = 'New' where id = '28e70000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 1 0 0 0 0 42501 1 1 0 0 0 0'), 'control: CI1''s writers (DMH, TL, the owner Employee) edit the caption; the AM does not (P3-T05) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.content_items set qc_passed_by = public.current_person_id() where id = '28e70000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('22023 22023 42501 0 0 0 0 42501 22023 42501 0 0 0 0'), 'content_items: only the TL passes QC, and only with the answered checklist (22023; triggers/content_items) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.content_items set owner_id = 'a0000000-0000-4000-8000-000000000009' where id = '28e70000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('1 1 42501 0 0 0 0 42501 1 42501 0 0 0 0'), 'content_items: only the TL assigns the owner (the owner never hands it on) (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.content_items set client_approved_at = now() where id = '28e70000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 42501 0 0 0 0 42501 42501 42501 0 0 0 0'), 'content_items: nobody types the client''s approval; the AM records it as a review (P3-T05) (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');
select is(pg_temp.matrix($q$ update public.content_items set reach = 100, engagements = 10 where id = '28e70000-0000-4000-8000-000000000002' $q$),
  pg_temp.want('42501 42501 42501 0 0 0 0 42501 42501 42501 0 0 0 0'), 'content_items: nobody types the synced reach and engagements (P2-T11: the Founder and the Business Head reach the row now, and the guard refuses them)');

-- =====================================================================================================
-- 8. campaign_creators (spec: fee, disclosure_ok, approved @tl)
-- =====================================================================================================
insert into public.sectors (id, code, name) values ('28e80000-0000-4000-8000-0000000000a1', 't04b_food', 'T04b food');
insert into public.creators (id, name, handle, platform, sector_id) values
  ('28e80000-0000-4000-8000-000000000001', 'Creator One', 't04b_creator_one', 'instagram', '28e80000-0000-4000-8000-0000000000a1');
insert into public.influencer_campaigns (id, brand_id, name) values
  ('28e80000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000001', 'Winter creators');
insert into public.campaign_creators (id, campaign_id, creator_id) values
  ('28e80000-0000-4000-8000-000000000003', '28e80000-0000-4000-8000-000000000002', '28e80000-0000-4000-8000-000000000001');
-- P3-T07: accepted follows submitted, and the content and its disclosure are checked on content that came and is live.
update public.campaign_creators set status = 'submitted' where id = '28e80000-0000-4000-8000-000000000003';
select is(pg_temp.matrix($q$ update public.campaign_creators set status = 'accepted' where id = '28e80000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 1 0 0 0 0 1 1 1 0 0 0 0'), 'control: CC1''s writers (DMH, AM, TL, Employee) move its status (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.matrix($q$ update public.campaign_creators set fee = 500000 where id = '28e80000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 42501 0 0 0 0 42501 1 42501 0 0 0 0'), 'campaign_creators: only the TL agrees the fee (P2-T11: the Founder and the Business Head too)');
update public.campaign_creators set status = 'content_received', fee = 0, due_on = '2026-12-20', received_on = '2026-12-19' where id = '28e80000-0000-4000-8000-000000000003';
select is(pg_temp.matrix($q$ update public.campaign_creators set approved = true where id = '28e80000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 42501 0 0 0 0 42501 1 42501 0 0 0 0'), 'campaign_creators: only the TL approves the content (P2-T11: the Founder and the Business Head too)');
update public.campaign_creators set status = 'live', approved = true, live_url = 'https://social.example/p/1' where id = '28e80000-0000-4000-8000-000000000003';
select is(pg_temp.matrix($q$ update public.campaign_creators set disclosure_ok = true where id = '28e80000-0000-4000-8000-000000000003' $q$),
  pg_temp.want('1 1 42501 0 0 0 0 42501 1 42501 0 0 0 0'), 'campaign_creators: only the TL confirms its disclosure (P2-T11: the Founder and the Business Head too)');

select * from finish();
rollback;
