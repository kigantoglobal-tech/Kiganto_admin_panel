-- P2-T11: what the Business Head and the Founder do with their rights, and what stays refused to them
-- (docs/04 §3 note 15). 03_full_rights_matrix goes through every table; here are the rules behind it: the money and
-- freeze rules bind them too, their own work is theirs to approve, their own leave and review are not, and HR's
-- private record, the audit log and the system's values stay closed. Fictional rows only (G-13), rolled back.
begin;
select plan(256);

update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$ select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.f(n int) returns uuid language sql immutable as $$ select ('71200000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.brand() returns uuid language sql immutable as $$ select 'b0000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$ select id from public.departments where code = c $$;
create function pg_temp.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- act: q as person n, kept. "done <rows>" or "<SQLSTATE>: <message>". val: the first value it reads.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  c bigint;
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics c = row_count;
    res := 'done ' || c;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.val(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.who(n int) returns text language sql immutable as $$ select case n when 1 then 'the Founder' else 'the Business Head' end $$;

-- ==== the rule =========================================================================================
select is((select string_agg(n || '=' || pg_temp.val(n, 'select private.holds(''finance'')'), ' ' order by n) from generate_series(1, 14) n),
  '1=true 2=true 3=false 4=false 5=false 6=false 7=false 8=false 9=false 10=false 11=false 12=false 13=true 14=false',
  'private.holds(role): that role, the Business Head and the Founder');
select is((select string_agg(right(p.id::text, 2), ' ' order by p.id) from public.people p where private.approves_own(p.id)), '01 02',
  'private.approves_own: the two');
update public.people set exit_on = pg_temp.today() - 1 where id = pg_temp.p(2);
select is(pg_temp.val(2, 'select private.holds(''finance'')'), 'false', 'nobody who has left holds anything');
update public.people set exit_on = null where id = pg_temp.p(2);

-- ==== invoices and payments (n = 1 the Founder, 2 the Business Head) ===================================
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, monthly_fee)
values (pg_temp.f(1), pg_temp.brand(), 'T211-X1', 'retainer', 'active', pg_temp.today() - 60, 6000000);
select is(pg_temp.act(n, format('insert into public.invoices (id, brand_id, contract_id, kind, number, amount, gst, total, status) values (%L, %L, %L, ''tax_invoice'', %L, 100000, 18000, 118000, ''sent'')',
    pg_temp.f(10 + n), pg_temp.brand(), pg_temp.f(1), 'T211-N' || n)), 'done 1', pg_temp.who(n) || ' adds an invoice')
from generate_series(1, 2) n;
select is((select string_agg(right(i.sent_by::text, 2) || ' ' || i.source || ' ' || (i.due_on is not null), ', ' order by i.id) from public.invoices i where i.id in (pg_temp.f(11), pg_temp.f(12))),
  '01 panel true, 02 panel true', 'who sent it and when it is due are the system''s, as for Finance');
select is(pg_temp.act(n, format('insert into public.payments (id, invoice_id, amount, received_on, method) values (%L, %L, 118000, %L, ''upi'')', pg_temp.f(20 + n), pg_temp.f(10 + n), pg_temp.today())),
  'done 1', pg_temp.who(n) || ' records a payment') from generate_series(1, 2) n;
select is((select string_agg(status::text, ' ' order by id) from public.invoices where id in (pg_temp.f(11), pg_temp.f(12))), 'paid paid', 'and it settles the invoice');
select matches(pg_temp.act(n, format('insert into public.payments (invoice_id, amount, received_on) values (%L, 100, %L)', pg_temp.f(10 + n), pg_temp.today() + 1)),
  '^22023: payments.received_on', 'a payment of tomorrow is refused to ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('insert into public.payments (invoice_id, amount, received_on) values (%L, 0, %L)', pg_temp.f(10 + n), pg_temp.today())),
  '^22023: payments.amount', 'and one of nothing to ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(2, format('update public.payments set cancel_reason = ''Entered twice'' where id = %L', pg_temp.f(22))), 'done 1', 'a payment is cancelled with a reason');
select matches(pg_temp.act(n, format('update public.payments set amount = 1 where id = %L', pg_temp.f(22))), '^22023: payments.cancelled_at', 'and then it is closed for ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(2, format('update public.payments set cancelled_by = %L where id = %L', pg_temp.p(1), pg_temp.f(21))), '^42501: payments.cancelled_at', 'who cancelled is not typed');

-- ==== a SOW: written, approved by its writer, frozen once signed ========================================
create function pg_temp.seen(p uuid) returns jsonb language sql security definer as $$ select private.sow_values(s) from public.sows s where s.id = p $$;
select is(pg_temp.act(n, format('insert into public.sows (id, brand_id, contract_id, file_url, start_on, end_on, reporting_cadence) values (%L, %L, %L, ''https://t211.test/sow'', %L, %L, ''monthly'')',
    pg_temp.f(30 + n), pg_temp.brand(), pg_temp.f(1), pg_temp.today(), pg_temp.today() + 180)), 'done 1', pg_temp.who(n) || ' writes a SOW') from generate_series(1, 2) n;
select is(pg_temp.act(n, format('insert into public.sow_items (sow_id, service_id, deliverable, quantity_per_month, owner_department_id) values (%L, (select id from public.services where code = ''social_media''), ''posts'', 8, %L)',
    pg_temp.f(30 + n), pg_temp.dept('social_media'))), 'done 1', 'with a line, ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('update public.sows set status = ''approved'' where id = %L', pg_temp.f(30 + n))), '^42501: A SOW is approved with the Approve button',
  'the status alone approves nothing, for ' || pg_temp.who(n)) from generate_series(1, 2) n;
update public.sows set status = 'in_review' where id in (pg_temp.f(31), pg_temp.f(32));
select matches(pg_temp.act(n, format('select public.approve_sow(%L, ''{}'')', pg_temp.f(30 + n))), '^P0001: This SOW changed', 'nor an approval of values not seen, for ' || pg_temp.who(n))
from generate_series(1, 2) n;
update public.sows set status = 'signed', approved_at = now() - interval '2 days', approved_by = pg_temp.p(1), signed_on = pg_temp.today(), client_signatory = 'T211', signed_file_url = 'https://t211.test/signed'
where id = pg_temp.f(31);
select matches(pg_temp.act(n, format('update public.sows set end_on = end_on + 30 where id = %L', pg_temp.f(31))), '^P0001: This SOW is signed', 'a signed SOW stays as it is for ' || pg_temp.who(n))
from generate_series(1, 2) n;

-- ==== their own work: a budget plan, a task, a handoff, a milestone, a studio item =======================
select is(pg_temp.act(n, format('insert into public.budget_plans (id, brand_id, month, total, splits) values (%L, %L, %L, 100000, ''[{"channel":"Meta","share_pct":100,"reason":"Test"}]'')',
    pg_temp.f(40 + n), pg_temp.brand(), (date_trunc('month', pg_temp.today()) + make_interval(months => 5 + n))::date)), 'done 1', pg_temp.who(n) || ' drafts a budget plan') from generate_series(1, 2) n;
select is(pg_temp.act(n, format('select public.approve_budget_plan(%L, (select updated_at from public.budget_plans where id = %1$L))', pg_temp.f(40 + n))), 'done 1', 'and approves it, ' || pg_temp.who(n))
from generate_series(1, 2) n;
select matches(pg_temp.act(2, format('select public.approve_budget_plan(%L, now() - interval ''1 day'')', pg_temp.f(42))), '^22023: The plan was changed', 'never one that changed since they looked');

insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
select pg_temp.f(50 + n), 'T211-' || n, 'T211 own task', d.id, d.unit_id, pg_temp.p(n), pg_temp.p(n), now() + interval '2 days', 'in_progress'
from public.departments d, unnest(array[1, 2, 3]) n where d.code = 'social_media';
select is(pg_temp.act(n, format('update public.tasks set status = ''submitted'' where id = %L', pg_temp.f(50 + n))), 'done 1', pg_temp.who(n) || ' submits a task of their own') from generate_series(1, 2) n;
select is(pg_temp.act(n, format('update public.tasks set status = ''approved'' where id = %L', pg_temp.f(50 + n))), 'done 1', 'and approves it, ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(3, format('update public.tasks set status = ''submitted'' where id = %L', pg_temp.f(53))), 'done 1', 'control: the Digital Marketing Head submits theirs');
select matches(pg_temp.act(3, format('update public.tasks set status = ''approved'' where id = %L', pg_temp.f(53))), '^42501', 'and does not approve it');
select matches(pg_temp.act(2, format('update public.tasks set approved_at = now() - interval ''9 days'' where id = %L', pg_temp.f(52))), '^42501: tasks: first_pass and approved_at', 'the time of an approval is not typed');

insert into public.handoffs (id, from_department_id, to_department_id, brand_id, requested_by, due_on, status)
select pg_temp.f(60 + n), pg_temp.dept('social_media'), pg_temp.dept('studio'), pg_temp.brand(), pg_temp.p(n), pg_temp.today() + 2, 'requested' from generate_series(1, 2) n;
select is(pg_temp.act(n, format('update public.handoffs set status = ''accepted'' where id = %L', pg_temp.f(60 + n))), 'done 1', pg_temp.who(n) || ' accepts a handoff they asked for') from generate_series(1, 2) n;

insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, status)
select pg_temp.f(70 + n), 'T211-P' || n, d.unit_id, d.id, 'T211 project', 'website', pg_temp.p(n), 'build' from public.departments d, generate_series(1, 2) n where d.code = 'tech';
insert into public.milestones (id, project_id, name, due_on, status) select pg_temp.f(80 + n), pg_temp.f(70 + n), 'T211 step', pg_temp.today() + 5, 'in_progress' from generate_series(1, 2) n;
select is(pg_temp.act(n, format('update public.milestones set status = ''submitted'' where id = %L', pg_temp.f(80 + n))), 'done 1', pg_temp.who(n) || ' hands in a milestone of their own project') from generate_series(1, 2) n;
select is(pg_temp.act(n, format('update public.milestones set status = ''accepted'' where id = %L', pg_temp.f(80 + n))), 'done 1', 'and accepts it, ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is((select string_agg(right(accepted_by::text, 2), ' ' order by id) from public.milestones where id in (pg_temp.f(81), pg_temp.f(82))), '01 02', 'the database writes who accepted it');

insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage, brief_ready, category_id, shot_list_url, asset_url, worker_ids)
select pg_temp.f(90 + n), pg_temp.brand(), 'design', 'T211 design ' || n, pg_temp.p(n), pg_temp.today() + 5, 'internal_review', true,
       (select id from public.studio_categories order by code limit 1), 'https://t211.test/list', 'https://t211.test/files', array[pg_temp.p(n)] from generate_series(1, 2) n;
select is(pg_temp.act(n, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, files_url) values (''studio_item'', %L, %L, ''approved'', ''https://t211.test/files'')', pg_temp.f(90 + n), pg_temp.p(n))),
  'done 1', pg_temp.who(n) || ' approves a studio item they own') from generate_series(1, 2) n;

-- ==== people ============================================================================================
select is(pg_temp.act(n, format('update public.people set designation = ''Senior %s'' where id = %L', n, pg_temp.p(10))), 'done 1', pg_temp.who(n) || ' edits a person''s record') from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('update public.people set work_email = ''t211.new@kigantoglobal.test'' where id = %L', pg_temp.p(10))), '^42501: people.work_email',
  'the work email of someone who signs in already is not changed by ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(2, format('update public.people set manager_id = %L where id = %L', pg_temp.p(9), pg_temp.p(3))), '^42501: people.manager_id: the new manager', 'nobody reports to someone below them');
insert into public.people (id, work_email, full_name, role, unit_id, joined_on, exit_on, employment_status)
select pg_temp.f(190), 't211.left@kigantoglobal.test', 'T211 Left', 'sales_head', id, pg_temp.today() - 400, pg_temp.today() - 1, 'exited' from public.business_units where code = 'agency';
select matches(pg_temp.act(2, format('update public.people set manager_id = %L where id = %L', pg_temp.f(190), pg_temp.p(3))), '^42501: people.manager_id: the new manager must work here', 'nor to someone who has left');
select is(pg_temp.act(2, format('update public.people set role = ''business_head'' where id = %L', pg_temp.p(10))) ~ '^42501', true, 'the Business Head makes nobody a Business Head');
select is(pg_temp.act(2, format('update public.people set full_name = ''X'' where id = %L', pg_temp.p(1))), 'done 0', 'and does not reach the Founder''s record');
select matches(pg_temp.act(n, format('update public.people set designation = ''X'' where id = %L', pg_temp.p(n))), '^42501', 'nor do they change their own row: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- ==== leave, HR requests and performance reviews ========================================================
insert into public.leave_requests (id, person_id, from_date, to_date, kind)
select pg_temp.f(100 + n), pg_temp.p(n), pg_temp.today() + 30, pg_temp.today() + 34, 'earned' from unnest(array[1, 2, 5, 11]) n;
select matches(pg_temp.act(n, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.f(100 + n))), '^42501', 'nobody decides their own leave: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.val(n, format('select public.can_decide_request_of(%L)', pg_temp.p(n))) || ' ' || pg_temp.val(n, format('select public.can_decide_request_of(%L)', pg_temp.p(3 - n))), 'false true',
  'the rule itself says so too, and that the other of the two decides: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(1, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.f(111))), 'done 1', 'the Founder decides HR''s leave');
select is(pg_temp.act(2, format('update public.leave_requests set status = ''approved'' where id = %L', pg_temp.f(105))), 'done 1', 'the Business Head the Head of Sales''s');
insert into public.hr_requests (id, person_id, summary) select pg_temp.f(120 + n), pg_temp.p(n), 'T211 letter' from unnest(array[2, 10, 13]) n;
select is(pg_temp.val(n, format('select summary from public.hr_requests_public where id = %L', pg_temp.f(130))), 'T211 letter', pg_temp.who(n) || ' reads a request to HR') from generate_series(1, 2) n;
select is(pg_temp.act(2, format('update public.hr_requests set status = ''resolved'' where id = %L', pg_temp.f(130))), 'done 1', 'and answers it');
select matches(pg_temp.act(2, format('update public.hr_requests set status = ''resolved'' where id = %L', pg_temp.f(122))), '^42501', 'but not one of their own');
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on) values
  (pg_temp.f(141), pg_temp.p(2), '2025-Q1', pg_temp.p(1), pg_temp.today() + 9), (pg_temp.f(142), pg_temp.p(9), '2025-Q1', pg_temp.p(3), pg_temp.today() + 9);
select is(pg_temp.act(2, format('update public.performance_reviews set strengths = ''Me'' where id = %L', pg_temp.f(141))) in ('done 0') or pg_temp.act(2, format('update public.performance_reviews set strengths = ''Me'' where id = %L', pg_temp.f(141))) ~ '^42501', true,
  'nobody writes their own performance review');
select is(pg_temp.act(2, format('update public.performance_reviews set status = ''submitted'', score = 4, strengths = ''Clear'' where id = %L', pg_temp.f(142))), 'done 1', 'the Business Head submits someone else''s in the reviewer''s place');
select is((select right(reviewer_id::text, 2) from public.performance_reviews where id = pg_temp.f(142)), '02', 'and is its reviewer from then on, so the person reads who wrote it');
select matches(pg_temp.act(n, format('update public.performance_reviews set %s where id = %L', w.q, pg_temp.f(142))), '^42501: performance_reviews: (a review that was shared|after submission)', w.what || ': ' || pg_temp.who(n))
from generate_series(1, 2) n, (values (1, 'score = 1', 'a shared review keeps its score'), (2, 'status = ''draft''', 'and does not go back to draft')) w(k, q, what) order by w.k, n;
select is(pg_temp.act(1, format('select public.correct_performance_review(%L, ''Wrong quarter'')', pg_temp.f(142))), 'done 1', 'the Founder corrects it, as every reviewer does');
select is((select string_agg(version || ' ' || status || ' ' || right(reviewer_id::text, 2), ', ' order by version) from public.performance_reviews where person_id = pg_temp.p(9) and cycle = '2025-Q1'),
  '1 submitted 02, 2 draft 02', 'with a new version; the first stays');
select is(pg_temp.act(1, format('update public.performance_reviews set status = ''cancelled'' where person_id = %L and version = 2', pg_temp.p(9))), 'done 1', 'and takes the correction back');
select matches(pg_temp.act(n, format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, ''2025-Q3'', %L, current_date)', pg_temp.p(n), pg_temp.p(3 - n))), '^42501',
  'neither starts a review of themselves, with the other one as reviewer: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- M-1 (review round 1): the audit log says that a review about them is being written, so that stays closed until it is
-- shared. What it says is in nobody's log (P4-T05). log_of: how many entries, and how many of them hold the text.
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, score, strengths)
select pg_temp.f(180 + n), pg_temp.p(n), '2025-Q2', pg_temp.p(3 - n), pg_temp.today() + 9, 2.5, 'T211-DRAFT-TEXT' from generate_series(1, 2) n;
create function pg_temp.log_of(p int, n int) returns text language sql as $$
  select pg_temp.val(p, format('select count(*) || '' '' || count(*) filter (where concat_ws('' '', before::text, after::text) ~ ''T211-DRAFT-TEXT'') from (select l.id, l.table_name, l.record_id, l.at, i.before, i.after from public.audit_log l cross join lateral public.audit_images(array[l.id]) i) a where record_id = %L', pg_temp.f(n)));
$$;
select is(pg_temp.log_of(n, 180 + n) || ' / ' || pg_temp.log_of(3 - n, 180 + n), '0 0 / 1 0', 'an unfinished review about them is not in the log of ' || pg_temp.who(n) || '; the other one reads that there is one') from generate_series(1, 2) n;
select is(pg_temp.val(n, format('select public.can_read_audit_content(%s)', (select max(id) from public.audit_log where record_id = pg_temp.f(180 + n)))), 'false', 'nor by its number to ' || pg_temp.who(n)) from generate_series(1, 2) n;
update public.performance_reviews set status = 'submitted' where id in (pg_temp.f(181), pg_temp.f(182));
select is(pg_temp.log_of(n, 180 + n) || ' / ' || pg_temp.log_of(3 - n, 180 + n), '0 0 / 2 0', 'the step out of the draft still shows the draft, so it stays closed to ' || pg_temp.who(n)) from generate_series(1, 2) n;
update public.performance_reviews set status = 'acknowledged' where id in (pg_temp.f(181), pg_temp.f(182));
select is(pg_temp.log_of(n, 180 + n) || ' / ' || pg_temp.log_of(3 - n, 180 + n), '1 0 / 3 0', 'what comes after sharing is theirs to read: ' || pg_temp.who(n)) from generate_series(1, 2) n;
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, strengths) values (pg_temp.f(183), pg_temp.p(9), '2024-Q4', pg_temp.p(3), pg_temp.today() + 9, 'T211-DRAFT-TEXT');
update public.performance_reviews set person_id = pg_temp.p(2) where id = pg_temp.f(183);
select is(pg_temp.log_of(2, 183), '1 0', 'one that was moved to them is closed from that entry on');

-- A verdict on a record they do not open stays closed in the log too (a person's record is HR's).
insert into public.reviews (id, record_type, record_id, reviewer_id, decision, note) values (pg_temp.f(185), 'person', pg_temp.p(10), pg_temp.p(11), 'approved', 'T211-HR-NOTE');
select is(pg_temp.val(n, format('select count(*) from public.audit_log where record_id = %L', pg_temp.f(185))), '0', 'the review of a record that is HR''s is not in the log of ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(2, format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, ''2025-Q3'', %1$L, current_date)', pg_temp.p(10))), '^42501', 'nobody is their own reviewer');

