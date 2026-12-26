-- P2-T11: what the Business Head and the Founder do with their rights, and what stays refused to them
-- (docs/04 §3 note 15). 03_full_rights_matrix goes through every table; here are the rules behind it: the money and
-- freeze rules bind them too, their own work is theirs to approve, their own leave and review are not, and HR's
-- private record, the audit log and the system's values stay closed. Fictional rows only (G-13), rolled back.
begin;
select plan(123);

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
  (pg_temp.f(141), pg_temp.p(2), 'T211', pg_temp.p(1), pg_temp.today() + 9), (pg_temp.f(142), pg_temp.p(9), 'T211', pg_temp.p(3), pg_temp.today() + 9);
select is(pg_temp.act(2, format('update public.performance_reviews set strengths = ''Me'' where id = %L', pg_temp.f(141))) in ('done 0') or pg_temp.act(2, format('update public.performance_reviews set strengths = ''Me'' where id = %L', pg_temp.f(141))) ~ '^42501', true,
  'nobody writes their own performance review');
select is(pg_temp.act(2, format('update public.performance_reviews set status = ''submitted'', score = 4 where id = %L', pg_temp.f(142))), 'done 1', 'the Business Head submits someone else''s in the reviewer''s place');
select is((select right(reviewer_id::text, 2) from public.performance_reviews where id = pg_temp.f(142)), '02', 'and is its reviewer from then on, so the person reads who wrote it');
select matches(pg_temp.act(1, format('update public.performance_reviews set score = 1 where id = %L', pg_temp.f(142))), '^42501: performance_reviews: after submission the score', 'the other one does not change what was submitted in that name');
select matches(pg_temp.act(n, format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, ''T211s'', %L, current_date)', pg_temp.p(n), pg_temp.p(3 - n))), '^42501',
  'neither starts a review of themselves, with the other one as reviewer: ' || pg_temp.who(n)) from generate_series(1, 2) n;

-- M-1 (review round 1): the audit log holds the whole row, so a review about the reader stays closed there until it is shared.
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, score, strengths)
select pg_temp.f(180 + n), pg_temp.p(n), 'T211-M1', pg_temp.p(3 - n), pg_temp.today() + 9, 2.5, 'T211-DRAFT-TEXT' from generate_series(1, 2) n;
create function pg_temp.log_of(p int, n int) returns text language sql as $$
  select pg_temp.val(p, format('select count(*) || '' '' || count(*) filter (where concat_ws('' '', before::text, after::text) ~ ''T211-DRAFT-TEXT'') from public.audit_log where record_id = %L', pg_temp.f(n)));
$$;
select is(pg_temp.log_of(n, 180 + n) || ' / ' || pg_temp.log_of(3 - n, 180 + n), '0 0 / 1 1', 'an unfinished review about them is not in the log of ' || pg_temp.who(n) || '; the other one reads it') from generate_series(1, 2) n;
select is(pg_temp.val(n, format('select public.can_read_audit_content(%s)', (select max(id) from public.audit_log where record_id = pg_temp.f(180 + n)))), 'false', 'nor by its number to ' || pg_temp.who(n)) from generate_series(1, 2) n;
update public.performance_reviews set status = 'submitted' where id in (pg_temp.f(181), pg_temp.f(182));
select is(pg_temp.log_of(n, 180 + n) || ' / ' || pg_temp.log_of(3 - n, 180 + n), '0 0 / 2 2', 'the step out of the draft still shows the draft, so it stays closed to ' || pg_temp.who(n)) from generate_series(1, 2) n;
update public.performance_reviews set status = 'acknowledged' where id in (pg_temp.f(181), pg_temp.f(182));
select is(pg_temp.log_of(n, 180 + n) || ' / ' || pg_temp.log_of(3 - n, 180 + n), '1 1 / 3 3', 'what comes after sharing is theirs to read: ' || pg_temp.who(n)) from generate_series(1, 2) n;
insert into public.performance_reviews (id, person_id, cycle, reviewer_id, due_on, strengths) values (pg_temp.f(183), pg_temp.p(9), 'T211-M1b', pg_temp.p(3), pg_temp.today() + 9, 'T211-DRAFT-TEXT');
update public.performance_reviews set person_id = pg_temp.p(2) where id = pg_temp.f(183);
select is(pg_temp.log_of(2, 183), '1 1', 'one that was moved to them is closed from that entry on');

-- A verdict on a record they do not open stays closed in the log too (a person's record is HR's).
insert into public.reviews (id, record_type, record_id, reviewer_id, decision, note) values (pg_temp.f(185), 'person', pg_temp.p(10), pg_temp.p(11), 'approved', 'T211-HR-NOTE');
select is(pg_temp.val(n, format('select count(*) from public.audit_log where record_id = %L', pg_temp.f(185))), '0', 'the review of a record that is HR''s is not in the log of ' || pg_temp.who(n)) from generate_series(1, 2) n;
select matches(pg_temp.act(2, format('insert into public.performance_reviews (person_id, cycle, reviewer_id, due_on) values (%L, ''T211c'', %1$L, current_date)', pg_temp.p(10))), '^42501', 'nobody is their own reviewer');

