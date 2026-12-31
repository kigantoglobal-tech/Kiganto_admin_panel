-- P4-T12 round 2: a task made from an alert is read by nobody who cannot read the alert (review M-1). Every record type
-- an alert can be on is either open and compared here, reader by reader, or refused.
begin;
select plan(17);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

-- People by role (seed): 01 founder, 02 bh, 03 dmh, 04 oh, 05 hos, 06 exec, 07 ops, 08 am of brand 1, 09 tl and 10 emp
-- (social media, brand 1), 11 hr, 12 talent, 13 fin, 14 admin.
create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.dept(c text) returns uuid language sql stable as $$
  select id from public.departments where code = c;
$$;
create function pg_temp.val(p uuid, q text) returns text language plpgsql as $$
declare
  res text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q into res;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

-- One record of each open type, on brand 1 or, where the type can, on none.
create function pg_temp.r(n int) returns uuid language sql immutable as $$
  select ('73d00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.b1() returns uuid language sql immutable as $$ select 'b0000000-0000-4000-8000-000000000001'::uuid $$;
-- With a live line of the Agency: the Operations Head, who reads every task of its departments (Q-35), reads the brand too.
insert into public.contracts (id, brand_id, pricing_model, status, start_on) values (pg_temp.r(20), pg_temp.b1(), 'retainer', 'active', '2026-01-01');
insert into public.contract_services (contract_id, service_id) select pg_temp.r(20), id from public.services where code = 'social_media';
insert into public.projects (id, code, unit_id, department_id, name, kind, owner_id, brand_id)
select pg_temp.r(n), 'KP-73' || n, d.unit_id, d.id, 'Fixture', (enum_range(null::public.project_kind))[1], pg_temp.p(9), b
from public.departments d, (values (1, pg_temp.b1()), (2, null::uuid)) v (n, b) where d.code = 'social_media';
insert into public.tasks (id, key, title, department_id, assigned_by, assignee_id, status, due_at, effort, brand_id, project_id)
values (pg_temp.r(3), 'KG-7303', 'Fixture', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), 'in_progress', now(), 's', pg_temp.b1(), null),
       (pg_temp.r(4), 'KG-7304', 'Fixture', pg_temp.dept('social_media'), pg_temp.p(9), pg_temp.p(10), 'in_progress', now(), 's', null, pg_temp.r(2));
insert into public.blockers (id, impact, raised_by, task_id, brand_id)
values (pg_temp.r(5), 'Fixture', pg_temp.p(10), pg_temp.r(3), pg_temp.b1()), (pg_temp.r(6), 'Fixture', pg_temp.p(10), pg_temp.r(4), null);
insert into public.client_issues (id, brand_id, raised_on, summary, severity, owner_id, department_id)
values (pg_temp.r(7), pg_temp.b1(), now(), 'Fixture', 'high', pg_temp.p(8), null);
insert into public.sows (id, brand_id, version, status, start_on, end_on, signed_on)
values (pg_temp.r(8), pg_temp.b1(), 73, 'draft', current_date, current_date + 90, null);
insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, owner_department_id)
select pg_temp.r(9), pg_temp.r(8), (select id from public.services order by code limit 1), 'Fixture', 4, pg_temp.dept('social_media');
insert into public.monthly_deliverables (id, brand_id, sow_item_id, month, planned_qty)
values (pg_temp.r(10), pg_temp.b1(), pg_temp.r(9), date_trunc('month', now())::date, 4);
insert into public.studio_items (id, brand_id, type, title, owner_id, due_on)
values (pg_temp.r(11), pg_temp.b1(), 'design', 'Fixture', pg_temp.p(9), current_date);
insert into public.social_accounts (id, brand_id, platform, handle)
values (pg_temp.r(12), pg_temp.b1(), (enum_range(null::public.social_platform))[1], 'fixture73');
insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id)
values (pg_temp.r(13), pg_temp.b1(), (enum_range(null::public.content_format))[1], 'Fixture', now(), pg_temp.p(10));
insert into public.ad_accounts (id, brand_id, platform, external_id, name, owner_id)
values (pg_temp.r(14), pg_temp.b1(), 'meta', '73730014', 'Fixture', pg_temp.p(9));
insert into public.ad_creatives (id, ad_account_id, external_ad_id) values (pg_temp.r(15), pg_temp.r(14), '7373');

