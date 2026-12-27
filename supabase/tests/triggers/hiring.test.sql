-- P4-T07: requisitions, candidates, interviews and feedback (docs/02 F21, docs/04 §3 and §6; 20261226070000_31_hiring), for the
-- 14 seeded users. Fictional rows in a rolled-back transaction. Who reads requisitions and candidates is pinned in rls/21_people;
-- this file pins the three new tables, what may be written, by whom, and what is told to whom.
begin;
select plan(183);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am, 09 tl (leads social media), 10 emp, 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.i(n int) returns uuid language sql immutable as $$
  select ('40700000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
-- One statement as that person, kept: the first column, 'ok', or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    if q ~* '^\s*select' then
      execute q into res;
    else
      execute q;
    end if;
    res := coalesce(nullif(res, ''), 'ok');
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same statement as each of the 14, always undone: rows touched, or the SQLSTATE, in order.
create function pg_temp.all14(q text) returns text language plpgsql as $$
declare
  n bigint;
  res text;
  out text[] := '{}';
begin
  for u in 1..14 loop
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(u), 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      execute q;
      get diagnostics n = row_count;
      raise exception using errcode = 'XT003', message = n::text;
    exception
      when sqlstate 'XT003' then res := sqlerrm;
      when others then res := sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);
    out := out || res;
  end loop;
  return array_to_string(out, ' ');
end $$;
create function pg_temp.told(r uuid) returns text language sql stable as $$
  select coalesce(string_agg(right(n.recipient_id::text, 2) || ' ' || n.kind || ' ' || n.title || ' / ' || coalesce(n.body, '-')
                             || ' ' || split_part(n.link_path, r::text, 1) || case when n.done_at is null then '' else ' done' end,
                             '; ' order by n.created_at, n.title, n.recipient_id), 'nobody')
  from public.notifications n where n.record_id = r;
$$;
create function pg_temp.mv(n int, cand int, seen text, "to" text, note text default null, d date default null) returns text language sql as $$
  select pg_temp.act(n, format('select public.move_candidate(%L, %L, %L, %L, %L)', pg_temp.i(cand), seen, "to", note, d));
$$;
create function pg_temp.today() returns date language sql stable as $$ select work.local_date(now()) $$;

-- ================================================================ C. free text
select is((select string_agg(coalesce((select private.hiring_text(t, 'X', 100)), '-'), ' | ') from unnest(array['  load 140% of capacity for 4 weeks ', '', 'ran ads of 5 lakh a month', '3 years of video editing. Salary not discussed', '2 projects, ctcp files']) t),
  'load 140% of capacity for 4 weeks | - | ran ads of 5 lakh a month | 3 years of video editing. Salary not discussed | 2 projects, ctcp files', 'text: trimmed, and ordinary numbers pass');
create function pg_temp.txt(t text) returns text language plpgsql as $$ begin return private.hiring_text(t, 'X', 100); exception when others then return sqlstate || ' ' || sqlerrm; end $$;
select is((select string_agg(distinct pg_temp.txt(t), ' | ') from unnest(array['CTC 6', 'asks for 6 LPA', 'salary of 40,000', 'wants 40k salary', 'expected ctc: 7.5', '6lpa', 'take-home 50000']) t),
  '22023 X: salary does not go in the panel; leave it out', 'text: a salary is refused, and never repeated');
select is((select string_agg(t, ' | ') from unnest(array['expects 8 lakhs per annum', 'package 12 lakh', 'compensation 12 lakhs', 'Rs 40,000 per month', 'in hand 45k', 'CTC around Rs. 6 lakh', 'Asks ₹ 6,00,000 p.a.', 'now at 30k pm. Joins fast', 'salary expectation: around 7', 'fits; package of 9.5 lakh']) t
           where pg_temp.txt(t) !~ 'salary does not go'), null, 'text: the usual ways to write a salary are refused');
select is((select string_agg(t || ' -> ' || pg_temp.txt(t), ' | ') from unnest(array['Take-home test scored 8/10', 'take home assignment: 2 reels', 'No salary talk in round 2', 'Managed Rs. 5 lakh a month in ads', 'grew it to 5 lakh followers', 'package design, 3 years', 'ran a sales team of 12, turnover 40 lakh a year', 'CTC not asked. 2 rounds', 'load 140% for 4 weeks']) t
           where pg_temp.txt(t) <> t), null, 'text: words about the work are not a salary');
select is(pg_temp.txt('PAN ABCDE1234F'), '22023 X: this looks like a card, account, PAN or Aadhaar number; leave it out', 'text: P4-T06''s check for identity numbers');
select is(pg_temp.txt(repeat('a', 101)), '22023 X: too long', 'text: not too long');

-- ================================================================ D. requisitions
select is(pg_temp.act(9, format('insert into public.requisitions (id, department_id, role_title, skills, urgency, reason, requested_by) values (%L, %L, '' Video editor '', ''Premiere'', ''high'', ''load 140%%'', %L)', pg_temp.i(1), pg_temp.dept('social_media'), pg_temp.p(9))),
  'ok', 'requisition: the Team Lead raises one');
select is((select status || ' ' || role_title || ' ' || right(requested_by::text, 2) || ' ' || coalesce(approved_by::text, '-') from public.requisitions where id = pg_temp.i(1)),
  'draft Video editor 09 -', 'requisition: a draft, not approved');
