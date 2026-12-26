-- P3-T07: influencer campaigns (20261225170000_30_influencer): the draft sectors, who writes what on a
-- creator, the outreach log and its follow-ups, the campaign pipeline of docs/02 F13 and what each status
-- rests on, the client's answer, and that contact details stay where docs/04 §6 puts them. Row reach per
-- role is 16_agency; here every role meets the new rules, with an Influencer Team Lead and Employee added,
-- because the seed has nobody in that department.
begin;
select plan(81);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- 71 the Influencer Team Lead, 72 an Influencer Employee, on b1.
insert into public.people (id, auth_user_id, work_email, full_name, role, unit_id, department_id, manager_id, employment_status)
select v.id, v.id, v.mail, v.name, v.role::public.app_role, d.unit_id, d.id, v.boss, 'active'
from (values (pg_temp.p(71), 'inf.lead@kigantoglobal.test', 'Leela Fixture', 'team_lead', pg_temp.p(3)),
             (pg_temp.p(72), 'inf.emp@kigantoglobal.test', 'Imran Fixture', 'employee', pg_temp.p(71)))
     as v(id, mail, name, role, boss)
join public.departments d on d.code = 'influencer';
insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.p(72), 'executor', d.id, '2026-01-01'
from public.departments d where d.code = 'influencer';

create temp table users (n int primary key, who text not null, id uuid not null) on commit drop;
insert into users
select x.n, x.who, pg_temp.p(case x.n when 15 then 71 when 16 then 72 else x.n::int end)
from unnest('{founder,bh,dmh,oh,hos,exec,ops,am,tl,emp,hr,talent,fin,admin,itl,iemp}'::text[]) with ordinality x(who, n);