update public.performance_reviews set status = 'acknowledged' where id = pg_temp.f(142);
select matches(pg_temp.act(n, format('update public.performance_reviews set score = 1 where id = %L', pg_temp.f(142))), '^42501: performance_reviews: an acknowledged review is final', 'an acknowledged review is final for ' || pg_temp.who(n))
from generate_series(1, 2) n;

-- ==== a new joiner, and the private record ==============================================================
create function pg_temp.sheet(n int, r text) returns text language sql as $$
  select format('insert into public.joiner_setups (id, work_email, full_name, role, department_id, manager_id, joining_on, draft)
    values (%L, %L, ''T211 Joiner'', %L, %L, %L, %L, ''{"requests": []}'')', pg_temp.f(150 + n), 't211.j' || n || '@kigantoglobal.test', r, pg_temp.dept('studio'), pg_temp.p(4), pg_temp.today() + 10);
$$;
select is(pg_temp.act(2, pg_temp.sheet(1, 'team_lead')), 'done 1', 'the Business Head fills a joiner sheet');
select matches(pg_temp.act(2, format('select public.create_joiner(%L, ''{"personal_phone": "+910000000000"}'')', pg_temp.f(151))), '^42501: HR adds the private details', 'without private details');
select is(pg_temp.act(2, format('select public.create_joiner(%L, ''{}'')', pg_temp.f(151))), 'done 1', 'and creates a Team Lead at once, being the approver of one');
select is((select j.status || ' ' || p.role || ' ' || right(j.approver_id::text, 2) from public.joiner_setups j join public.people p on p.id = j.person_id where j.id = pg_temp.f(151)), 'created team_lead 02', 'the person is there, and the sheet names who created them as its approver');
select is(pg_temp.act(11, pg_temp.sheet(2, 'team_lead')) || ', ' || pg_temp.act(11, format('select public.create_joiner(%L, ''{}'')', pg_temp.f(152)))
  || ', ' || pg_temp.act(2, format('select public.decide_joiner_setup(%L, false, ''Not yet'')', pg_temp.f(152))) || ', ' || pg_temp.act(1, format('select public.create_joiner(%L, ''{}'')', pg_temp.f(152))),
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
select is(pg_temp.act(2, format('insert into public.people (id, work_email, full_name, role, unit_id, department_id, manager_id) select %L, ''t211.hr@kigantoglobal.test'', ''T211 New HR'', ''hr'', d.unit_id, d.id, %L from public.departments d where d.code = ''hr''', pg_temp.f(191), pg_temp.p(1)))
  || ' ' || pg_temp.told(1, 'T211 New HR'), 'done 1 role_changed Bharat T. made T211 New HR HR /people/' || pg_temp.f(191), 'someone added as HR');
select is(pg_temp.act(2, format('update public.people set work_email = ''t211.hr2@kigantoglobal.test'' where id = %L', pg_temp.f(191))) || ' ' || (pg_temp.told(1, 'changed the sign-in email of T211 New HR') <> '-')::text, 'done 1 true',
  'and given another email before they ever signed in');
select matches(pg_temp.act(1, format('select public.set_person_role(%L, ''portal_admin'')', pg_temp.p(12))) || ' ' || pg_temp.told(2, 'Lokesh'), '^42501: .* -$', 'a change that is refused tells nobody');
select is(pg_temp.act(1, format('select public.set_person_role(%L, ''business_head'')', pg_temp.p(7))) || ' ' || (pg_temp.told(2, 'Asha T. made Gauri T. Business Head') <> '-')::text, 'done 1 true', 'a second Business Head by the Founder, through the function');
select is(pg_temp.act(2, format('update public.people set role = ''finance'' where id = %L', pg_temp.p(6))) || ' ' || pg_temp.told(1, 'Farhan'), 'done 1 -', 'another role is no news');
select is((select string_agg(distinct table_name || ' ' || right(actor_id::text, 2), ', ') from public.audit_log
           where (table_name = 'allowed_email_domains' and after ->> 'domain' = 't211-one.test') or (table_name = 'people' and record_id = pg_temp.f(191))),
  'allowed_email_domains 02, people 02', 'and each is in the audit log with who did it');

-- ==== a task template of the whole company (Q-1, review round 1) ==========================================
update public.people set role = 'sales_ops' where id = pg_temp.p(7);
select is((select string_agg(n || '=' || left(pg_temp.act(n, format('insert into public.task_templates (name, items) values (''T211 company %s'', ''[]'')', n)), 6), ' ' order by n) from generate_series(1, 14) n),
  '1=done 1 2=done 1 3=42501: 4=42501: 5=42501: 6=42501: 7=42501: 8=42501: 9=42501: 10=42501: 11=42501: 12=42501: 13=42501: 14=42501:', 'a template without a department: the two, nobody else');
select is(pg_temp.act(1, 'update public.task_templates set name = ''T211 company, renamed'' where name = ''T211 company 2'''), 'done 1', 'and the Founder changes one');

select * from finish();
rollback;