update public.performance_reviews set status = 'acknowledged' where id = pg_temp.f(142);
select matches(pg_temp.act(n, format('update public.performance_reviews set score = 1 where id = %L', pg_temp.f(142))), '^42501: performance_reviews: an acknowledged review is final', 'an acknowledged review is final for ' || pg_temp.who(n))
from generate_series(1, 2) n;

-- ==== a new joiner, and the private record ==============================================================
create function pg_temp.sheet(n int, r text) returns text language sql as $$
  select format('insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft)
    values (%L, %L, ''T211 Joiner'', %L, %L, %L, %L, ''{"requests": []}'')', pg_temp.f(150 + n), 't211.j' || n || '@kigantoglobal.test', r, pg_temp.dept('studio'), pg_temp.p(4), pg_temp.today() + 10);
$$;
select is(pg_temp.act(2, pg_temp.sheet(1, 'team_lead')), 'done 1', 'the Business Head fills a joiner sheet');
select matches(pg_temp.act(2, format('select public.create_joiner(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, ''{"personal_phone": "+910000000000"}'')', pg_temp.f(151))), '^42501: HR adds the private details', 'without private details');
select is(pg_temp.act(2, format('select public.create_joiner(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, ''{}'')', pg_temp.f(151))), 'done 1', 'and creates a Team Lead at once, being the approver of one');
select is((select j.status || ' ' || p.role || ' ' || right(j.approver_id::text, 2) from public.joiner_setups j join public.people p on p.id = j.person_id where j.id = pg_temp.f(151)), 'created team_lead 02', 'the person is there, and the sheet names who created them as its approver');
select is(pg_temp.act(11, pg_temp.sheet(2, 'team_lead')) || ', ' || pg_temp.act(11, format('select public.create_joiner(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, ''{}'')', pg_temp.f(152)))
  || ', ' || pg_temp.act(2, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, false, ''Not yet'')', pg_temp.f(152))) || ', ' || pg_temp.act(1, format('select public.create_joiner(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, ''{}'')', pg_temp.f(152))),
  'done 1, done 1, done 1, done 1', 'HR sends a sheet, the Business Head declines it, the Founder creates it after all');
select is((select status || ' ' || right(approver_id::text, 2) || ' ' || coalesce(decision_note, '-') from public.joiner_setups where id = pg_temp.f(152)), 'created 01 -', 'then the Founder is its approver, without the other one''s no');
insert into public.attachments (id, record_type, record_id, storage_path, name) values (pg_temp.f(159), 'joiner_setup', pg_temp.f(151), 'joiner/x.pdf', 'scan.pdf');
select is((select string_agg(pg_temp.val(n, format('select count(*) from public.attachments where id = %L', pg_temp.f(159))), ' ' order by n) from unnest(array[1, 2, 11]) n), '0 0 1', 'a scan on the sheet stays HR''s');
select is(pg_temp.act(2, format('insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, role_on_brand) values (%L, %L, ''brand_member'', %L, %L, ''executor'')', pg_temp.f(158), pg_temp.p(10), pg_temp.brand(), pg_temp.p(8))), 'done 1',
  'the Business Head files a setup request');
select is(pg_temp.val(1, format('select public.decide_setup_request(%L, true, null)', pg_temp.f(158))), 'approved', 'the Founder decides it, though the Account Manager was asked');

-- About themselves: planted, because nobody files one for a Founder or a Business Head.
insert into public.setup_requests (id, person_id, kind, scope_id, approver_id, role_on_brand)
select pg_temp.f(170 + n), pg_temp.p(n), 'brand_member', pg_temp.brand(), pg_temp.p(8), 'executor' from generate_series(1, 2) n;
select matches(pg_temp.val(n, format('select public.decide_setup_request(%L, true, null)', pg_temp.f(170 + n))), '^42501', 'a setup request about themselves is not decided by ' || pg_temp.who(n)) from generate_series(1, 2) n;

select matches(pg_temp.val(n, 'select personal_email::text from public.people_private limit 1'), '^42501', 'the private record is closed to ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.val(n, format('select personal_phone from public.person_private(%L)', pg_temp.p(10))), '^42501', 'through its function too') from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('select public.save_person_private(%L, '''', ''{}'', true)', pg_temp.p(10))), '^42501', 'and to write') from generate_series(1, 2) n;

-- ==== what the system writes, the audit log, tokens =====================================================
select is(pg_temp.act(n, 'update public.kpi_measurements set actual_value = 1') || ', ' || pg_temp.act(n, 'update public.ad_metrics_daily set spend = 1') || ', ' || pg_temp.act(n, 'update public.sync_runs set status = ''ok'''),
  '42501: permission denied for table kpi_measurements, 42501: permission denied for table ad_metrics_daily, 42501: permission denied for table sync_runs', 'measurements, synced rows and runs reach no hand of ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.val(n, 'select (count(*) > 0)::text from public.audit_log'), 'true', pg_temp.who(n) || ' reads the audit log') from generate_series(1, 2) n;
select matches(pg_temp.act(n, 'update public.audit_log set table_name = ''x''') || pg_temp.act(n, 'delete from public.audit_log'), '^42501.*42501', 'and changes nothing in it') from generate_series(1, 2) n;
select is(has_schema_privilege('authenticated', 'vault', 'usage'), false, 'the token store is open to no signed-in person');

-- ==== one of them opens the panel to someone: the other one is told (M-3, review round 1) ================
create function pg_temp.told(p int, t text) returns text language sql as $$
  select coalesce(string_agg(n.kind || ' ' || n.title || ' ' || n.link_path || coalesce('?' || n.link_query, ''), '; ' order by n.title), '-')
  from public.notifications n where n.recipient_id = pg_temp.p(p) and n.kind = 'role_changed' and n.title ~ t;
$$;
select is(pg_temp.act(2, 'insert into public.allowed_email_domains (domain) values (''t211-one.test'')') || ' ' || pg_temp.told(1, 't211-one') || ' | ' || pg_temp.told(2, 't211-one'),
  'done 1 role_changed Bharat T. lets a new email domain sign in: t211-one.test /admin/audit?table=allowed_email_domains | -', 'a domain by the Business Head: the Founder is told, not they themselves');
select is(pg_temp.act(1, 'update public.allowed_email_domains set domain = ''t211-two.test'' where domain = ''t211-one.test''') || ' ' || (pg_temp.told(2, 't211-two') ~ '^role_changed Asha T. lets')::text, 'done 1 true', 'a domain changed by the Founder: the Business Head is told');
select is(pg_temp.act(14, 'insert into public.allowed_email_domains (domain) values (''t211-three.test'')') || ' ' || pg_temp.told(1, 't211-three') || pg_temp.told(2, 't211-three'), 'done 1 --', 'by the Portal Admin: as before, nobody');
select is(pg_temp.act(2, format('insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id) select %L, ''t211.hr@kigantoglobal.test'', ''T211 New Admin'', ''portal_admin'', d.unit_id, d.id, %L from public.departments d where d.code = ''hr''', pg_temp.f(191), pg_temp.p(1)))
  || ' ' || pg_temp.told(1, 'T211 New Admin'), 'done 1 role_changed Bharat T. made T211 New Admin Portal Admin /people/' || pg_temp.f(191), 'someone added as Portal Admin (HR waits for the Founder: 05_founder_decisions)');
select is(pg_temp.act(2, format('update public.people set work_email = ''t211.hr2@kigantoglobal.test'' where id = %L', pg_temp.f(191))) || ' ' || (pg_temp.told(1, 'changed the sign-in email of T211 New Admin') <> '-')::text, 'done 1 true',
  'and given another email before they ever signed in');
select matches(pg_temp.act(1, format('select public.set_person_role(%L, ''portal_admin'')', pg_temp.p(12))) || ' ' || pg_temp.told(2, 'Lokesh'), '^42501: .* -$', 'a change that is refused tells nobody');
select is(pg_temp.act(1, format('select public.set_person_role(%L, ''business_head'')', pg_temp.p(7))) || ' ' || (pg_temp.told(2, 'Asha T. made Gauri T. Business Head') <> '-')::text, 'done 1 true', 'a second Business Head by the Founder, through the function');
select is(pg_temp.act(2, format('update public.people set role = ''finance'' where id = %L', pg_temp.p(6))) || ' ' || pg_temp.told(1, 'Farhan'), 'done 1 -', 'another role is no news');
select is(pg_temp.act(2, format('select public.change_person_place(%L, ''portal_admin'', p.unit_id, p.department_id, p.manager_id, jsonb_build_object(''role'', p.role, ''unit_id'', p.unit_id, ''department_id'', p.department_id, ''manager_id'', p.manager_id)) from public.people p where p.id = %1$L', pg_temp.p(6)))
  || ' ' || (pg_temp.told(1, 'Bharat T. made .* Portal Admin$') ~ '/people/a0000000-0000-4000-8000-000000000006')::text, 'done 1 true', 'someone made Portal Admin on the People and roles page');
select is((select string_agg(distinct table_name || ' ' || right(actor_id::text, 2), ', ') from public.audit_log
           where (table_name = 'allowed_email_domains' and after ->> 'domain' = 't211-one.test') or (table_name = 'people' and record_id = pg_temp.f(191))),
  'allowed_email_domains 02, people 02', 'and each is in the audit log with who did it');

-- ==== the modules of the main branch: the same functions, checks and frozen states as everyone (round 2) ==
-- Content and QC (P3-T05). They file a post, do its QC although it is theirs, and record the client's answer.
insert into public.social_accounts (id, brand_id, platform, handle) values (pg_temp.f(200), pg_temp.brand(), 'instagram', '@t211');
create function pg_temp.post(n int) returns uuid language sql stable as $$ select id from public.content_items where title = 'T211 post ' || n $$;
select is(pg_temp.act(n, format('insert into public.content_items (brand_id, social_account_id, format, title, caption, planned_publish_at, owner_id) values (%L, %L, ''post'', ''T211 post %s'', ''Words'', now() + interval ''5 days'', %L)', pg_temp.brand(), pg_temp.f(200), n, pg_temp.p(n))), 'done 1', 'files a post of their own: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(1, format('update public.content_items set status = ''scheduled'' where id = %L', pg_temp.post(1))), '^22023: content_items: this is not the next status', 'the steps are the same for the Founder');
select is(pg_temp.act(n, format('update public.content_items set status = %L where id = %L', s.st, pg_temp.post(n))), 'done 1', s.st || ': ' || pg_temp.who(n)) from generate_series(1, 2) n, (values (1, 'brief'), (2, 'in_production'), (3, 'internal_review')) s(k, st) order by n, s.k;
create function pg_temp.answers(p uuid, a text) returns text language sql stable as $$
  select format('update public.content_items c set qc_passed_by = public.current_person_id(), qc_checklist = (select jsonb_build_object(''version'', c.content_version, ''template_id'', t.id, ''questions'', jsonb_object_agg(i ->> ''code'', i ->> ''question''), ''answers'', jsonb_object_agg(i ->> ''code'', %L)) from public.qc_templates t cross join jsonb_array_elements(t.items) i where t.applies_to = ''content_item'' and t.active group by t.id) where c.id = %L', a, p);
$$;
select matches(pg_temp.act(1, pg_temp.answers(pg_temp.post(1), 'no')), '^22023: content_items: QC passes when every point is yes', 'QC does not pass with a no, for the Founder either');
select matches(pg_temp.act(2, format('update public.content_items set status = ''client_review'' where id = %L', pg_temp.post(2))), '^22023: content_items: QC comes before', 'nor does the post go on without QC for the Business Head');
select matches(pg_temp.act(2, format('update public.content_items set qc_passed_by = %L where id = %L', pg_temp.p(9), pg_temp.post(2))), '^42501: content_items: QC is passed in your own name', 'nor in somebody else''s name');
select is(pg_temp.act(n, pg_temp.answers(pg_temp.post(n), 'yes')), 'done 1', 'passes QC on their own post: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(n, format('update public.content_items set status = ''client_review'' where id = %L', pg_temp.post(n))), 'done 1', 'sends it to the client: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('update public.content_items set client_approved_at = now() where id = %L', pg_temp.post(n))), '^42501', 'does not type the client''s approval: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(n, format('insert into public.reviews (record_type, record_id, reviewer_id, decision, content_version) values (''content_item'', %L, %L, ''approved'', 1)', pg_temp.post(n), pg_temp.p(n))), 'done 1', 'but records it, as the Account Manager does: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is((select string_agg((client_approved_at is not null)::text, ' ') from public.content_items where id in (pg_temp.post(1), pg_temp.post(2))), 'true true', 'and then the post has it');
select is(pg_temp.val(10, format('select string_agg(name, '', '' order by name) from public.content_item_reviewers(%L)', pg_temp.post(1))) ~ 'Asha T.*Bharat T', true, 'a post''s page names both among who can do its QC');

select is(pg_temp.act(n, format('update public.social_accounts set owner_id = %L, posts_per_month_target = 12 where id = %L', pg_temp.p(n), pg_temp.f(200))), 'done 1', 'sets the plan of a social account and may own it: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- QC checklists: the guard checks theirs too.
select matches(pg_temp.act(n, 'insert into public.qc_templates (name, applies_to, active, items) values (''T211 bad'', ''content_item'', false, ''[]'')'), '^22023: qc_templates: a checklist has 1 to 40', 'a checklist without a point is refused: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(2, 'update public.qc_templates set active = false where applies_to = ''content_item'' and active'), '^42501: qc_templates: without a checklist in use', 'nor is the one in use taken away');
insert into public.qc_templates (id, name, applies_to, active, items) values (pg_temp.f(201), 'T211 list', 'content_item', false, '[{"code": "logo", "question": "Is the logo right?", "required": true}]');
select is(pg_temp.val(2, format('select public.use_qc_template(%L)', pg_temp.f(201))), 'true', 'the Business Head takes another into use');
select is((select string_agg(name, ', ') from public.qc_templates where applies_to = 'content_item' and active), 'T211 list', 'and it is the only one');

-- Ads and SEO (P3-T04, P3-T06): limits and archiving are theirs, what the platforms fill is not.
insert into public.ad_accounts (id, brand_id, platform, external_id, last_synced_at) values (pg_temp.f(202), pg_temp.brand(), 'meta', '2120000001', now());
insert into public.seo_sites (id, brand_id, domain) values (pg_temp.f(203), pg_temp.brand(), 't212.test');
select is(pg_temp.act(n, format('update public.ad_accounts set daily_cap = %s, owner_id = %L where id = %L', 100000 * n, pg_temp.p(9), pg_temp.f(202))), 'done 1', 'sets the cap and the owner of an ad account: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(1, format('update public.ad_accounts set external_id = ''2120000009'' where id = %L', pg_temp.f(202))), '^22023: This account has been read', 'its number stays once it was read, for the Founder too');
select is(pg_temp.act(1, format('select public.set_ad_account_archived(%L, true)', pg_temp.f(202))) || ', ' || pg_temp.act(2, format('select public.set_ad_account_archived(%L, false)', pg_temp.f(202))), 'done 1, done 1', 'one archives it, the other brings it back');
select matches(pg_temp.act(n, format('update public.seo_sites set gsc_synced_at = now() where id = %L', pg_temp.f(203))), '^42501', 'does not type when Search Console was read: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- Hiring (P4-T07): the Founder runs it as Talent and the Business Head do, by the same steps.
select is(pg_temp.act(1, format('insert into public.requisitions (id, department_id, role_title, requested_by) values (%L, %L, ''T211 editor'', %L)', pg_temp.f(204), pg_temp.dept('social_media'), pg_temp.p(1))), 'done 1', 'the Founder raises a requisition');
select is(pg_temp.act(1, format('select public.decide_requisition(%L, (select updated_at from public.requisitions where id = %1$L), true, null)', pg_temp.f(204))), 'done 1', 'and approves it');
select is(pg_temp.act(1, format('insert into public.candidates (id, requisition_id, name, owner_id) values (%L, %L, ''T211 Candidate'', %L)', pg_temp.f(205), pg_temp.f(204), pg_temp.p(1))), 'done 1', 'adds a candidate, with themselves as the recruiter');
select matches(pg_temp.act(n, format('update public.candidates set stage = ''offer'' where id = %L', pg_temp.f(205))), '^42501: candidates: the stage', 'does not type a stage: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(1, format('select public.move_candidate(%L, ''sourced'', ''offer'', null, null)', pg_temp.f(205))), '^42501: move_candidate: not a next step', 'nor skips one');
select is(pg_temp.act(1, format('select public.move_candidate(%L, ''sourced'', ''screened'', null, null)', pg_temp.f(205))), 'done 1', 'the Founder moves the candidate one step on');
select is((select stage::text from public.candidates where id = pg_temp.f(205)), 'screened', 'and there they are');

-- Client reports (P3-T09).
insert into public.client_reports (id, brand_id, kind, period_start, period_end, due_at, status, data, data_at, summary)
values (pg_temp.f(206), pg_temp.brand(), 'monthly', '2025-01-01', '2025-01-31', now(), 'draft', '{}', now(), 'T211 summary');
select matches(pg_temp.act(n, format('update public.client_reports set data = ''{"a": 1}'' where id = %L', pg_temp.f(206))), '^42501: client_reports: people write only the summary', 'does not type a number of a client report: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(1, format('select public.approve_client_report(%L, (select data_at from public.client_reports where id = %1$L), ''T211 summary'')', pg_temp.f(206))), 'done 1', 'the Founder approves it');
select matches(pg_temp.act(2, format('update public.client_reports set summary = ''Later'' where id = %L', pg_temp.f(206))), '^42501: client_reports: a summary is written only on a draft', 'and then its text is fixed for the Business Head too');

-- KPIs (P4-T04).
select matches(pg_temp.act(n, 'update public.kpi_definitions set weight = 1 where code = ''HR-01'''), '^22023: kpi_definitions.weight: the weights add up to', 'the weights of a role add up to 100: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- People, roles and handing over (P4-T09).
select matches(pg_temp.act(n, format('select public.change_person_place(%L, ''employee'', null, null, null, ''{"role": null, "unit_id": null, "department_id": null, "manager_id": null}'')', pg_temp.p(n))), '^42501: Nobody changes their own', 'nobody changes their own role: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(2, format('select public.set_person_exit(%L, null, false, false, ''{"exit_on": null, "employment_status": "active"}'')', pg_temp.p(1))), '^42501: Only the Founder', 'nor does the Business Head change the Founder''s record');
select matches(pg_temp.act(n, format('select public.hand_over(%L, ''[{"kind": "task", "id": "71200000-0000-4000-8000-000000000001", "to": null}]'', true, ''[]'')', pg_temp.p(n))), '^42501', 'nobody hands over their own work: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is((select string_agg(k.kind, ' ' order by k.pos) from private.handover_kinds() k where k.roles is not null and 'business_head' = any (k.roles) and not 'founder' = any (k.roles)), 'unit brand_member',
  'what can be handed to the Business Head can be handed to the Founder, but a unit to head and a brand team');

-- The home and the alert window (P4-T10, P4-T12). kpis/06_home tries every kind of decision as every role.
insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at)
select pg_temp.f(210 + v.k), 'KG-2121' || v.k, 'T211 waits ' || v.k, d.id, d.unit_id, pg_temp.p(9), pg_temp.p(v.who), pg_temp.p(v.reviewer), 'submitted', now() + interval '3 days', now()
from public.departments d, (values (1, 1, null::int), (2, 2, null), (3, 10, 9)) v(k, who, reviewer) where d.code = 'social_media';
-- They did the first two themselves, which bars anyone else from approving it.
insert into public.task_events (task_id, actor_id, kind, from_value, to_value) select pg_temp.f(210 + n), pg_temp.p(n), 'status', 'in_progress', 'submitted' from generate_series(1, 2) n;
select is((select string_agg(private.worked_on_task(pg_temp.f(210 + n), pg_temp.p(n))::text, ' ') from generate_series(1, 2) n), 'true true', 'the two did these tasks themselves');
select is(pg_temp.val(n, 'select string_agg(x ->> ''label'', '' | '' order by x ->> ''label'') from generate_series(0, 3) p, jsonb_array_elements(public.home_records(''approvals'', ''task_review'', p * 50, 50) -> ''rows'') x where x ->> ''label'' ~ ''T211 waits'''),
  'KG-21211 · T211 waits 1 | KG-21212 · T211 waits 2', 'a submitted task without a reviewer waits on the home, their own too; one that names another reviewer does not: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(n, format('update public.tasks set status = ''approved'' where id = %L', pg_temp.f(210 + n))), 'done 1', 'and they approve it: ' || pg_temp.who(n)) from generate_series(1, 2) n;
insert into public.alerts (id, rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, department_id, brand_id, severity, title, detail, link_path, first_seen_at, last_seen_at)
select pg_temp.f(220 + n), 'task_overdue', 't211b:' || n, 'brand', pg_temp.brand(), pg_temp.p(9), pg_temp.p(9), pg_temp.dept('social_media'), pg_temp.brand(), 'medium', 'T211 alert ' || n, 'Detail', '/', now(), now() from generate_series(1, 2) n;
select is(pg_temp.val(n, format('select string_agg(right(o ->> ''id'', 2), '' '' order by right(o ->> ''id'', 2)) from jsonb_array_elements(public.alert_window(%L) -> ''task_for'') o', pg_temp.f(220 + n))), '0' || n || ' 09',
  'an alert offers a task for its owner or for whoever makes it: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.act(n, format('select public.alert_make_task(%L, ''T211 from an alert'', null, %L)', pg_temp.f(220 + n), pg_temp.p(n))), 'done 1', 'and they make one, for themselves: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- The admin pages (P4-T11).
select is(pg_temp.val(n, 'select count(*) > 60 from public.audit_coverage() where kind = ''table''') || ' ' || pg_temp.val(n, 'select bool_and(can_edit) from public.settings_overview()'), 'true true', 'reads the log of every table and may change every setting: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- ==== a task template of the whole company (Q-1, review round 1) ==========================================
update public.people set role = 'sales_ops' where id = pg_temp.p(7);
select is((select string_agg(n || '=' || left(pg_temp.act(n, format('insert into public.task_templates (name, items) values (''T211 company %s'', ''[]'')', n)), 6), ' ' order by n) from generate_series(1, 14) n),
  '1=done 1 2=done 1 3=42501: 4=42501: 5=42501: 6=42501: 7=42501: 8=42501: 9=42501: 10=42501: 11=42501: 12=42501: 13=42501: 14=42501:', 'a template without a department: the two, nobody else');
select is(pg_temp.act(1, 'update public.task_templates set name = ''T211 company, renamed'' where name = ''T211 company 2'''), 'done 1', 'and the Founder changes one');

-- ==== who covers for one of the two gets none of this (review round 2) ===================================
insert into public.people (id, work_email, full_name, role, unit_id, department_id, joined_on, employment_status)
select pg_temp.p(n), 't211.cover' || n || '@kigantoglobal.test', 'T211 Cover ' || n, 'employee', d.unit_id, d.id, pg_temp.today() - 90, 'active'
from generate_series(15, 16) n, public.departments d where d.code = 'finance';
update public.people set auth_user_id = id where id in (pg_temp.p(15), pg_temp.p(16));
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
select pg_temp.p(n - 14), pg_temp.p(n), pg_temp.today() - 1, pg_temp.today() + 5, '{approvals,alerts,remarks}' from generate_series(15, 16) n;
select is(pg_temp.val(n, 'select concat_ws('' '', public.is_top(), private.holds(''hr''), private.runs_hiring(public.my_role()), public.can_start_performance_reviews(), public.delegated_to_me(' || quote_literal(pg_temp.p(n - 14)) || ', ''approvals''))'), 'f f f f t',
  'covering in everything is not holding the rights: for ' || pg_temp.who(n - 14)) from generate_series(15, 16) n;
select is(pg_temp.val(n, 'select count(*) from public.audit_log'), '0', 'nor reading the audit log') from generate_series(15, 16) n;

-- M-1: HR's sheet for an Operations Head who is to oversee a unit goes to the Founder. The units to oversee are the
-- Business Head's to give, so only the Founder in person gives them with the sheet.
insert into public.joiner_setups (id, work_email, full_name, role, manager_id, joining_on, draft, created_by, submitted_by, submitted_at, approver_id, status)
select pg_temp.f(230 + n), 't211.oh' || n || '@kigantoglobal.test', 'T211 Overseer ' || n, 'operations_head', pg_temp.p(1), pg_temp.today() + 10,
       jsonb_build_object('unit_id', u.id, 'requests', jsonb_build_array(jsonb_build_object('kind', 'scope_grant', 'scope_id', u.id))), pg_temp.p(11), pg_temp.p(11), now(), pg_temp.p(1), 'submitted'
from generate_series(1, 2) n, public.business_units u where u.code = 'tech';
create function pg_temp.scope_of(n int) returns text language sql stable as $$
  select concat_ws(' ', r.status, right(r.approver_id::text, 2), (select count(*) from public.access_grants g where g.person_id = j.person_id))
  from public.joiner_setups j join public.setup_requests r on r.person_id = j.person_id and r.kind = 'scope_grant' where j.id = pg_temp.f(230 + n);
$$;
select is(pg_temp.act(15, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(231))), 'done 1', 'who covers for the Founder approves the sheet');
select is(pg_temp.scope_of(1), 'pending 02 0', 'and the units to oversee wait for the Business Head, as they did before');
select is(pg_temp.act(1, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(232))), 'done 1', 'the Founder approves the other sheet');
select is(pg_temp.scope_of(2), 'approved 01 1', 'and gives the units with it');

-- L-1: somebody comes back as Portal Admin, or is made one by who covers. (1 was HR: an Employee until the Founder approves.)
insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id, joined_on, exit_on, employment_status)
select pg_temp.f(240 + v.k), 't211.back' || v.k || '@kigantoglobal.test', 'T211 Back ' || v.k, v.r::public.app_role, d.unit_id, d.id, pg_temp.p(2), pg_temp.today() - 400, pg_temp.today() - 5, 'exited'
from (values (1, 'hr'), (2, 'portal_admin'), (3, 'employee')) v(k, r), public.departments d where d.code = 'hr';
select is(pg_temp.act(2, format('select public.set_person_exit(%L, null, false, false, jsonb_build_object(''exit_on'', %L::text, ''employment_status'', ''exited''))', pg_temp.f(240 + k), pg_temp.today() - 5)) || ' ' || pg_temp.told(1, 'T211 Back ' || k), w, 'the Business Head brings back ' || k)
from (values (1, 'done 1 -'), (2, 'done 1 role_changed Bharat T. brought back T211 Back 2, Portal Admin /people/' || pg_temp.f(242)), (3, 'done 1 -')) v(k, w) order by k;
select is(pg_temp.act(2, format('update public.people set exit_on = %L where id = %L', pg_temp.today() + 30, pg_temp.f(242))) || ' ' || (select count(*) from public.notifications where kind = 'role_changed' and recipient_id = pg_temp.p(1) and title ~ 'T211 Back 2'), 'done 1 1', 'a last day of someone who works here is no news');
insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft, created_by, submitted_by, submitted_at, approver_id, status)
select pg_temp.f(245), 't211.hr5@kigantoglobal.test', 'T211 Admin five', 'portal_admin', d.id, pg_temp.p(2), pg_temp.today() + 10, '{"requests": []}', pg_temp.p(11), pg_temp.p(11), now(), pg_temp.p(2), 'submitted' from public.departments d where d.code = 'hr';
select is(pg_temp.act(16, format('select public.decide_joiner_setup(%1$L, (public.joiner_sheet_review(%1$L) ->> ''version'')::timestamptz, true, null)', pg_temp.f(245))), 'done 1', 'who covers for the Business Head approves HR''s sheet for a Portal Admin');
select is(pg_temp.told(n, 'T211 Admin five'), 'role_changed T211 Cover 16, who covers for Bharat T., made T211 Admin five Portal Admin /people/' || (select person_id from public.joiner_setups where id = pg_temp.f(245)), 'and both are told: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- A sheet without an approver is not for whoever has its number.
insert into public.joiner_setups (id, work_email, full_name, role, created_by, draft) values (pg_temp.f(246), 't211.draft@kigantoglobal.test', 'T211 Draft', 'employee', pg_temp.p(11), '{}');
select is((select string_agg(n || '=' || coalesce(pg_temp.val(n, format('select public.joiner_sheet_review(%L) ->> ''full_name''', pg_temp.f(246))), '-'), ' ' order by n) from generate_series(1, 16) n),
  '1=T211 Draft 2=T211 Draft 3=- 4=- 5=- 6=- 7=- 8=- 9=- 10=- 11=T211 Draft 12=- 13=- 14=- 15=- 16=-', 'a draft sheet: HR and the two read it');

-- L-2: guards that run as the caller answer the service role too.
set local role service_role;
create temp table svc on commit drop as select private.holds('team_lead') as holds;
update public.qc_templates set name = name || ' (service)' where id = pg_temp.f(201);
select count(*) from public.leave_facts('{}');
reset role;
select is((select holds::text from svc) || ' ' || (select name from public.qc_templates where id = pg_temp.f(201)), 'false T211 list (service)', 'the service role holds nothing by it, and writes a checklist as before');

-- ==== holidays, contracts of existing clients, ending one (P5) ===========================================
select is(pg_temp.act(n, format('insert into public.holidays (day, name) values (%L, ''T211 day'')', pg_temp.today() + 300 + n)) || ', ' || pg_temp.act(n, format('select public.remove_holiday(h.id, h.updated_at) from public.holidays h where h.day = %L', pg_temp.today() + 300 + n)),
  'done 1, done 1', 'adds a holiday and takes it off the list: ' || pg_temp.who(n)) from generate_series(1, 2) n;
insert into public.holidays (id, day, name, added_at) values (pg_temp.f(250), pg_temp.today() - 30, 'T211 passed', now() - interval '20 days');
select matches(pg_temp.act(n, format('select public.remove_holiday(h.id, h.updated_at) from public.holidays h where h.id = %L', pg_temp.f(250))), '^P0001: This holiday has passed', 'one that has passed stays for them too: ' || pg_temp.who(n)) from generate_series(1, 2) n;
insert into public.brands (id, name, slug, status, account_manager_id) values (pg_temp.f(251), 'T211 Old client', 't211-old', 'active', pg_temp.p(8));
insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, monthly_fee) values (pg_temp.f(252), pg_temp.f(251), 'T211-OLD', 'retainer', 'active', pg_temp.today() - 200, 5000000);
create function pg_temp.move(p int, what text, day date) returns text language sql as $$
  select pg_temp.act(p, format('select public.move_contract(c.id, %L, %L, ''T211 reason'', c.updated_at) from public.contracts c where c.id = %L', what, day, pg_temp.f(252)));
$$;
select is(pg_temp.act(n, format('update public.contracts set monthly_fee = %s, gst_rate = %s, payment_terms_days = 30 where id = %L', 5000000 + n, 10 + n, pg_temp.f(252))), 'done 1', 'corrects the fee, the GST rate and the payment terms of a contract: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('update public.contracts set status = ''ended'' where id = %L', pg_temp.f(252))), '^42501: A contract is ended, paused', 'does not type that it ended: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.move(1, 'pause', pg_temp.today()) || ', ' || pg_temp.move(2, 'resume', pg_temp.today()) || ', ' || pg_temp.move(1, 'end', pg_temp.today()), 'done 1, done 1, done 1', 'they pause, resume and end it');
select matches(pg_temp.act(n, format('update public.contracts set end_on = %L where id = %L', pg_temp.today() + 60, pg_temp.f(252))), '^P0001: This contract has ended', 'its last day then stays: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is(pg_temp.val(1, format('select string_agg(h.what || '' '' || h.who, '', '' order by h.at, h.what) from public.contract_history(%L) h', pg_temp.f(251))), 'ended Asha T., paused Asha T., resumed Bharat T.', 'and who did what is read on the brand');
select is(pg_temp.move(15, 'reopen', null) || pg_temp.move(16, 'reopen', null), 'done 0done 0', 'who covers for them does not find the contract');
select is(pg_temp.move(2, 'reopen', null), 'done 1', 'the Business Head reopens it');

-- ==== who leads what, and what clients from before the panel have signed (P5 loose ends C) ================
select is((select string_agg(pg_temp.val(n, format('select public.set_lead(''department'', %L, %L, d.lead_person_id) ->> ''changed'' from public.departments d where d.id = %L', pg_temp.dept('social_media'), w, pg_temp.dept('social_media'))), ' ' order by k)
           from (values (1, 1, null::uuid), (2, 2, pg_temp.p(9))) v(k, n, w)), 'true true', 'the Founder leaves a department without a lead, the Business Head sets one');
select matches(pg_temp.val(n, format('select public.set_lead(''department'', %L, %L, %L)::text', pg_temp.dept('social_media'), pg_temp.p(10), pg_temp.p(9))), '^22023: .*Make them the Team Lead first', 'an employee leads nothing, whoever says so: ' || pg_temp.who(n)) from generate_series(1, 2) n;
-- A file as that person, checked and applied.
create function pg_temp.load(p int, sheet text, headers text[], line text[]) returns text language plpgsql as $$
declare
  v_id uuid;
  j jsonb;
  q text;
begin
  insert into public.imports (sheet, file_name, created_by) values (sheet, sheet || '.csv', pg_temp.p(p)) returning id into v_id;
  q := format('select public.import_rows(%L::uuid, %L::text[], %L::jsonb, %%s)::text', v_id, headers, jsonb_build_array(jsonb_build_object('row', 2, 'values', to_jsonb(line))));
  j := pg_temp.val(p, format(q, 'false'))::jsonb;
  if j ->> 'status' = 'ready' then
    j := pg_temp.val(p, format(q, 'true'))::jsonb;
  end if;
  return coalesce(j ->> 'status', j ->> 'reason') || coalesce(': ' || (j #>> '{errors,0,message}'), '');
end $$;
insert into public.brands (id, name, slug, status, account_manager_id) select pg_temp.f(300 + n), 'T211 Before ' || n, 't211-before-' || n, 'active', pg_temp.p(8) from generate_series(1, 2) n;
select is(pg_temp.load(n, 'contracts', '{brand_slug,number,pricing_model,status,start_on,gst_rate}', array['t211-before-' || n, 'T211-B' || n, 'retainer', 'active', '2024-04-01', '12'])
          || ' ' || pg_temp.load(n, 'contract_services', '{contract_number,service_code}', array['T211-B' || n, 'social_media'])
          || ' ' || pg_temp.load(n, 'sows', '{contract_number,start_on,signed_on}', array['T211-B' || n, '2024-04-01', '2024-03-20'])
          || ' ' || pg_temp.load(n, 'sow_items', '{sow_contract_number,service_code,deliverable,quantity_per_month}', array['T211-B' || n, 'social_media', 'Posts', '12']),
  'applied applied applied applied', 'loads a contract, its services, what was signed and its lines: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select is((select string_agg(right(s.created_by::text, 2) || ' ' || s.status || ' ' || (s.approved_by is null), ', ' order by s.brand_id) from public.sows s where s.brand_id in (pg_temp.f(301), pg_temp.f(302))), '01 signed true, 02 signed true', 'signed, and with no approval that nobody gave');
select matches(pg_temp.load(n, 'sows', '{contract_number,start_on,signed_on}', array['T211-B' || n, '2024-04-01', '2024-03-20']), '^failed: This same file was loaded on [-0-9]+ already\.$', 'a second one is refused to them too: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('update public.sows set end_on = ''2031-01-01'' where brand_id = %L', pg_temp.f(300 + n))), '^P0001: This SOW is signed', 'and a signed one is not changed by hand: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('insert into public.sow_items (sow_id, service_id, deliverable) select s.id, i.service_id, ''X'' from public.sows s join public.sow_items i on i.sow_id = s.id where s.brand_id = %L', pg_temp.f(300 + n))), '^P0001: This SOW is signed', 'nor its lines: ' || pg_temp.who(n)) from generate_series(1, 2) n;
create function pg_temp.scope(p int, n int, move text, day date) returns text language sql volatile as $$
  select pg_temp.act(p, format('select public.end_loaded_sow(%L, %L, %L, %L)', s.id, move, day, s.updated_at)) from public.sows s where s.brand_id = pg_temp.f(300 + n) and s.status = 'signed' $$;
select is(left(pg_temp.scope(5, 1, 'back', null), 5) || ' ' || left(pg_temp.scope(15, 1, 'back', null), 5) || ' ' || left(pg_temp.scope(16, 1, 'back', null), 5), '42501 42501 42501', 'not the Head of Sales, nor who covers for one of the two');
select is(pg_temp.scope(1, 2, 'end', pg_temp.today() + 9) || ', ' || pg_temp.scope(2, 2, 'keep', null) || ', ' || pg_temp.scope(1, 1, 'back', null), 'done 1, done 1, done 1', 'they give it a last day, take that off again, and take one back');
insert into public.invoices (id, brand_id, kind, number, issued_on, amount, gst, total, status, sent_on) select pg_temp.f(310 + n), pg_temp.f(300 + n), 'tax_invoice', 'T211-BI' || n, '2026-01-02', 1000000, 180000, 1180000, 'sent', '2026-01-02' from generate_series(1, 2) n;
select is(pg_temp.load(n, 'payments', '{brand_slug,invoice_number,amount_inr,received_on,reference}', array['t211-before-' || n, 'T211-BI' || n, '11800', '2026-01-10', 'T211-U' || n]), 'applied', 'loads a payment by its invoice number: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.load(n, 'payments', '{brand_slug,invoice_number,amount_inr,received_on,reference}', array['t211-before-' || (3 - n), 'T211-BI' || n, '5', '2026-01-10', 'T211-V' || n]), '^failed: this invoice belongs to another client', 'never on another client''s: ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.load(n, 'payments', '{brand_slug,invoice_number,amount_inr,received_on,reference}', array['t211-before-' || n, 'T211-BI' || n, '11800', '2026-01-10', 't211 u' || n]), '^failed: this payment is recorded already', 'nor twice: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- ==== leave of their own that has started (review round 2, a mutant only triggers/people caught) ==========
insert into public.leave_requests (id, person_id, from_date, to_date, kind, status) select pg_temp.f(260 + n), pg_temp.p(n), pg_temp.today() - 1, pg_temp.today() + 2, 'earned', 'approved' from generate_series(1, 2) n;
select matches(pg_temp.act(n, format('update public.leave_requests set status = ''cancelled'' where id = %L', pg_temp.f(260 + n))), '^42501: leave_requests: only HR', 'does not cancel their own leave once it has started: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- ==== an HR request while nobody holds the HR role: the two answer it (L-3) ================================
update public.people set employment_status = 'exited', exit_on = pg_temp.today() - 1 where role = 'hr';
select is(pg_temp.act(p, format('insert into public.hr_requests (id, person_id, summary) values (%L, %L, ''T211 no HR %s'')', pg_temp.f(270 + p), pg_temp.p(p), p)), 'done 1', 'asks HR without an HR person: ' || p) from unnest(array[10, 2]) p;
select is((select string_agg(right(n.recipient_id::text, 2), ' ' order by n.recipient_id) from public.notifications n join public.hr_requests h on h.id = n.record_id where n.kind = 'decision_needed' and h.summary = 'T211 no HR ' || p), w, 'who hears of it: ' || p) from (values (10, '01 02'), (2, '01')) v(p, w);
select is(pg_temp.act(1, 'update public.hr_requests set status = ''resolved'' where id in (''' || pg_temp.f(280) || ''', ''' || pg_temp.f(272) || ''')'), 'done 2', 'and the Founder answers both');

-- ==== two answers of the user, 27 December 2026: 05_founder_decisions tries every way ======================
select is(pg_temp.act(2, format('select public.set_person_role(%L, ''hr'')', pg_temp.p(4))) || ' ' || (select role from public.people where id = pg_temp.p(4)), 'done 1 operations_head', 'the Business Head makes nobody HR: the role stays, and the Founder is asked');
insert into public.hr_requests (person_id, summary, founder_only) values (pg_temp.p(9), 'T211 about the Business Head', true);
select is(pg_temp.val(1, 'select count(*) from public.hr_requests where founder_only') || pg_temp.val(2, 'select count(*) from public.hr_requests where founder_only'), '10', 'a request about the Business Head is the Founder''s to read, not theirs');

select * from finish();
rollback;