-- One statement as that person. keep: it stays and answers 'done <rows>' or 'SQLSTATE: message'.
-- Without keep it is undone and answers the rows or the SQLSTATE.
create function pg_temp.act(p uuid, q text, keep boolean default true) returns text language plpgsql as $$
declare
  n bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics n = row_count;
    res := 'done ' || n;
    if not keep then
      raise exception using errcode = 'XT003', message = n::text;
    end if;
  exception
    when sqlstate 'XT003' then res := sqlerrm;
    when others then res := case when keep then sqlstate || ': ' || sqlerrm else sqlstate end;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.matrix(q text) returns text language sql as $$
  select string_agg(u.who || ' ' || pg_temp.act(u.id, q, false), ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.want(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || x.v, ' | ' order by u.n)
  from pg_temp.users u join unnest(regexp_split_to_array(trim(v), '\s+')) with ordinality x(v, n) on x.n = u.n;
$$;
create function pg_temp.everyone(v text) returns text language sql as $$
  select string_agg(u.who || ' ' || v, ' | ' order by u.n) from pg_temp.users u;
$$;
create function pg_temp.id(kind int, n int) returns uuid language sql immutable as $$
  select ('30' || kind || '00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

-- =====================================================================================================
-- 1. The draft sectors (Q-16)
-- =====================================================================================================
select is((select count(*)::int || ' ' || count(distinct lower(name)) from public.sectors), '28 28', '28 draft sectors are seeded, no name twice');

insert into public.creators (id, name, handle, platform, sector_id, contact_email, contact_phone)
select pg_temp.id(1, v.n), v.name, v.handle, 'instagram', s.id, v.mail::extensions.citext, v.phone
from (values (1, 'Creator One', '@inf_one', 'inf.one@creators.test', '0000071001'),
             (2, 'Creator Two', '@inf_two', null, null),
             (3, 'Creator Three', '@inf_three', null, null)) v(n, name, handle, mail, phone)
join public.sectors s on s.code = 'food';
insert into public.influencer_campaigns (id, brand_id, name) values
  (pg_temp.id(2, 1), 'b0000000-0000-4000-8000-000000000001', 'Fixture launch'),
  (pg_temp.id(2, 2), 'b0000000-0000-4000-8000-000000000001', 'Fixture festive');
insert into public.campaign_creators (id, campaign_id, creator_id) values (pg_temp.id(3, 1), pg_temp.id(2, 1), pg_temp.id(1, 1));
insert into public.creator_outreach (id, creator_id, by_id, at) values (pg_temp.id(4, 1), pg_temp.id(1, 1), pg_temp.p(72), now() - interval '3 days');

-- =====================================================================================================
-- 2. Contact details (docs/04 §6: the Influencer department and the DMH; the Founder and the BH, §1)
-- =====================================================================================================
select is(pg_temp.matrix($q$ select 1 from public.creators_public where contact_email is not null or contact_phone is not null $q$),
  pg_temp.want('1 1 1 0 0 0 0 0 0 0 0 0 0 0 1 1'), 'contact details: Founder, BH, DMH and the Influencer department; nobody else, though Head of Sales, AM, TL and Employee read the creator');
select is(pg_temp.matrix('select contact_email, contact_phone from public.creators'), pg_temp.everyone('42501'),
  'contact details are not on the table for anyone');
select is(pg_temp.matrix('select 1 from public.creators_public where name = ''Creator One'''),
  pg_temp.want('1 1 1 0 1 0 0 1 1 1 0 0 0 0 1 1'), 'control: who reads that creator at all');

-- =====================================================================================================
-- 3. Creators: who writes what
-- =====================================================================================================
create function pg_temp.new_creator(handle text, more_cols text default '', more_vals text default '') returns text language sql as $$
  select format('insert into public.creators (name, handle, platform, sector_id%s) select ''Fixture'', %L, ''instagram'', id%s from public.sectors where code = ''travel''',
                more_cols, handle, more_vals);
$$;
select is(pg_temp.matrix(pg_temp.new_creator('@inf_new')),
  pg_temp.want('42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 1'), 'creators insert: the DMH and the Influencer department');
select is(pg_temp.matrix(format('update public.creators set status = ''do_not_use'' where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 42501'), 'do not use: the DMH and the Influencer Team Lead, not the Employee');
select is(pg_temp.matrix(format('update public.creators set internal_score = 4.5 where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 42501'), 'the score: the DMH and the Influencer Team Lead, not the Employee');
select is(pg_temp.matrix(format('update public.creators set city = ''Pune'', contact_phone = ''0000071002'' where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 1'), 'control: the pool''s writers change the rest');
select is(pg_temp.matrix(format('update public.creators set last_outreach_at = now() where id = %L', pg_temp.id(1, 1))),
  pg_temp.want('0 0 42501 0 0 0 0 0 0 0 0 0 0 0 42501 42501'), 'last_outreach_at: nobody types it');
select is(pg_temp.matrix(format('update public.creators set id = gen_random_uuid() where id = %L', pg_temp.id(1, 3))),
  pg_temp.want('0 0 42501 0 0 0 0 0 0 0 0 0 0 0 42501 42501'), 'the id never changes');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_creator('@inf_x', ', internal_score', ', 5')), '42501: creators: the Team Lead scores a creator and marks one do not use (spec @tl)', 'the Employee does not file a scored creator');
select is(pg_temp.act(pg_temp.p(71), pg_temp.new_creator('@inf_x', ', last_outreach_at', ', now()')), '42501: creators.last_outreach_at: written from the outreach log (spec @sys)', 'nor does anyone file one with an outreach day');

select is(pg_temp.act(pg_temp.p(72), pg_temp.new_creator('  @@Inf_Mixed ', ', id', ', ''30100000-0000-4000-8000-0000000000ff''')), 'done 1', 'the Employee files a creator');
select is((select handle || ' ' || status || ' ' || (id = '30100000-0000-4000-8000-0000000000ff')::text from public.creators where handle ilike '%mixed%'),
  '@inf_mixed active false', 'the handle gets one spelling, the status is active and the id is the database''s');
select is(left(pg_temp.act(pg_temp.p(72), pg_temp.new_creator('INF_MIXED')), 5), '23505', 'the same handle in another spelling is the same creator');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_creator('someone@creators.test')), '22023: creators.handle: the handle only, not an address or a link', 'an email address is not a handle');
select is(pg_temp.act(pg_temp.p(72), pg_temp.new_creator('https://x.test/a')), '22023: creators.handle: the handle only, not an address or a link', 'nor is a link');

-- Limits, for every writer.
create function pg_temp.fails(q text) returns text language plpgsql as $$
declare
  c text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics c = constraint_name;
  return sqlstate || ' ' || c;
end $$;
create function pg_temp.set1(t text, sets text, id uuid) returns text language sql as $$
  select pg_temp.fails(format('update public.%I set %s where id = %L', t, sets, id));
$$;
select is(pg_temp.set1('creators', v.s, pg_temp.id(1, 1)), v.w, 'creators: ' || v.s)
from (values ($$profile_url = 'http://insta.example/a'$$, '23514 creators_profile_url_https'),
             ($$profile_url = 'https://user:pass@insta.example/a'$$, '23514 creators_profile_url_https'),
             ($$profile_url = 'javascript:alert(1)'$$, '23514 creators_profile_url_https'),
             ($$profile_url = 'https://insta.example/a?hl=en'$$, 'no error'),
             ($$rate_card = '{"reel": 1250000, "story": 0}'$$, 'no error'),
             ($$rate_card = '{"reel": 12.5}'$$, '23514 creators_rate_card_paise'),
             ($$rate_card = '{"reel": "12500"}'$$, '23514 creators_rate_card_paise'),
             ($$rate_card = '{"reel": -1}'$$, '23514 creators_rate_card_paise'),
             ($$engagement_rate = 101$$, '23514 creators_engagement_rate_percent'),
             ($$internal_score = 0.5$$, '23514 creators_internal_score_1_to_5'),
             ($$status = 'blocked'$$, '23514 creators_status_known')) v(s, w);

-- =====================================================================================================
-- 4. Outreach and follow-ups
-- =====================================================================================================
select is(pg_temp.matrix('select 1 from public.creator_outreach'), pg_temp.want('1 1 1 0 1 0 0 0 0 0 0 0 0 0 1 1'), 'the outreach log: the creator database''s readers');
select is(pg_temp.matrix(format('insert into public.creator_outreach (creator_id, by_id, channel, follow_up_on) values (%L, public.current_person_id(), ''email'', current_date + 3)', pg_temp.id(1, 1))),
  pg_temp.want('42501 42501 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 1'), 'outreach insert, with a follow-up day: the DMH and the Influencer department');
select is(pg_temp.matrix(format('update public.creator_outreach set follow_up_on = current_date + 5 where id = %L', pg_temp.id(4, 1))),
  pg_temp.want('0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 1'), 'a follow-up day is set by the same people');
select is(pg_temp.act(pg_temp.p(72), format('insert into public.creator_outreach (creator_id, by_id, channel, at) values (%L, %L, ''email'', now() - interval ''9 days'')', pg_temp.id(1, 2), pg_temp.p(72))), 'done 1', 'the Employee logs a contact');
select is((select (o.at = now())::text || ' ' || (c.last_outreach_at = now())::text || ' ' || o.responded::text from public.creator_outreach o join public.creators c on c.id = o.creator_id where o.creator_id = pg_temp.id(1, 2)),
  'true true false', 'the time is now, whatever was sent, and the creator shows it as the latest outreach');
create function pg_temp.out1(p int, sets text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format('update public.creator_outreach set %s where id = %L', sets, pg_temp.id(4, 1)));
$$;
select is(left(pg_temp.out1(71, format('creator_id = %L', pg_temp.id(1, 2))), 5) || left(pg_temp.out1(71, format('by_id = %L', pg_temp.p(71))), 5) || left(pg_temp.out1(71, 'at = now()'), 5),
  '425014250142501', 'whom, who and when never change');
select is(pg_temp.out1(72, 'follow_up_on = (now() at time zone ''Asia/Kolkata'')::date - 1'), '22023: creator_outreach.follow_up_on: a follow-up is today or later', 'a follow-up is not in the past');
select is(pg_temp.out1(72, 'follow_up_on = (now() at time zone ''Asia/Kolkata'')::date'), 'done 1', 'today (India) is fine');
select is(pg_temp.out1(72, 'responded = true, responded_at = now() + interval ''1 day'''), '22023: creator_outreach.responded_at: the reply came after the contact and not in the future', 'no reply from tomorrow');
select is(pg_temp.out1(72, 'responded = true, responded_at = now() - interval ''4 days'''), '22023: creator_outreach.responded_at: the reply came after the contact and not in the future', 'nor from before the contact');
select is(pg_temp.out1(72, 'responded = true'), 'done 1', 'a reply is recorded');
select is((select (responded_at = now())::text || ' ' || (follow_up_on is not null)::text from public.creator_outreach where id = pg_temp.id(4, 1)), 'true true', 'dated now; the follow-up stays until there is an outcome');
select is(pg_temp.out1(72, 'outcome = ''Agreed to two reels'''), 'done 1', 'the outcome closes it');
select ok((select follow_up_on is null from public.creator_outreach where id = pg_temp.id(4, 1)), 'and ends the follow-up');
select is(pg_temp.out1(72, 'responded = false'), 'done 1', 'taking a reply back');
select ok((select responded_at is null from public.creator_outreach where id = pg_temp.id(4, 1)), 'takes its day back too');

-- =====================================================================================================
-- 5. Campaigns
-- =====================================================================================================
select is(pg_temp.matrix($q$ insert into public.influencer_campaigns (brand_id, name, budget) values ('b0000000-0000-4000-8000-000000000001', 'Spring', 5000000) $q$),
  pg_temp.want('42501 42501 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 1 1'), 'campaign insert on b1: DMH, and Team Leads and Employees in scope');
select is(pg_temp.act(pg_temp.p(71), format('update public.influencer_campaigns set brand_id = ''b0000000-0000-4000-8000-000000000003'' where id = %L', pg_temp.id(2, 1))),
  '42501: influencer_campaigns: a campaign stays on its brand; cancel it and file it on the other one', 'a campaign stays on its brand, even for a lead who reaches both');
select is(pg_temp.set1('influencer_campaigns', v.s, pg_temp.id(2, 1)), v.w, 'influencer_campaigns: ' || v.s)
from (values ($$start_on = '2027-02-01', end_on = '2027-01-31'$$, '23514 influencer_campaigns_ends_after_start'),
             ($$budget = -1$$, '23514 influencer_campaigns_budget_not_negative'),
             ($$status = 'paused'$$, '23514 influencer_campaigns_status_known')) v(s, w);

-- =====================================================================================================
-- 6. Joining a campaign
-- =====================================================================================================
create function pg_temp.join1(c int, cr int, more_cols text default '', more_vals text default '') returns text language sql as $$
  select format('insert into public.campaign_creators (campaign_id, creator_id%s) values (%L, %L%s)', more_cols, pg_temp.id(2, c), pg_temp.id(1, cr), more_vals);
$$;
select is(pg_temp.matrix(pg_temp.join1(2, 1)), pg_temp.want('42501 42501 1 42501 42501 42501 42501 42501 1 1 42501 42501 42501 42501 1 1'), 'adding a creator: the campaign''s writers, never the AM');
select is(pg_temp.act(pg_temp.p(71), pg_temp.join1(2, 1, ', status', ', ''live''')), '22023: campaign_creators: a creator joins a campaign on the shortlist', 'nobody joins halfway');
select is(left(pg_temp.act(pg_temp.p(71), pg_temp.join1(1, 1)), 5), '23505', 'a creator is in a campaign once');
update public.creators set status = 'do_not_use' where id = pg_temp.id(1, 3);
select is(pg_temp.act(pg_temp.p(71), pg_temp.join1(2, 3)), '22023: campaign_creators: this creator is marked do not use', 'a creator marked do not use joins none');
update public.influencer_campaigns set status = 'cancelled' where id = pg_temp.id(2, 2);
select is(pg_temp.act(pg_temp.p(71), pg_temp.join1(2, 2)), '22023: campaign_creators: this campaign is over; open it again first', 'nor does anyone join a campaign that is over');

-- =====================================================================================================
-- 7. The pipeline (docs/02 F13) and the client's answer
-- =====================================================================================================
create function pg_temp.cc(p int, sets text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format('update public.campaign_creators set %s where id = %L', sets, pg_temp.id(3, 1)));
$$;
create function pg_temp.ccm(sets text) returns text language sql as $$
  select pg_temp.matrix(format('update public.campaign_creators set %s where id = %L', sets, pg_temp.id(3, 1)));
$$;
select is(pg_temp.ccm('status = ''submitted'''), pg_temp.want('0 0 1 0 0 0 0 42501 1 1 0 0 0 0 1 1'), 'shortlist to submitted: the campaign''s writers; the AM does not send');
update public.campaign_creators set status = 'submitted' where id = pg_temp.id(3, 1);
select is(pg_temp.ccm('status = ''accepted'''), pg_temp.want('0 0 1 0 0 0 0 1 1 1 0 0 0 0 1 1'), 'the client''s answer: the brand''s AM and the campaign''s writers (spec status @emp/tl/am)');
select is(pg_temp.ccm('status = ''accepted'', deliverables = ''x'''), pg_temp.want('0 0 1 0 0 0 0 42501 1 1 0 0 0 0 1 1'), 'the AM''s answer carries no other change');
select is(pg_temp.cc(8, 'status = ''cancelled'''), '42501: campaign_creators: the Account Manager records only the client''s answer, accepted or rejected', 'the AM does not cancel');
select is(pg_temp.cc(8, 'status = ''accepted''') || ' ' || pg_temp.cc(8, 'status = ''submitted''') || ' ' || pg_temp.cc(8, 'status = ''accepted'''), 'done 1 done 1 done 1', 'the AM accepts, takes it back, accepts');
select is(pg_temp.ccm('fee = 1500000'), pg_temp.want('0 0 42501 0 0 0 0 42501 1 42501 0 0 0 0 1 42501'), 'the fee: Team Leads in scope only');
select is(pg_temp.cc(72, 'status = ''contracted'''), '22023: campaign_creators.fee: the agreed fee comes first, 0 when nothing is paid', 'no contract without a fee');
select is(pg_temp.cc(71, 'fee = 1500000') || ' ' || pg_temp.cc(72, 'status = ''contracted'''), 'done 1 done 1', 'the Team Lead agrees the fee and the Employee moves it on');
select is(pg_temp.cc(72, 'status = ''live'''), '22023: campaign_creators.status: this is not the next step (docs/02 F13)', 'no step is skipped');
select is(pg_temp.cc(72, 'status = ''content_due'''), '22023: campaign_creators.due_on: say when the content is due', 'content is due on a day');
select is(pg_temp.cc(72, 'status = ''content_due'', due_on = current_date + 2') || ' ' || pg_temp.cc(72, 'status = ''content_received'', received_on = ''2026-01-01'''), 'done 1 done 1', 'due, then received');
select is((select received_on from public.campaign_creators where id = pg_temp.id(3, 1)), work.local_date(now()), 'the Employee''s received day is today (India), whatever was sent');
select is(left(pg_temp.cc(72, 'received_on = current_date - 9'), 5) || ' ' || left(pg_temp.cc(72, 'due_on = current_date + 30'), 5) || ' ' || pg_temp.cc(71, 'received_on = work.local_date(now()) - 1'),
  '42501 42501 done 1', 'afterwards only the lead corrects the two days that say on time or late');
select is(pg_temp.cc(72, 'status = ''approved'''), '22023: campaign_creators.approved: the Team Lead approves the content first', 'the Employee does not pass the approval');
select is(pg_temp.ccm('approved = true'), pg_temp.want('0 0 42501 0 0 0 0 42501 1 42501 0 0 0 0 1 42501'), 'the approval: Team Leads in scope only');
select is(pg_temp.cc(71, 'approved = true, status = ''approved''') || ' ' || pg_temp.cc(72, 'status = ''content_received'''), 'done 1 done 1', 'approved, then the content goes back');
select ok((select approved is null from public.campaign_creators where id = pg_temp.id(3, 1)), 'and the approval falls with it');
select is(pg_temp.cc(71, 'approved = true, status = ''approved''') || ' ' || pg_temp.cc(72, 'status = ''live'''), 'done 1 22023: campaign_creators.live_url: add the link to the live post', 'live needs the link');
select is(pg_temp.cc(72, 'reach = 100'), '22023: campaign_creators: the link, the disclosure check and the results come once the post is live', 'no results before the post');
select is(pg_temp.cc(72, 'status = ''live'', live_url = ''https://social.example/p/1''') || ' ' || pg_temp.cc(71, 'disclosure_ok = true') || ' ' || pg_temp.cc(72, 'reach = 100'), 'done 1 done 1 done 1', 'live, disclosure checked, results in');
select is(pg_temp.cc(72, 'live_url = ''https://social.example/p/2'''), 'done 1', 'the Employee corrects the link');
select ok((select disclosure_ok is null from public.campaign_creators where id = pg_temp.id(3, 1)), 'and the disclosure is to be checked again');
select is(pg_temp.cc(72, 'status = ''paid''') || ' ' || left(pg_temp.cc(71, 'fee = 1'), 5) || ' ' || pg_temp.cc(71, 'status = ''live'''), 'done 1 22023 done 1', 'paid: the fee is fixed; a payment marked by mistake is taken back');
select is(left(pg_temp.cc(71, format('creator_id = %L', pg_temp.id(1, 2))), 5), '42501', 'the creator of a row never changes');

-- =====================================================================================================
-- 8. Nothing about a creator's contact leaves the creator (docs/04 §6), and the definer trigger's shape
-- =====================================================================================================
select is(pg_temp.act(pg_temp.p(72), format('update public.creators set contact_phone = ''0000071099'' where id = %L', pg_temp.id(1, 1))), 'done 1', 'the Employee changes the phone number');
select is(
  (select count(*)::int from public.audit_log a where to_jsonb(a)::text ~ '00000710|inf[.]one@')
  + (select count(*)::int from public.notifications n where to_jsonb(n)::text ~ '00000710|inf[.]one@')
  + (select count(*)::int from public.alerts x where to_jsonb(x)::text ~ '00000710|inf[.]one@'),
  0, 'after all of the above no audit entry, notification or alert holds the email address or a phone number');
select ok((select p.prosecdef and p.proconfig = array['search_path=public, pg_temp']
                  and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
           from pg_proc p where p.oid = 'private.stamp_last_outreach()'::regprocedure), 'stamp_last_outreach: definer, fixed search path, callable by nobody');

select * from finish();
rollback;