select is(pg_temp.told(pg_temp.i(1)), '02 decision_needed Isha T. asks to hire: Video editor / Approve or decline it. /hiring/', 'bell: the Business Head is asked');
select is(pg_temp.all14(format('insert into public.requisitions (department_id, role_title, requested_by, status) values (%L, ''X'', public.current_person_id(), ''approved'')', pg_temp.dept('social_media'))),
  '42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'requisition: nobody files one as approved');
select is(pg_temp.act(2, format('insert into public.requisitions (department_id, role_title, requested_by, approved_by) values (%L, ''X'', %L, %L)', pg_temp.dept('social_media'), pg_temp.p(2), pg_temp.p(2))),
  '42501: requisitions: a requisition starts as a draft and waits for approval', 'requisition: nor with an approver');
select is(pg_temp.all14(format('update public.requisitions set status = ''approved'', approved_by = public.current_person_id() where id = %L', pg_temp.i(1))),
  '42501 42501 0 0 0 0 0 0 42501 0 0 42501 0 0', 'requisition: no direct write approves one (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(format('update public.requisitions set requested_by = %L where id = %L', pg_temp.p(12), pg_temp.i(1))),
  '42501 42501 0 0 0 0 0 0 42501 0 0 42501 0 0', 'requisition: whoever raised it stays (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(9, format('update public.requisitions set reason = ''CTC 6 LPA'' where id = %L', pg_temp.i(1))),
  '22023: Reason: salary does not go in the panel; leave it out', 'requisition: no salary in the reason');
select is(pg_temp.act(9, format('update public.requisitions set role_title = '' '' where id = %L', pg_temp.i(1))), '22023: requisitions: a role is required', 'requisition: a role is required');
select is(pg_temp.act(9, format('update public.requisitions set role_title = ''Senior video editor'' where id = %L', pg_temp.i(1))), 'ok', 'requisition: a draft may still change');

-- Approval: who, and only the version seen.
-- volatile: several steps in one statement each see the one before.
create function pg_temp.founder_heard(r int) returns bigint language sql volatile as $$
  select count(*) from public.notifications where record_id = pg_temp.i(r) and recipient_id = pg_temp.p(1);
$$;
create function pg_temp.dec(r int, ok boolean, note text default null) returns text language sql volatile as $$
  select format('select public.decide_requisition(%L, %L, %L, %L)', x.id, x.updated_at, ok, note) from public.requisitions x where x.id = pg_temp.i(r);
$$;
select is(pg_temp.all14(pg_temp.dec(1, true)), '1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501 42501', 'approval: the Founder or the Business Head only');
select is(pg_temp.act(2, format('select public.decide_requisition(%L, now() - interval ''1 day'', true)', pg_temp.i(1))),
  '55000: decide_requisition: changed since you opened it', 'approval: not of a version that changed meanwhile');
select is(pg_temp.act(2, pg_temp.dec(1, false)), '22023: decide_requisition: say why it is declined', 'approval: a decline has a reason');
select is(pg_temp.act(2, pg_temp.dec(1, true)), 'ok', 'approval: the Business Head approves');
select is((select status || ' ' || right(approved_by::text, 2) || ' ' || (approved_at = now())::text from public.requisitions where id = pg_temp.i(1)), 'approved 02 true', 'approval: who and when');
select is(pg_temp.act(1, pg_temp.dec(1, false, 'Changed our mind')), '55000: decide_requisition: already decided', 'approval: decided once, also for a second session');
select is(pg_temp.told(pg_temp.i(1)),
  '09 access_decided Approved to hire: Senior video editor / - /hiring/; 02 decision_needed Isha T. asks to hire: Video editor / Approve or decline it. /hiring/ done; 12 access_decided New approved requisition: Senior video editor / Open it and start looking for candidates. /hiring/',
  'bell: the Team Lead and Talent hear of it, and the ask is done');
select is(pg_temp.act(9, format('update public.requisitions set role_title = ''Head of design'' where id = %L', pg_temp.i(1))),
  '42501: requisitions: the department, role and reason stay as approved; raise a new one to change them', 'approval: what was approved stays');
select is(pg_temp.act(9, format('update public.requisitions set urgency = ''urgent'' where id = %L', pg_temp.i(1))), 'ok', 'approval: the urgency may move');

-- The Business Head and the Founder approve their own too (user decision, 2026-12-26); nobody else approves at all.
select is(pg_temp.act(2, format('insert into public.requisitions (id, department_id, role_title, requested_by) values (%L, %L, ''Office manager'', %L)', pg_temp.i(2), pg_temp.dept('management'), pg_temp.p(2))), 'ok', 'own: the Business Head raises one');
select is(pg_temp.told(pg_temp.i(2)), '01 decision_needed Bharat T. asks to hire: Office manager / Approve or decline it. /hiring/', 'own: the Founder is asked');
select is(pg_temp.act(1, pg_temp.dec(2, false, 'Not this quarter')), 'ok', 'own: the Founder may still decline it');
select is(pg_temp.act(2, format('insert into public.requisitions (id, department_id, role_title, requested_by) values (%L, %L, ''Assistant'', %L)', pg_temp.i(4), pg_temp.dept('management'), pg_temp.p(2)))
  || ' ' || pg_temp.act(2, pg_temp.dec(4, true)), 'ok ok', 'own: the Business Head approves what they raised');
select is((select string_agg(title || ' / ' || coalesce(body, '-'), '; ') from public.notifications where record_id = pg_temp.i(4) and recipient_id = pg_temp.p(1) and kind = 'access_decided'),
  'Bharat T. approved their own: Assistant / They raised it.', 'own: and the Founder is told');
-- S-2 of the review: rewriting someone else's draft, then approving it. Allowed, and the record says so.
select is(pg_temp.act(9, format('insert into public.requisitions (id, department_id, role_title, reason, requested_by) values (%L, %L, ''Intern'', ''Load'', %L)', pg_temp.i(5), pg_temp.dept('social_media'), pg_temp.p(9)))
  || ' ' || pg_temp.act(2, format('update public.requisitions set role_title = ''Chief of staff'', department_id = %L, reason = ''Growth'' where id = %L', pg_temp.dept('management'), pg_temp.i(5)))
  || ' ' || pg_temp.act(2, pg_temp.dec(5, true)), 'ok ok ok', 'changed: the Business Head rewrites a draft and approves it');
select is(pg_temp.act(1, format('select string_agg(kind || '' '' || right(person_id::text, 2) || '' '' || coalesce(to_status::text, ''-'') || '' '' || coalesce(replace(details, E''\n'', '' | ''), ''-''), ''; '' order by at) from public.requisition_events where requisition_id = %L', pg_temp.i(5))),
  'raised 09 draft -; changed 02 - Role: Intern to Chief of staff | Department: Social media to Management | The reason was: Load; moved 02 approved -', 'changed: the history says who raised it, who changed what, and who approved it');
select is((select string_agg(title || ' / ' || body, '; ') from public.notifications where record_id = pg_temp.i(5) and recipient_id = pg_temp.p(1)),
  'Bharat T. approved their own: Chief of staff / Raised by Isha T.; they changed what is asked for.', 'changed: and the Founder is told');
select is(pg_temp.act(9, format('insert into public.requisitions (id, department_id, role_title, requested_by) values (%L, %L, ''Runner'', %L)', pg_temp.i(6), pg_temp.dept('social_media'), pg_temp.p(9)))
  || ' ' || pg_temp.act(2, format('update public.requisitions set urgency = ''urgent'' where id = %L', pg_temp.i(6))) || ' ' || pg_temp.act(2, pg_temp.dec(6, true))
  || ' ' || pg_temp.founder_heard(6) || ' ' || pg_temp.founder_heard(5), 'ok ok ok 0 1', 'changed: the urgency alone makes it nobody''s own');
select is(pg_temp.all14(format('select 1 from public.requisition_events where requisition_id = %L', pg_temp.i(1))) || ' / ' || pg_temp.all14(format('insert into public.requisition_events (requisition_id, kind) values (%L, ''raised'')', pg_temp.i(1))) || ' / ' || pg_temp.all14('update public.requisition_events set person_id = null'),
  '4 4 0 0 0 0 0 0 4 0 4 4 0 0 / ' || array_to_string(array_fill('42501'::text, array[14]), ' ') || ' / ' || array_to_string(array_fill('42501'::text, array[14]), ' '), 'history: read as the requisition, written by nobody');
select is((select status || ' ' || coalesce(approved_by::text, '-') || ' ' || decision_note || ' ' || (closed_at = now())::text from public.requisitions where id = pg_temp.i(2)),
  'cancelled - Not this quarter true', 'decline: cancelled with the reason, nobody approved it');
select is(pg_temp.act(2, format('update public.requisitions set urgency = ''low'' where id = %L', pg_temp.i(2))), '42501: requisitions: a closed requisition is not changed', 'decline: closed');

-- Status after approval.
create function pg_temp.st(r int, seen text, "to" text, note text default null) returns text language sql as $$
  select format('select public.move_requisition(%L, %L, %L, %L)', pg_temp.i(r), seen, "to", note);
$$;
select is(pg_temp.all14(pg_temp.st(1, 'approved', 'open')), '1 1 22023 22023 22023 22023 22023 22023 42501 22023 42501 1 22023 22023', 'status: Talent and the Business Head open it; whoever cannot read it is told nothing (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(12, pg_temp.st(1, 'approved', 'filled')), '22023: move_requisition: not a next step', 'status: not filled before it was open');
select is(pg_temp.act(12, pg_temp.st(1, 'approved', 'open')), 'ok', 'status: open');
select is(pg_temp.act(2, pg_temp.st(1, 'approved', 'on_hold', 'Budget')), '55000: move_requisition: changed since you opened it', 'status: a second session on the old status is refused');
select is(pg_temp.act(12, pg_temp.st(1, 'open', 'on_hold')), '22023: move_requisition: say why', 'status: on hold with a reason');
select is(pg_temp.act(9, format('insert into public.requisitions (id, department_id, role_title, requested_by) values (%L, %L, ''Writer'', %L)', pg_temp.i(3), pg_temp.dept('social_media'), pg_temp.p(9))), 'ok', 'draft: another one');
select is(pg_temp.act(12, pg_temp.st(3, 'draft', 'open')), '42501: move_requisition: a draft is approved or declined by the Founder or the Business Head, or withdrawn by whoever raised it', 'draft: Talent does not skip the approval');
select is(pg_temp.act(2, pg_temp.st(3, 'draft', 'approved')) ~ '^42501', true, 'draft: nor does the Business Head this way');
select is(pg_temp.act(9, pg_temp.st(3, 'draft', 'cancelled')), 'ok', 'draft: whoever raised it withdraws it');
select is(pg_temp.act(2, pg_temp.dec(3, true)), '55000: decide_requisition: already decided', 'draft: a withdrawn one is not approved');

-- ================================================================ E. candidates
create function pg_temp.cand(n int, r int, who text, mail text) returns text language sql as $$
  select format('insert into public.candidates (id, requisition_id, name, email, source) values (%L, %L, %L, %L, ''Referral'')', pg_temp.i(n), pg_temp.i(r), who, mail);
$$;
select is(pg_temp.act(12, pg_temp.cand(10, 1, ' Asha T407 ', ' Asha.T407@Example.test ')), 'ok', 'candidate: Talent adds one');
select is((select name || ' ' || email || ' ' || stage || ' ' || right(owner_id::text, 2) from public.candidates where id = pg_temp.i(10)), 'Asha T407 asha.t407@example.test sourced 12', 'candidate: sourced, with the recruiter');
select is(pg_temp.act(12, pg_temp.cand(11, 3, 'X', null)), '55000: candidates: the requisition is not open', 'candidate: not on a closed requisition');
select is(pg_temp.act(12, pg_temp.cand(11, 1, 'X', 'ASHA.t407@example.test')), '23505: candidates: this email is already on this requisition', 'candidate: once per requisition');
select is(pg_temp.act(9, pg_temp.cand(11, 1, 'Ravi T407', 'asha.t407@example.test')), 'ok', 'candidate: the Team Lead is not told whose email it is');
select is(pg_temp.act(12, pg_temp.cand(12, 1, 'X', 'not an email')), '22023: candidates: the email is not valid', 'candidate: a valid email');
select is(pg_temp.act(12, pg_temp.cand(12, 1, '4111 1111 1111 1111', null)) ~ '^22023: Name: this looks like a card', true, 'candidate: no card number as a name');
select is(pg_temp.act(12, format('insert into public.candidates (requisition_id, name, stage) values (%L, ''X'', ''offer'')', pg_temp.i(1))), '42501: candidates: a candidate starts as sourced', 'candidate: no head start');
select is(pg_temp.act(12, format('insert into public.candidates (requisition_id, name, owner_id) values (%L, ''X'', %L)', pg_temp.i(1), pg_temp.p(10))), '22023: candidates: the recruiter is someone in Talent or the Business Head', 'candidate: a recruiter who may see them');
select is(pg_temp.all14(format('update public.candidates set stage = ''screened'' where id = %L', pg_temp.i(10))), '42501 42501 0 0 0 0 0 0 42501 0 42501 42501 0 0', 'candidate: no direct stage (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(format('update public.candidates set joining_on = ''2027-01-01'', offer_accepted = true, joined = true where id = %L', pg_temp.i(10))), '42501 42501 0 0 0 0 0 0 42501 0 42501 42501 0 0', 'candidate: no direct offer or joining (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(format('update public.candidates set source = ''LinkedIn'' where id = %L', pg_temp.i(10))), '1 1 0 0 0 0 0 0 42501 0 42501 1 0 0', 'candidate: Talent and the Business Head change the details; HR reads (docs/04 §3) (P2-T11: the Founder and the Business Head too)');

-- save_candidate: changed fields only, and only over what the person saw.
create function pg_temp.sv(was jsonb, "new" jsonb) returns text language sql as $$ select format('select public.save_candidate(%L, %L, %L)', pg_temp.i(10), was, "new") $$;
select is(pg_temp.all14(pg_temp.sv('{"source": "Referral"}', '{"source": "LinkedIn"}')), '1 1 42501 42501 42501 42501 42501 42501 42501 42501 42501 1 42501 42501', 'save: who (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(12, pg_temp.sv('{"source": "Referral", "email": "asha.t407@example.test"}', '{"source": "LinkedIn", "email": "asha.t407@example.test"}')), 'ok', 'save: one field');
select is(pg_temp.act(2, pg_temp.sv('{"source": "Referral", "name": "Asha T407"}', '{"source": "Event", "name": "Asha T407"}')), '55000: save_candidate: changed since you opened it', 'save: a second session with the old value does not overwrite it');
select is(pg_temp.act(2, pg_temp.sv('{"source": "Referral", "name": "Asha T407"}', '{"source": "Referral", "name": "Asha Rao T407"}')), 'ok', 'save: another field of the same old form is fine');
select is((select name || ' ' || source from public.candidates where id = pg_temp.i(10)), 'Asha Rao T407 LinkedIn', 'save: both changes are kept');
select is(pg_temp.act(12, pg_temp.sv('{}', jsonb_build_object('consent_on', pg_temp.today() + 1))), '22023: candidates: the day they agreed is not in the future', 'save: agreed in the past');

-- Stages: forward, back, out and in again, with history.
select is((select string_agg(n || ':' || pg_temp.act(n, format('select public.candidate_moves(%L)::text', pg_temp.i(10))), ' ' order by n) from unnest(array[1, 2, 3, 9, 10, 11, 12, 14]) n),
  '1:{screened,rejected,withdrawn} 2:{screened,rejected,withdrawn} 3:ok 9:{screened,rejected,withdrawn} 10:ok 11:{} 12:{screened,rejected,withdrawn} 14:ok', 'moves: what each may do with a sourced candidate (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.all14(format('select public.move_candidate(%L, ''sourced'', ''screened'')', pg_temp.i(10))), '1 1 22023 22023 22023 22023 22023 22023 1 22023 42501 1 22023 22023', 'move: who; whoever cannot see the candidate is told there is none (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.mv(12, 10, 'sourced', 'offer'), '42501: move_candidate: not a next step for you', 'move: no jump');
select is(pg_temp.mv(12, 10, 'sourced', 'screened'), 'ok', 'move: forward');
select is(pg_temp.mv(9, 10, 'sourced', 'rejected', 'No'), '55000: move_candidate: moved since you opened it', 'move: a second session on the old stage is refused');
select is(pg_temp.mv(12, 10, 'screened', 'sourced'), '22023: move_candidate: say why', 'move: back with a reason');
select is(pg_temp.mv(12, 10, 'screened', 'shortlisted'), 'ok', 'move: shortlisted');
select is((select first_shortlist_on from public.requisitions where id = pg_temp.i(1)), pg_temp.today(), 'TAL-02: the first shortlist is dated');
select is(pg_temp.mv(12, 10, 'shortlisted', 'submitted'), '22023: move_candidate: record first when they agreed that we keep their details', 'Q-30: not to the hiring manager without their agreement');
select is(pg_temp.act(12, pg_temp.sv('{}', jsonb_build_object('consent_on', pg_temp.today()))), 'ok', 'Q-30: recorded');
select is(pg_temp.act(12, pg_temp.sv(jsonb_build_object('consent_on', pg_temp.today()), '{"consent_on": ""}')), '22023: candidates: the day they agreed is corrected, not emptied', 'Q-30: and not taken off again');
select is(pg_temp.mv(12, 10, 'shortlisted', 'submitted'), 'ok', 'move: submitted');
select is(pg_temp.told(pg_temp.i(10)), '09 decision_needed A candidate is ready for you: Senior video editor / Accept them for an interview, or say why not. /hiring/candidates/', 'bell: the hiring Team Lead, without a name');
select is(pg_temp.mv(9, 10, 'submitted', 'interview', null, pg_temp.today() - 1), '22023: move_candidate: the interview day is not in the past', 'move: an interview day ahead');
select is(pg_temp.mv(9, 10, 'submitted', 'interview', null, pg_temp.today() + 5), 'ok', 'move: the Team Lead accepts them for an interview');
select is((select wanted_by || ' ' || coalesce(meeting_id::text, 'waiting') from public.interviews where candidate_id = pg_temp.i(10)), (pg_temp.today() + 5) || ' waiting', 'interview: asked for, by a day');
select is(pg_temp.mv(9, 10, 'interview', 'offer'), '42501: move_candidate: not a next step for you', 'move: the offer is not the Team Lead''s');
select is(pg_temp.mv(11, 10, 'interview', 'rejected', 'No'), '42501: move_candidate: not a next step for you', 'move: nor is the interview HR''s');

-- ================================================================ F. interviews
create function pg_temp.bk(iv uuid, who int[], h numeric, why text default null, seen jsonb default '[]') returns text language sql stable as $$
  select format('select public.book_interview(%L, %L, %L, %L, %L::uuid[], %L, %L)', pg_temp.i(10), iv, private.interview_version(iv),
    jsonb_build_object('starts_at', now() + h * interval '1 hour', 'ends_at', now() + h * interval '1 hour' + interval '30 minutes', 'location', 'Room 2'),
    (select array_agg(pg_temp.p(x)) from unnest(who) x), why, seen);
$$;
create function pg_temp.iv() returns uuid language sql stable as $$ select id from public.interviews where candidate_id = pg_temp.i(10) order by created_at, id limit 1 $$;
select is(pg_temp.all14(pg_temp.bk(pg_temp.iv(), '{9,11}', 48)), '1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 1 42501 42501', 'book: Talent, the Business Head and the hiring Team Lead (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(12, pg_temp.bk(pg_temp.iv(), '{9,10}', 48)), '22023: book_interview: an interviewer is someone who may see this candidate', 'book: an employee is no interviewer (docs/04 §3)');
select is(pg_temp.act(12, pg_temp.bk(pg_temp.iv(), '{3}', 48)), '22023: book_interview: an interviewer is someone who may see this candidate', 'book: nor a head whom docs/04 does not name');
select is(pg_temp.act(12, pg_temp.bk(pg_temp.iv(), null, 48)), '22023: book_interview: 1 to 10 interviewers', 'book: with an interviewer');
select is((select count(*)::int || ' ' || (select count(*) from public.meetings where kind = 'interview') from public.interviews where meeting_id is not null), '0 0', 'book: nothing was left behind by the refused ones');
select is(pg_temp.act(12, pg_temp.bk(pg_temp.iv(), '{9,11}', 48)) ~ '"saved": true', true, 'book: Talent books it');
create temp table m as select meeting_id as id from public.interviews where id = pg_temp.iv();
grant select on m to authenticated;
select is((select title || ' ' || kind || ' ' || status || ' ' || coalesce(agenda, '-') || ' ' || right(organizer_id::text, 2) from public.meetings where id = (select id from m)),
  'Interview: Senior video editor interview scheduled - 12', 'book: a meeting named for the role');
select is((select string_agg(right(person_id::text, 2), ',' order by person_id) || ' ' || count(external_email) from public.meeting_participants where meeting_id = (select id from m)), '09,11,12 0', 'book: the interviewers and whoever booked; no guest address');
select is((select string_agg(right(person_id::text, 2), ',' order by person_id) from public.interview_feedback where interview_id = pg_temp.iv()), '09,11', 'book: only the interviewers owe feedback');
select is((select count(*)::int from public.notifications where concat_ws(' ', title, body, link_path, link_query) ~* 'asha|ravi|t407@'), 0, 'bell: no notification names a candidate');
select is(pg_temp.act(2, pg_temp.bk(null, '{9}', 48)) ~ '"saved": false', true, 'book: a clash is shown first, as for every meeting');
select is(pg_temp.act(12, format('select public.book_interview(%L, %L, ''waiting'', %L, array[%L]::uuid[])', pg_temp.i(10), pg_temp.iv(), jsonb_build_object('starts_at', now() + interval '80 hours', 'ends_at', now() + interval '81 hours'), pg_temp.p(9))),
  '55000: book_interview: changed since you opened it', 'book: an old form does not move what was booked meanwhile, also by the same person');
select is(pg_temp.act(2, format('select public.book_interview(%L, %L, %L, %L, array[%L]::uuid[])', pg_temp.i(10), pg_temp.iv(), private.interview_version(pg_temp.iv()), jsonb_build_object('starts_at', now() + interval '80 hours', 'ends_at', now() + interval '81 hours'), pg_temp.p(9))),
  '42501: save_meeting: only the organiser changes a meeting', 'book: someone else''s is not changed');
select is(pg_temp.act(12, pg_temp.bk(pg_temp.iv(), '{9,2}', 72)) ~ '"saved": true', true, 'book: whoever booked it moves it and changes the interviewers');
select is((select string_agg(right(person_id::text, 2) || case when private.owes_feedback(interview_id, person_id) then ' owes' else ' off' end, ', ' order by person_id) from public.interview_feedback where interview_id = pg_temp.iv()), '02 owes, 09 owes, 11 off', 'book: whoever was taken off owes nothing');
select is(pg_temp.act(12, format('update public.meetings set title = ''Interview: Asha'' where id = %L', (select id from m))), '42501: meetings: an interview keeps its name and has no agenda or outcome; feedback goes on the candidate', 'calendar: the name is not put in the title');
select is(pg_temp.act(12, format('update public.meetings set agenda = ''Asha knows Premiere'' where id = %L', (select id from m))) ~ '^42501: meetings: an interview', true, 'calendar: nor in the agenda');
select is(pg_temp.act(12, format('update public.meetings set outcome = ''Asha is a yes'' where id = %L', (select id from m))) ~ '^42501: meetings: an interview', true, 'calendar: nor in the outcome');
select is(pg_temp.act(12, format('update public.meetings set location = ''Room 2, ask for asha'' where id = %L', (select id from m))), '22023: Place: do not name the candidate here; people who may not see them read it', 'calendar: nor in the place');
select is(pg_temp.act(12, format('update public.meetings set location = ''Cafe, CTC 9 LPA'' where id = %L', (select id from m))), '22023: Place: salary does not go in the panel; leave it out', 'calendar: a place without a salary');
select is(pg_temp.act(12, format('update public.meetings set conflict_reason = ''Rao cannot come later'' where id = %L', (select id from m))), '22023: Reason: do not name the candidate here; people who may not see them read it', 'calendar: nor in the reason for a clash');
select is(pg_temp.act(12, format('select public.book_interview(%L, null, null, %L, array[%L]::uuid[])', pg_temp.i(10), jsonb_build_object('starts_at', now() + interval '300 hours', 'ends_at', now() + interval '301 hours', 'location', 'Asha''s home'), pg_temp.p(9))) || ' ' || (select count(*) from public.meetings where location like '%home%'),
  '22023: Place: do not name the candidate here; people who may not see them read it 0', 'book: nor when it is booked, and nothing is left behind');
select is(pg_temp.act(12, format('insert into public.meeting_participants (meeting_id, external_email) values (%L, ''asha.t407@example.test'')', (select id from m))), '42501: meeting_participants: an interview has no guests; tell the candidate yourself', 'calendar: the candidate''s email is not put on the meeting');
select is(pg_temp.act(12, format('update public.meetings set location = ''Room 3'' where id = %L', (select id from m))), 'ok', 'calendar: the place may change');

-- Who reads the three new tables, and the list.
select is(pg_temp.all14('select 1 from public.candidate_stages where candidate_id = ''40700000-0000-4000-8000-000000000010'''), '5 5 0 0 0 0 0 0 5 0 5 5 0 0', 'candidate_stages: as the candidate');
select is(pg_temp.all14('select 1 from public.interviews'), '1 1 0 0 0 0 0 0 1 0 1 1 0 0', 'interviews: as the candidate');
select is(pg_temp.all14('select 1 from public.interview_feedback'), '3 3 0 0 0 0 0 0 3 0 3 3 0 0', 'interview_feedback: as the candidate');
select is(pg_temp.all14('select note from public.candidate_stages') || ' / ' || pg_temp.all14('select notes from public.interview_feedback') || ' / ' || pg_temp.all14('select recommendation from public.interview_feedback'),
  array_to_string(array_fill('42501'::text, array[14]), ' ') || ' / ' || array_to_string(array_fill('42501'::text, array[14]), ' ') || ' / ' || array_to_string(array_fill('42501'::text, array[14]), ' '), 'the texts are not selectable on the tables');
select is(pg_temp.all14('update public.candidate_stages set moved_at = now()') || ' / ' || pg_temp.all14(format('insert into public.interviews (candidate_id) values (%L)', pg_temp.i(10))) || ' / ' || pg_temp.all14('update public.interview_feedback set sent_at = now()'),
  array_to_string(array_fill('42501'::text, array[14]), ' ') || ' / ' || array_to_string(array_fill('42501'::text, array[14]), ' ') || ' / ' || array_to_string(array_fill('42501'::text, array[14]), ' '), 'and none is written directly');
select is(pg_temp.all14('select * from public.hiring_interviews()'), '1 1 0 0 0 0 0 0 1 0 1 1 0 0', 'hiring_interviews: for those who read the candidate');
select is(pg_temp.all14(format('select * from public.candidate_history(%L)', pg_temp.i(10))), '5 5 0 0 0 0 0 0 5 0 5 5 0 0', 'candidate_history: the same people');
select is(pg_temp.all14(format('select * from public.hiring_interviewers(%L)', pg_temp.i(10))), '5 5 0 0 0 0 0 0 5 0 0 5 0 0', 'hiring_interviewers: for those who book (P2-T11: the Founder and the Business Head too)');
select is(pg_temp.act(12, format('select string_agg(right(id::text, 2), '','' order by id) from public.hiring_interviewers(%L)', pg_temp.i(10))), '01,02,09,11,12', 'hiring_interviewers: exactly the people docs/04 §3 names for this department');
select is((select string_agg(n || ' ' || d.code, ', ' order by n, d.code) from generate_series(1, 14) n cross join public.departments d
           where private.reads_hiring(pg_temp.p(n), d.id) and pg_temp.act(n, format('select public.can_see_requisition(%L)::text', d.id)) <> 'true'), null,
          'reads_hiring never says yes for someone the database would refuse, for 14 people and every department');
-- Another department's Team Lead: not this one.
update public.people set role = 'team_lead', department_id = pg_temp.dept('seo') where id = pg_temp.p(10);
select is(pg_temp.act(10, 'select (select count(*) from public.requisitions) || '' '' || (select count(*) from public.candidates) || '' '' || (select count(*) from public.interviews) || '' '' || (select count(*) from public.hiring_interviews())'), '0 0 0 0', 'another department''s Team Lead reads none of it');
select is(pg_temp.act(12, pg_temp.bk(pg_temp.iv(), '{10}', 72)), '22023: book_interview: an interviewer is someone who may see this candidate', 'nor interviews');
update public.people set role = 'employee', department_id = pg_temp.dept('social_media') where id = pg_temp.p(10);
select is((select count(*)::int from generate_series(1, 14) n where pg_temp.act(n, 'select string_agg(title, '' '') from public.search_records(''Asha'')') ~* 'asha'), 0, 'search does not find candidates');

-- ================================================================ G. feedback
create function pg_temp.fb(rec text, notes text) returns text language sql stable as $$ select format('select public.send_interview_feedback(%L, %L, %L)', pg_temp.iv(), rec, notes) $$;
select is(pg_temp.act(9, pg_temp.fb('yes', 'Good reel')), '55000: send_interview_feedback: feedback is given once the interview has started', 'feedback: not before the interview');
update public.meetings set starts_at = now() - interval '1 hour', ends_at = now() - interval '30 minutes' where id = (select id from m);
select is(pg_temp.all14(pg_temp.fb('yes', 'Good reel')), '42501 1 42501 42501 42501 42501 42501 42501 1 42501 42501 42501 42501 42501', 'feedback: the interviewers only; not whoever booked, nor someone taken off');
select is(pg_temp.act(9, pg_temp.fb('perhaps', 'x')) ~ '^22023' and pg_temp.act(9, pg_temp.fb('yes', ' ')) ~ '^22023', true, 'feedback: a recommendation and words');
select is(pg_temp.act(9, pg_temp.fb('yes', 'Asked for CTC 9')), '22023: Feedback: salary does not go in the panel; leave it out', 'feedback: no salary');
select is(pg_temp.act(9, pg_temp.fb('yes', 'Good reel')), 'ok', 'feedback: sent');
select is(pg_temp.act(9, pg_temp.fb('no', 'Second thoughts')), '42501: send_interview_feedback: you are not an interviewer here, or already sent it', 'feedback: once');
create function pg_temp.reads(n int) returns text language sql as $$
  select pg_temp.act(n, format($q$ select string_agg(right(x ->> 'person_id', 2) || ':' || coalesce(x ->> 'recommendation', '-') || ':' || coalesce(x ->> 'notes', '-'), ' ' order by x ->> 'person_id') from public.hiring_interviews(%L) h, jsonb_array_elements(h.panel) x $q$, pg_temp.i(10)));
$$;
select is((select string_agg(n || ' ' || pg_temp.reads(n), ' | ' order by n) from unnest(array[1, 2, 9, 11, 12]) n),
  '1 02:-:- 09:yes:Good reel | 2 02:-:- 09:-:- | 9 02:-:- 09:yes:Good reel | 11 02:-:- 09:yes:Good reel | 12 02:-:- 09:yes:Good reel', 'feedback: an interviewer who has not sent theirs reads nobody''s; everyone else who reads the candidate does');
select is(pg_temp.act(2, pg_temp.fb('strong_no', 'Weak on story')), 'ok', 'feedback: the second one');
select is(pg_temp.reads(2), '02:strong_no:Weak on story 09:yes:Good reel', 'feedback: then they read both');
select is((select string_agg(right(recipient_id::text, 2) || ' ' || title, '; ') from public.notifications where record_id = pg_temp.i(10) and title like 'All%'), '12 All interview feedback is in: Senior video editor', 'bell: whoever booked it hears that all is in');
select is((select count(*)::int from public.audit_log where concat_ws(' ', before::text, after::text) ~ 'Good reel|Weak on story|strong_no|Asha Rao|asha\.t407'), 0, 'audit: neither feedback, name nor email is in the log');

-- ================================================================ the offer and joining
select is(pg_temp.act(12, format('select public.ask_interview(%L, %L)', pg_temp.i(10), pg_temp.today() + 3)), 'ok', 'interview: another round is asked for');
select is(pg_temp.act(12, format('select public.ask_interview(%L, %L)', pg_temp.i(10), pg_temp.today() + 3)), '55000: ask_interview: one is already waiting to be booked', 'interview: one at a time');
select is(pg_temp.mv(12, 10, 'interview', 'offer', null, pg_temp.today() + 1), '22023: move_candidate: the offer day is not in the future', 'offer: today or earlier');
select is(pg_temp.mv(12, 10, 'interview', 'offer'), 'ok', 'offer: Talent makes it');
select is((select offer_issued_on || ' ' || coalesce(offer_accepted::text, '-') from public.candidates where id = pg_temp.i(10)) || ' ' || (select count(*) from public.interviews where candidate_id = pg_temp.i(10) and cancelled_at is not null), pg_temp.today() || ' - 1', 'offer: dated, no answer yet; the round that waited is dropped');
select is(pg_temp.mv(11, 10, 'offer', 'accepted'), '22023: move_candidate: give the joining day, on or after the offer', 'offer: accepted with a joining day');
select is(pg_temp.mv(11, 10, 'offer', 'accepted', null, pg_temp.today() + 10), 'ok', 'offer: HR records the answer');
select is(pg_temp.mv(12, 10, 'accepted', 'joined'), '42501: move_candidate: not a next step for you', 'joining: Talent does not say it (spec: HR)');
select is(pg_temp.mv(11, 10, 'accepted', 'joined'), '22023: move_candidate: the joining day is today or earlier', 'joining: not before the day');
select is(pg_temp.mv(11, 10, 'accepted', 'joined', null, pg_temp.today()), 'ok', 'joining: HR says when');
select is((select stage || ' ' || offer_accepted || ' ' || joining_on || ' ' || joined from public.candidates where id = pg_temp.i(10)), 'joined true ' || pg_temp.today() || ' true', 'joining: as TAL-05 and TAL-06 count it');
select is(pg_temp.act(12, format('select string_agg(coalesce(from_stage::text, ''new'') || ''>'' || to_stage, '' '' order by moved_at) from public.candidate_history(%L)', pg_temp.i(10))),
  'new>sourced sourced>screened screened>shortlisted shortlisted>submitted submitted>interview interview>offer offer>accepted accepted>joined', 'history: every step');

-- Out, and in again where they were (candidate 11, Ravi).
select is(pg_temp.mv(9, 11, 'sourced', 'screened') || ' ' || pg_temp.mv(9, 11, 'screened', 'rejected'), 'ok 22023: move_candidate: say why', 'out: with a reason');
select is(pg_temp.mv(9, 11, 'screened', 'rejected', 'Not enough video work'), 'ok', 'out: rejected');
select is(pg_temp.act(12, format('select public.candidate_moves(%L)::text', pg_temp.i(11))), '{screened}', 'in again: where they were');
select is(pg_temp.mv(12, 11, 'rejected', 'screened', 'New reel'), 'ok', 'in again');

-- ================================================================ H and J. capacity, retention, cancelling
insert into public.alerts (rule_code, dedupe_key, record_type, record_id, department_id, owner_id, severity, title, detail, link_path)
select 'capacity_overload', 't407:' || n, 'person', pg_temp.p(n), pg_temp.dept('social_media'), pg_temp.p(9), 'low', 'Person overloaded: T407 name', 'Open work has been above 120% of the weekly capacity for 2 weeks.', '/people/x' from unnest(array[10, 9]) n;
select is((select string_agg(n || ' ' || pg_temp.act(n, 'select string_agg(department_name || '' '' || people || '' '' || waiting, '','') from public.capacity_gaps()'), ' | ' order by n) from unnest(array[2, 9, 10, 11, 12]) n),
  '2 Social media 2 2 | 9 Social media 2 2 | 10 ok | 11 ok | 12 ok', 'capacity: the Team Lead and the Business Head, how many people and how many requisitions run');
select is(pg_temp.act(9, 'select to_jsonb(g)::text from public.capacity_gaps() g') ~ 'T407 name|a0000000', false, 'capacity: never who');

update public.candidates set stage = 'rejected', stage_at = now() - interval '12 months' where id = pg_temp.i(11);
select is(private.clear_old_candidates(now() - interval '1 day'), 0, 'Q-30: not a day early');
select is(private.clear_old_candidates(), 1, 'Q-30: 12 months after closing');
select is((select name || ' ' || coalesce(email::text, '-') || ' ' || coalesce(source, '-') || ' ' || stage from public.candidates where id = pg_temp.i(11)) || ' ' || (select count(note) from public.candidate_stages where candidate_id = pg_temp.i(11)),
  'Details cleared - - rejected 0', 'Q-30: the person is gone, the stage stays');
select is(pg_temp.mv(12, 11, 'rejected', 'screened') || ' / ' || pg_temp.act(12, format('update public.candidates set name = ''Ravi'' where id = %L', pg_temp.i(11))), '55000: move_candidate: these details were cleared / 55000: candidates: these details were cleared', 'Q-30: for good');
select is((select name from public.candidates where id = pg_temp.i(10)), 'Asha Rao T407', 'Q-30: whoever joined is kept');

select is(pg_temp.act(12, pg_temp.cand(12, 1, 'Meera T407', null)), 'ok', 'cancel: one more candidate');
update public.candidates set stage = 'interview', consent_on = pg_temp.today() where id = pg_temp.i(12);
select is(pg_temp.act(12, format('select public.book_interview(%L, null, null, %L, array[%L]::uuid[])', pg_temp.i(12), jsonb_build_object('starts_at', now() + interval '100 hours', 'ends_at', now() + interval '101 hours'), pg_temp.p(9))) ~ '"saved": true', true, 'cancel: with an interview ahead');
select is(pg_temp.mv(12, 12, 'interview', 'withdrawn', 'Took another job'), 'ok', 'cancel: they withdraw');
select is(pg_temp.act(12, format('select status from public.hiring_interviews(%L)', pg_temp.i(12))), 'cancelled', 'cancel: the interview ahead is called off');
-- ================================================================ round 2: closing, taking over, two at once
insert into public.requisitions (id, department_id, role_title, requested_by, status, closed_at)
select pg_temp.i(r), pg_temp.dept('social_media'), 'R2 role ' || r, pg_temp.p(9), s::public.requisition_status, c
from (values (40, 'filled', now() - interval '13 months'), (41, 'cancelled', now() - interval '13 months'), (42, 'open', null)) v(r, s, c);
insert into public.candidates (id, requisition_id, name, stage, consent_on, offer_issued_on, offer_accepted, joining_on, owner_id) values
  (pg_temp.i(50), pg_temp.i(40), 'Accepted T407', 'accepted', '2026-01-01', '2026-01-01', true, '2026-01-02', pg_temp.p(12)),
  (pg_temp.i(51), pg_temp.i(40), 'Joined T407', 'joined', '2026-01-01', '2026-01-01', true, '2026-01-02', pg_temp.p(12)),
  (pg_temp.i(52), pg_temp.i(40), 'Offered T407', 'offer', '2026-01-01', '2026-01-01', null, null, pg_temp.p(12)),
  (pg_temp.i(53), pg_temp.i(40), 'Left over T407', 'interview', '2026-01-01', null, null, null, pg_temp.p(12)),
  (pg_temp.i(54), pg_temp.i(41), 'Offer gone T407', 'offer', '2026-01-01', '2026-01-01', null, null, pg_temp.p(12));
create temp table cl as select private.clear_old_candidates() as n;
select is((select n from cl) || ' ' || (select string_agg(right(id::text, 2), ',' order by id) from public.candidates where cleared_at is not null and id >= pg_temp.i(50)),
  '2 53,54', 'S-1: whoever accepted or joined is never cleared, nor an offer that can still be answered');
select is(pg_temp.mv(11, 50, 'accepted', 'joined'), 'ok', 'S-1: so a joining is still recorded 13 months later');
select is(pg_temp.mv(11, 52, 'offer', 'accepted', null, '2026-01-05') || ' ' || pg_temp.act(11, format('select public.candidate_moves(%L)::text', pg_temp.i(52))), 'ok {joined,offer,withdrawn}', 'S-1: and the answer to an offer, on a filled requisition');
select is((select count(*)::int from public.audit_log where table_name = 'candidates' and concat_ws(' ', before::text, after::text) ~ 'Referral|LinkedIn'), 0, 'S-3: where they come from is not in the audit log');

insert into public.candidates (id, requisition_id, name, stage, consent_on, owner_id)
select pg_temp.i(n), pg_temp.i(42), 'Candidate T407 ' || n, 'interview', '2026-01-01', pg_temp.p(12) from generate_series(60, 62) n;
insert into public.interviews (id, candidate_id, wanted_by) values (pg_temp.i(70), pg_temp.i(60), pg_temp.today() + 9);
create function pg_temp.b2(n int, cand int, iv int, who int[], h numeric, why text default null, seen jsonb default '[]') returns text language sql stable as $$
  select pg_temp.act(n, format('select public.book_interview(%L, %L, %L, %L, %L::uuid[], %L, %L)', pg_temp.i(cand), pg_temp.i(iv), private.interview_version(pg_temp.i(iv)),
    jsonb_build_object('starts_at', now() + h * interval '1 hour', 'ends_at', now() + h * interval '1 hour' + interval '30 minutes', 'location', 'Room 9'),
    (select array_agg(pg_temp.p(x)) from unnest(who) x), why, seen));
$$;
create function pg_temp.panel(iv int) returns text language sql stable as $$
  select pg_temp.act(1, format($q$ select string_agg(x ->> 'name', ', ') from public.hiring_interviews() h, jsonb_array_elements(h.panel) x where h.interview_id = %L $q$, pg_temp.i(iv)));
$$;
select is(pg_temp.b2(12, 60, 70, '{9,12}', 500) ~ '"saved": true' and pg_temp.panel(70) = 'Isha T., Lokesh T.', true, 'Q-5: whoever books may name themselves');
select is(pg_temp.b2(12, 60, 70, '{9}', 500) ~ '"saved": true', true, 'Q-5: and take themselves off again');
select is(pg_temp.panel(70) || ' ' || private.owes_feedback(pg_temp.i(70), pg_temp.p(12)), 'Isha T. false', 'Q-5: then they owe no feedback');
select is(pg_temp.b2(12, 60, 70, '{9,12}', 500) ~ '"saved": true', true, 'Q-5: and may come back');
select is(private.owes_feedback(pg_temp.i(70), pg_temp.p(12)), true, 'Q-5: then they owe it again');
select is(pg_temp.act(2, format('select public.cancel_interview(%L, ''old'')', pg_temp.i(70))), '55000: cancel_interview: changed since you opened it', 'Q-8: not over a change');
select is(pg_temp.all14(format('select public.cancel_interview(%L, %L)', pg_temp.i(70), private.interview_version(pg_temp.i(70)))), '1 1 42501 42501 42501 42501 42501 42501 1 42501 42501 1 42501 42501', 'Q-8: whoever may book calls it off, also when someone else booked it (P2-T11: the Founder and the Business Head too)');
update public.people set employment_status = 'exited' where id = pg_temp.p(12);
select is(pg_temp.act(2, format('select public.cancel_interview(%L, %L)', pg_temp.i(70), private.interview_version(pg_temp.i(70)))), 'ok', 'Q-8: the one who booked it has left');
update public.people set employment_status = 'active' where id = pg_temp.p(12);
select is(pg_temp.act(2, format('select string_agg(status || '' '' || wanted_by, '', '' order by status) from public.hiring_interviews(%L)', pg_temp.i(60))),
  'cancelled ' || (pg_temp.today() + 9) || ', waiting ' || (pg_temp.today() + 9), 'Q-8: it waits to be booked again, for the same day');
select is((select count(*)::int from public.notifications where recipient_id = pg_temp.p(9) and title = 'Cancelled: Interview: R2 role 42'), 1, 'Q-8: the interviewers are told');

-- Approved leave of an interviewer: busy, and no more than that.
insert into public.interviews (id, candidate_id) values (pg_temp.i(71), pg_temp.i(61));
insert into public.leave_requests (person_id, from_date, to_date, kind, reason, status) values (pg_temp.p(11), work.local_date(now() + interval '700 hours'), work.local_date(now() + interval '700 hours'), 'sick', 'T407 private', 'approved');
create temp table lv as select pg_temp.b2(12, 61, 71, '{11}', 700) as r;
select is((select r ~ '"saved": false' and r ~ '"title": null' and r !~* 'leave|sick|private' from lv), true, 'Q-8: an interviewer on leave is a clash, shown as busy and never as leave');
select is(pg_temp.b2(12, 61, 71, '{11}', 700, 'Only day', (select r::jsonb -> 'conflicts' from lv)) ~ '"saved": true', true, 'Q-8: and booked over it with a reason, once shown');

-- Closing a requisition.
select is(pg_temp.act(12, pg_temp.st(42, 'open', 'filled')), '55000: move_requisition: filled once someone accepted, and every offer has its answer', 'Q-4: not filled with nobody hired');
update public.candidates set stage = 'offer', offer_issued_on = '2026-01-01' where id = pg_temp.i(62);
select is(pg_temp.act(11, format('select public.move_candidate(%L, ''offer'', ''accepted'', null, %L)', pg_temp.i(62), pg_temp.today())) || ' ' || pg_temp.act(12, pg_temp.st(42, 'open', 'filled')), 'ok ok', 'Q-4: filled once someone accepted');
select is(pg_temp.act(12, format('select string_agg(status, '','') from public.hiring_interviews(%L)', pg_temp.i(61))) || ' ' || pg_temp.act(12, format('select string_agg(status, '','' order by status) from public.hiring_interviews(%L)', pg_temp.i(60))), 'cancelled cancelled,cancelled', 'Q-4: the others'' interviews are called off, booked or waiting');
select is((select count(*)::int from public.notifications where record_id = pg_temp.i(42) and recipient_id = pg_temp.p(9) and title = 'Filled: R2 role 42'), 1, 'Q-4: whoever raised it is told');
select is(pg_temp.act(12, format('select public.candidate_moves(%L)::text', pg_temp.i(61))) || ' ' || pg_temp.mv(12, 61, 'interview', 'offer'), '{submitted,rejected,withdrawn} 55000: move_candidate: the requisition is not open', 'Q-4: no step is offered that would be refused');

-- Two at once cannot be shown in one transaction; what makes them wait for each other can (the race itself: build report).
create temp table lk as select (select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) as n;
select is(pg_temp.act(9, pg_temp.fb('no', 'Again')) ~ '^42501' and (select prosrc ~ 'from public\.interviews x where x\.id = p_interview_id for update;' from pg_proc where proname = 'send_interview_feedback'), true, 'Q-3: whoever sends feedback locks the interview first');
insert into public.requisitions (id, department_id, role_title, status) values (pg_temp.i(43), pg_temp.dept('social_media'), 'R2 role 43', 'open');
create temp table ad as select pg_temp.act(12, pg_temp.cand(63, 43, 'One T407', 'one.t407@example.test')) as r;
select is((select r from ad) || ' ' || ((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()) - (select n from lk)), 'ok 1', 'Q-6: whoever adds an email waits for anyone else adding one there');
update public.meetings set location = 'Room 9', conflict_reason = 'x' where id = (select meeting_id from public.interviews where id = pg_temp.i(71));
select private.clear_candidate(pg_temp.i(61));
select is((select coalesce(m.location, '-') || coalesce(m.conflict_reason, '-') from public.meetings m join public.interviews i on i.meeting_id = m.id where i.id = pg_temp.i(71)), '--', 'L-2: the place goes with the details');

select throws_ok('select private.schedule_hiring_jobs()', '55000', null, 'the nightly job is refused outside staging and production');

select * from finish();
rollback;