create temp table rec (typ text, id uuid, dept text, brand uuid) on commit drop;
insert into rec values
  ('project', pg_temp.r(1), 'social_media', pg_temp.b1()), ('project', pg_temp.r(2), 'social_media', null),
  ('task', pg_temp.r(3), 'social_media', pg_temp.b1()), ('task', pg_temp.r(4), 'social_media', null),
  ('blocker', pg_temp.r(5), 'social_media', pg_temp.b1()), ('blocker', pg_temp.r(6), 'social_media', null),
  ('client_issue', pg_temp.r(7), null, pg_temp.b1()), ('client_issue', pg_temp.r(7), 'social_media', pg_temp.b1()),
  ('monthly_deliverable', pg_temp.r(10), 'social_media', pg_temp.b1()), ('studio_item', pg_temp.r(11), 'studio', pg_temp.b1()),
  ('social_account', pg_temp.r(12), 'social_media', pg_temp.b1()), ('content_item', pg_temp.r(13), 'social_media', pg_temp.b1()),
  ('ad_account', pg_temp.r(14), 'performance_ads', pg_temp.b1()), ('ad_creative', pg_temp.r(15), 'performance_ads', pg_temp.b1()),
  ('brand', pg_temp.b1(), null, pg_temp.b1());

create function pg_temp.raise(typ text, rec uuid, own int, dept uuid, brand uuid) returns uuid language sql as $$
  insert into public.alerts (rule_code, dedupe_key, record_type, record_id, owner_id, rule_owner_id, department_id, brand_id,
                             severity, title, detail, link_path, first_seen_at, last_seen_at)
  values ('task_overdue', 't13:' || gen_random_uuid(), typ, rec, pg_temp.p(own), pg_temp.p(own), dept, brand, 'medium',
          'Fixture alert', 'Detail', '/', now(), now()) returning id;
$$;

-- ---------------------------------------------------------------- the open types, reader by reader
-- As each owner (the Employee, the Team Lead, the Account Manager) and each maker who may act: the task is made for
-- everyone the window offers, and whoever reads it reads the alert.
create temp table made (typ text, own int, maker int, answer text, extra text) on commit drop;
create function pg_temp.compare() returns void language plpgsql as $$
declare
  x record;
  own int;
  maker int;
  a uuid;
  t text;
  offered text;
  who uuid;
  res text;
  extra text;
begin
  for x in select * from rec loop
    foreach own in array array[10, 9, 8] loop
      foreach maker in array array[1, 2, 3, 8, 9, 10] loop
        a := pg_temp.raise(x.typ, x.id, own, pg_temp.dept(x.dept), x.brand);
        offered := pg_temp.val(pg_temp.p(maker), format('select public.alert_window(%L) ->> ''task_for''', a));
        for who in select (o ->> 'id')::uuid from jsonb_array_elements(coalesce(offered, '[]')::jsonb) o loop
          begin
            t := pg_temp.val(pg_temp.p(maker), format('select task_id::text from public.alert_make_task(%L, ''Fixture'', null, %L)', a, who));
            if t ~ '^[0-9a-f-]{36}$' then
              select string_agg(n::text, ',' order by n) into extra from generate_series(1, 14) n
              where pg_temp.val(pg_temp.p(n), format('select count(*)::text from public.tasks where id = %L', t)) = '1'
                and pg_temp.val(pg_temp.p(n), format('select count(*)::text from public.alerts where id = %L', a)) = '0';
              res := 'ok ' || coalesce(extra, '-');
            else
              res := t || ' -';
            end if;
            raise exception using errcode = 'XT003', message = res;
          exception when sqlstate 'XT003' then
            insert into made values (x.typ, own, maker, regexp_replace(sqlerrm, ' [^ ]+$', ''), substring(sqlerrm from '[^ ]+$'));
          end;
        end loop;
      end loop;
    end loop;
  end loop;
end $$;
select pg_temp.compare();
select is((select string_agg(distinct typ || ' own ' || own || ' maker ' || maker || ' read also by ' || extra, E'\n') from made where extra <> '-'),
          null, 'nobody reads the task who cannot read the alert');
select is((select string_agg(distinct typ || ' own ' || own || ' maker ' || maker || ': ' || answer, E'\n') from made where answer <> 'ok'),
          null, 'and every task the window offers is made');
select is((select array_agg(distinct typ order by typ) from made), alerts.task_types(), 'each open type was compared');
select ok((select min(c) >= 5 from (select count(*) c from made group by typ) z), 'for several owners and makers each');

-- Without a live line of a unit the task would be read by an Operations Head who cannot read the brand: refused, in words.
create temp table bare on commit drop as select pg_temp.raise('brand', pg_temp.b1(), 9, pg_temp.dept('social_media'), pg_temp.b1()) as id;
update public.contracts set status = 'ended' where id = pg_temp.r(20);
select is(pg_temp.val(pg_temp.p(9), format('select task_id::text from public.alert_make_task(%L, ''x'')', (select id from bare))),
          '42501: People who cannot read this alert would read the task. Give it to someone else, or file it by hand', 'a brand no unit works for yet: no task from its alert');
update public.contracts set status = 'active' where id = pg_temp.r(20);

-- ---------------------------------------------------------------- every other type is closed
-- The types come from the content check itself, so a type added there is closed until someone adds it to the list and
-- to this file.
create temp table closed on commit drop as
  select distinct m[1] as typ from pg_proc p, regexp_matches(p.prosrc, 'when ''([a-z_]+)'' then', 'g') m
  where p.oid = 'private.can_read_record_content(text, uuid)'::regprocedure and m[1] <> all (alerts.task_types())
  union select unnest('{thread,department,kpi,a_new_type}'::text[]);
select ok((select count(*) > 40 from closed), 'the other types are found');
create temp table shut on commit drop as
  select c.typ, pg_temp.raise(c.typ, gen_random_uuid(), 9, pg_temp.dept('social_media'), pg_temp.b1()) as id from closed c;
select is((select string_agg(typ, ',') from shut
           where pg_temp.val(pg_temp.p(9), format('select (w ->> ''no_task'') || (w ->> ''task_for'') || (w #>> ''{may,make_task}'') from public.alert_window(%L) w', id)) <> 'true[]false'),
          null, 'the window offers no task and says that there is none');
select is((select string_agg(distinct pg_temp.val(pg_temp.p(9), format('select task_id::text from public.alert_make_task(%L, ''x'')', id)), ',') from shut),
          '42501: This alert makes no task: more people read a task than may read what it is about', 'and a direct call is refused, for each of them');
select is((select count(*)::int from public.tasks where source = 'alert' and title in ('x', 'Fixture')), 0, 'nothing was left behind');
select is(pg_temp.val(pg_temp.p(1), format('select public.alert_window(%L) ->> ''no_task''', (select id from shut limit 1))), 'true',
          'the Founder, who files tasks since P2-T11, is told so too');
select is(pg_temp.val(pg_temp.p(6), format('select (w #>> ''{may,act}'') || '' '' || (w ->> ''no_task'') from public.alert_window(%L) w', pg_temp.raise('thread', gen_random_uuid(), 6, null, null))), 'true false',
          'someone who may act and files no tasks is not told about it');

-- ---------------------------------------------------------------- the last look, whatever the list says
-- The Account Manager covers for the Employee and may open the task the alert is about (as its reviewer). A task they
-- make for themself is read by their own manager, who reads neither.
update public.tasks set reviewer_id = pg_temp.p(8) where id = pg_temp.r(4);
insert into public.delegations (from_person_id, to_person_id, starts_on, ends_on, covers)
values (pg_temp.p(10), pg_temp.p(8), current_date - 1, current_date + 1, '{alerts}');
create temp table odd on commit drop as select pg_temp.raise('task', pg_temp.r(4), 10, pg_temp.dept('social_media'), null) as id;
select is(pg_temp.val((select manager_id from public.people where id = pg_temp.p(8)), format('select count(*)::text from public.alerts where id = %L', (select id from odd))), '0', 'the manager of whoever covers does not read this alert');
select is(pg_temp.val(pg_temp.p(8), format('select task_id::text from public.alert_make_task(%L, ''x'', null, %L)', (select id from odd), pg_temp.p(8))),
          '42501: People who cannot read this alert would read the task. Give it to someone else, or file it by hand', 'so no task is made that they would read');
select is((select count(*)::int from public.people where auth_user_id is not null and id::text ~ '^a0000000-0000-4000-8000-0000000000' ), 14,
          'the stand-in logins of that check are gone');

-- ---------------------------------------------------------------- someone who left (review L-3)
create temp table gone on commit drop as select pg_temp.raise('task', pg_temp.r(3), 10, pg_temp.dept('social_media'), pg_temp.b1()) as id;
update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = pg_temp.p(10);
select is(pg_temp.val(pg_temp.p(9), format('select string_agg(right(o ->> ''id'', 2), '','') from jsonb_array_elements(public.alert_window(%L) -> ''task_for'') o', (select id from gone))),
          '09', 'a task is not offered to an owner who left');
select is(pg_temp.val(pg_temp.p(9), format('select task_id::text from public.alert_make_task(%L, ''x'')', (select id from gone))) ~ '^[0-9a-f-]{36}$', true, 'without a name');
select is((select right(t.assignee_id::text, 2) from public.tasks t join public.alerts a on a.task_id = t.id where a.id = (select id from gone)), '09', 'it goes to whoever makes it');
select * from finish();
rollback;
