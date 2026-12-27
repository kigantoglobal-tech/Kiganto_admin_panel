-- P2-T10: create and edit a brand, archive contacts and links, brand_changes (20261225100000_06b_brand_edit).
-- People (seed): 01 founder, 02 business_head, 03 digital_marketing_head, 04 operations_head, 05 sales_head,
-- 06 sales_exec, 07 sales_ops, 08 account_manager, 09 team_lead, 10 employee, 11 hr, 12 talent, 13 finance,
-- 14 portal_admin. Added here: 16 another Account Manager, 17 one who has left.
begin;
select plan(296);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.c(n int) returns uuid language sql immutable as $$
  select ('c2000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function pg_temp.role_of(n int) returns text language sql stable as $$
  select role::text from public.people where id = pg_temp.p(n);
$$;
create function pg_temp.name_of(n int) returns text language sql stable as $$
  select coalesce(nullif(display_name, ''), full_name) from public.people where id = pg_temp.p(n);
$$;
-- One statement as that person: 'ok <rows>', or the SQLSTATE and message.
create function pg_temp.act(n int, q text) returns text language plpgsql as $$
declare
  res text;
  k bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
    get diagnostics k = row_count;
    res := 'done ' || k;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
-- The same, undone afterwards: for trying one write as many people.
create function pg_temp.try(n int, q text) returns text language plpgsql as $$
declare
  res text;
begin
  begin
    res := pg_temp.act(n, q);
    raise exception using errcode = 'P0T10';
  exception when sqlstate 'P0T10' then null;
  end;
  return res;
end $$;
-- One value read as that person.
create function pg_temp.look(n int, q text) returns text language plpgsql as $$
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

insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
select pg_temp.p(x.n), x.email, x.full_name, 'account_manager', u.id, 'active'
from (values (16, 't10.am@kigantoglobal.test', 'T10 Other AM'), (17, 't10.left@kigantoglobal.test', 'T10 Left AM')) x(n, email, full_name),
     public.business_units u
where u.code = 'management';
update public.people set employment_status = 'exited' where id = pg_temp.p(17);
update public.people set auth_user_id = id where id = pg_temp.p(16);

-- ================================================================ who creates a brand (all 14 roles)
create function pg_temp.add_brand(p_name text, p_am int default 8, p_slug text default '') returns text language sql as $$
  select format('insert into public.brands (name, slug, account_manager_id, kind, health, notes, client_since) values (%L, %L, %L, ''client'', null, ''Read me'', ''2026-01-05'')',
                p_name, p_slug, pg_temp.p(p_am));
$$;
select is(split_part(pg_temp.try(n, pg_temp.add_brand('T10 Roles')), ':', 1),
          case when n in (1, 2, 5) then 'done 1' else '42501' end, 'create a brand as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is((select count(*)::int from public.brands where name = 'T10 Roles'), 0, 'the tries are undone');
-- Who may not add a brand gets one answer, whether the name (or the address) exists or not (review L-1).
select is(pg_temp.try(n, format('insert into public.brands (name, slug) values (%L, %L)', x.name, x.slug)),
          '42501: new row violates row-level security policy for table "brands"',
          pg_temp.role_of(n) || ' does not learn whether ' || x.what || ' exists')
from generate_series(1, 14) n,
     (select name, '' as slug, 'a name' as what from public.brands where slug = 'demo-foods'
      union all select 'T10 No such brand', '', 'a free name'
      union all select 'T10 No such brand', 'demo-foods', 'an address') x
where n not in (1, 2, 5);

-- ================================================================ the rules of a new brand
select is(pg_temp.act(5, pg_temp.add_brand(E' ​Café Ménage & Söhne''s (Pune) ')), 'done 1', 'a brand with accents, blanks and signs');
select results_eq($$select name, slug, status::text, health::text, health_updated_at, created_by from public.brands where slug like 'cafe-%'$$,
  $$values ('Café Ménage & Söhne''s (Pune)', 'cafe-menage-sohnes-pune', 'onboarding', null::text, null::timestamptz, 'a0000000-0000-4000-8000-000000000005'::uuid)$$,
  'the name is trimmed, the address is made from it, it starts in onboarding and nobody has reviewed its health');
select is(pg_temp.act(1, pg_temp.add_brand('CAFÉ MÉNAGE & Söhne''s (Pune)')), '22023: There is already a brand with this name',
  'a second brand with the same name is refused');
select is(pg_temp.try(1, pg_temp.add_brand(E'Cafe\u0301 M\u200ce\u0301nage  &\u00a0So\u0308hne''s (Pune)')), '22023: There is already a brand with this name',
  'nor with other blanks, accents written in two parts, or an invisible character inside');
select is(pg_temp.act(1, pg_temp.add_brand('Cafe Menage: Sohnes, Pune')), 'done 1', 'another name may give the same address');
select is(pg_temp.act(1, pg_temp.add_brand('Cafe Menage. Sohnes. Pune')), 'done 1', 'and once more');
select is((select string_agg(slug, ' ' order by slug) from public.brands where slug like 'cafe-%'),
  'cafe-menage-sohnes-pune cafe-menage-sohnes-pune-2 cafe-menage-sohnes-pune-3', 'so the next ones are numbered');
select is(pg_temp.act(1, pg_temp.add_brand(U&'\0915\093F\0924\093E\092C')), 'done 1', 'a name in Hindi');
select is((select slug from public.brands where name = U&'\0915\093F\0924\093E\092C'), 'brand', 'gets a plain address');
select is(pg_temp.act(1, pg_temp.add_brand(rpad('T10', 200, ' long'))), 'done 1', '200 characters');
select ok((select max(char_length(slug)) <= 60 from public.brands where name like 'T10 long%'), 'the address stays short');
select is(pg_temp.act(1, pg_temp.add_brand(rpad('T11', 201, ' long'))), '22023: Keep the name to 200 characters', '201 are too many');
select is(pg_temp.act(1, pg_temp.add_brand(E' ​⁠')), '22023: Give the brand a name', 'a name nobody can read is no name');
select throws_ok($$insert into public.brands (name, slug, account_manager_id) values ('  ', 't10-x', 'a0000000-0000-4000-8000-000000000008')$$,
  '22023', 'Give the brand a name', 'for every writer');
select is(pg_temp.act(1, pg_temp.add_brand('T10 Typed', 8, 't10-typed-address')), 'done 1', 'an import gives its own address');
select is((select slug from public.brands where name = 'T10 Typed'), 't10-typed-address', 'which is kept');
select is(pg_temp.try(1, pg_temp.add_brand('T10 Bad address', 8, x)),
          '22023: The slug may have only small letters, digits and single hyphens between them, e.g. urban-threads',
          'an address like ' || to_json(x)::text || ' is refused')
from unnest(array['Demo-Foods', 'demo-foods ', 'a/b', '../tasks', E'demo\u200bfoods', 'demo--foods', '-demo', 'demo-', E'demo\n', 'café']) x;
select throws_ok($$insert into public.brands (name, slug, account_manager_id) values ('T10 Bad address', '../tasks', 'a0000000-0000-4000-8000-000000000008')$$,
  '22023', null, 'for every writer');
select is((select count(*)::int from public.audit_log where table_name = 'brands' and action = 'insert' and after ->> 'name' = 'T10 Typed'
             and actor_id = pg_temp.p(1)), 1, 'the audit log has who added it');

-- ================================================================ who can be the Account Manager
select matches(pg_temp.try(5, pg_temp.add_brand('T10 Wrong', 9)), '^42501.*names only an Account Manager', 'a Team Lead cannot be the Account Manager');
select is(pg_temp.try(5, pg_temp.add_brand('T10 Wrong', 17)), '22023: The Account Manager has left. Choose someone who works here',
  'nor someone who has left');
select throws_ok($$insert into public.brands (name, slug, account_manager_id) values ('T10 Wrong', '', 'a0000000-0000-4000-8000-000000000017')$$,
  '22023', null, 'whoever writes');

-- Access ends with the last working day, before anyone marks the person exited (review L-8).
update public.people set exit_on = work.local_date(now()) - 1 where id = pg_temp.p(16);
select is(pg_temp.try(5, pg_temp.add_brand('T10 Wrong', 16)), '22023: The Account Manager has left. Choose someone who works here',
  'nor someone whose last working day has passed');
update public.people set exit_on = work.local_date(now()) where id = pg_temp.p(16);
select is(pg_temp.try(5, pg_temp.add_brand('T10 Wrong', 16)), 'done 1', 'on their last working day they still can');
update public.people set exit_on = null where id = pg_temp.p(16);

-- ================================================================ editing
insert into public.brands (id, slug, name, kind, status, account_manager_id, health, notes)
values (pg_temp.c(1), 't10-brand', 'T10 Brand', 'client', 'active', pg_temp.p(8), 'green', 'Old notes'),
       (pg_temp.c(2), 't10-other', 'T10 Other', 'client', 'active', pg_temp.p(16), 'green', null);
create function pg_temp.edit(q text) returns text language sql as $$
  select 'update public.brands set ' || q || ' where id = ''c2000000-0000-4000-8000-000000000001''';
$$;
select is(split_part(pg_temp.try(n, pg_temp.edit('name = ''T10 New name'', notes = ''New'', client_since = ''2026-02-01''')), ':', 1),
          case when n in (1, 2, 5, 8) then 'done 1' when n = 13 then '42501' else 'done 0' end,
          'edit name, notes and date as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(split_part(pg_temp.try(n, pg_temp.edit('account_manager_id = ''' || pg_temp.p(16) || '''')), ':', 1),
          case when n in (1, 2, 5) then 'done 1' when n in (8, 13) then '42501' else 'done 0' end,
          'set the Account Manager as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.act(16, pg_temp.edit('name = ''Mine''')), 'done 0', 'an Account Manager cannot edit a brand they do not manage');
select is(pg_temp.try(5, pg_temp.edit('account_manager_id = ''' || pg_temp.p(17) || '''')),
  '22023: The Account Manager has left. Choose someone who works here', 'a brand is not handed to someone who has left');
select is(pg_temp.act(5, pg_temp.edit('name = E'' T10 Renamed ''')), 'done 1', 'a new name');
select results_eq('select name, slug from public.brands where id = ''c2000000-0000-4000-8000-000000000001''',
  $$values ('T10 Renamed', 't10-brand')$$, 'keeps the address, so old links still open the brand');
select is(pg_temp.try(n, pg_temp.edit('name = E''t10  \u2060OTHER''')), '22023: There is already a brand with this name',
          'a brand does not take the name of another as ' || pg_temp.role_of(n)) from unnest(array[1, 2, 5, 8]) n;
select throws_ok(pg_temp.edit('name = ''T10 Other'''), '22023', null, 'whoever writes');
select is(pg_temp.try(5, pg_temp.edit('name = ''T10  RENAMED''')), 'done 1', 'its own name may be written another way');
select matches(pg_temp.try(n, pg_temp.edit('slug = ''elsewhere''')), '^42501: A brand keeps its address', 'no new address as ' || pg_temp.role_of(n))
from unnest(array[1, 2, 5, 8]) n;
select is(pg_temp.try(5, pg_temp.edit('name = E''\n''')), '22023: Give the brand a name', 'a name cannot be blanked');
update public.people set employment_status = 'exited' where id = pg_temp.p(16);
select is(pg_temp.act(5, $$update public.brands set notes = 'After they left' where slug = 't10-other'$$), 'done 1',
  'a brand whose Account Manager has left can still be edited');
update public.people set employment_status = 'active' where id = pg_temp.p(16);

-- ================================================================ N-2: invisible reasons
create function pg_temp.review(h text, r text) returns text language sql as $$
  select pg_temp.act(8, format('select public.set_brand_health(%L, %L, %L)', pg_temp.c(1), h, r));
$$;
select is((select string_agg(distinct pg_temp.review('red', chr(u) || ' ' || chr(u)), ' | ')
           from unnest(array[173, 847, 1564, 4447, 6158, 8203, 8204, 8205, 8206, 8238, 8288, 8289, 10240, 12644, 65024, 65279, 65440, 65529, 917536]) u),
  '22023: Say why the brand is amber or red', 'invisible characters are not a reason');
select matches(pg_temp.act(8, pg_temp.edit('health = ''red'', health_reason = E''‍⠀''')), '^23514.*brands_health_reason_given',
  'nor in a plain update');
select is(pg_temp.review('red', E'⁠Client‍ leaves­'), 'done 1', 'words are');
select is((select health_reason from public.brands where id = pg_temp.c(1)), E'Client‍ leaves', 'kept without the invisible ends');
select is(pg_temp.review('amber', E'⠀Client‍ leaves‌'), '22023: A new colour needs a new reason', 'and those do not make a reason new');

-- ================================================================ the review form: only over the review that was shown
update public.brands set health = 'green', health_updated_at = '2026-01-01 10:00+00' where id = pg_temp.c(2);
create function pg_temp.review_seen(p_seen text, p_health text default 'amber') returns text language sql as $$
  select format('select public.review_brand_health(%L, %L, ''Late'', %L)', pg_temp.c(2), p_health, p_seen);
$$;
select is(pg_temp.try(16, pg_temp.review_seen('2026-01-01 10:00+00')), 'done 1', 'the review that was shown is replaced');
select is(pg_temp.try(16, pg_temp.review_seen(x)), '22023: The health was reviewed after this page was opened', 'a newer one is not (' || coalesce(x, 'never reviewed') || ')')
from unnest(array['2025-12-25 10:00+00', null]) x;
select is(split_part(pg_temp.try(n, pg_temp.review_seen(x)), ':', 1), case when n in (1, 2, 5) then case when x is null then '22023' else 'done 1' end else '42501' end,
          'review_brand_health, ' || case when x is null then 'old' else 'current' end || ', as ' || pg_temp.role_of(n))
from generate_series(1, 14) n, unnest(array['2026-01-01 10:00+00', null]) x;
select is(pg_temp.look(16, pg_temp.review_seen('2026-01-01 10:00+00')), now()::text, 'it answers with the new time of review');

-- ================================================================ N-1: a last day that has passed
create function pg_temp.day(d int) returns date language sql stable as $$ select work.local_date(now()) + d; $$;
insert into public.brand_members (id, brand_id, person_id, role_on_brand, from_date, to_date)
values (pg_temp.c(11), pg_temp.c(1), pg_temp.p(10), 'executor', pg_temp.day(-60), pg_temp.day(-30)),
       (pg_temp.c(12), pg_temp.c(1), pg_temp.p(9), 'team_lead', pg_temp.day(-60), pg_temp.day(0));
create function pg_temp.last_day(p_row int, d text) returns text language sql as $$
  select format('update public.brand_members set to_date = %s where id = %L', d, pg_temp.c(p_row));
$$;
select is(pg_temp.try(n, pg_temp.last_day(11, 'work.local_date(now()) + ' || d)),
  '22023: A last day that has passed can only be moved to another day before today. Add the person again instead',
  'a passed last day is not moved to ' || case d when 0 then 'today' else 'tomorrow' end || ' as ' || pg_temp.role_of(n))
from unnest(array[1, 2, 5, 8]) n, unnest(array[0, 1]) d;
select matches(pg_temp.try(8, pg_temp.last_day(11, 'null')), '^22023: A last day that has passed', 'nor removed');
select is(pg_temp.try(8, pg_temp.last_day(11, 'work.local_date(now()) - 1')), 'done 1', 'yesterday is fine');
select is(pg_temp.act(8, pg_temp.last_day(11, 'work.local_date(now()) - 31')), 'done 1', 'so is an earlier day');
savepoint repair;
select lives_ok(pg_temp.last_day(11, 'null'), 'a repair by the owner is not bound by it');
rollback to savepoint repair;
select is(pg_temp.try(8, pg_temp.last_day(12, 'work.local_date(now()) + 5')), 'done 1', 'a last day of today has not passed: it may move on');
select is(pg_temp.act(8, format($$insert into public.brand_members (brand_id, person_id, role_on_brand, from_date) values (%L, %L, 'executor', work.local_date(now()))$$,
  pg_temp.c(1), pg_temp.p(10))), 'done 1', 'someone who returns is added again');

-- ================================================================ archive a contact
insert into public.brand_contacts (id, brand_id, name, email, phone, is_primary) values
  (pg_temp.c(21), pg_temp.c(1), 'T10 First', 'first@t10.example', '+91-00000-10001', true),
  (pg_temp.c(22), pg_temp.c(1), 'T10 Second', 'second@t10.example', null, false),
  (pg_temp.c(23), pg_temp.c(1), 'T10 Third', null, null, null),
  (pg_temp.c(24), pg_temp.c(2), 'T10 Elsewhere', null, null, true);
create function pg_temp.archive(p_row int, p_archived boolean default true, p_next int default null, p_none boolean default false)
  returns text language sql as $$
  select format('select public.set_brand_contact_archived(%L, %L, %L, %L)', pg_temp.c(p_row), p_archived, pg_temp.c(p_next), p_none);
$$;
create function pg_temp.contact(p_row int) returns text language sql stable as $$
  select concat_ws(' ', case when archived_at is null then 'active' else 'archived' end, case when is_primary then 'primary' end)
  from public.brand_contacts where id = pg_temp.c(p_row);
$$;
select is(pg_temp.try(n, pg_temp.archive(22)), case when n in (1, 2, 5, 8) then 'done 1' else '42501: You cannot change this contact' end,
  'archive a contact as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.try(16, pg_temp.archive(22)), '42501: You cannot change this contact', 'nor another Account Manager');
select is(pg_temp.try(8, pg_temp.archive(99)), '42501: You cannot change this contact', 'an unknown contact gives the same answer');
select is(pg_temp.act(8, pg_temp.archive(21)), '22023: Choose who becomes the day-to-day contact', 'the day-to-day contact needs a successor');
select is(pg_temp.try(1, pg_temp.archive(21, true, x)), '22023: Choose who becomes the day-to-day contact',
  'who is another contact of this brand (' || x || ')') from unnest(array[21, 24, 99]) x;
select is(pg_temp.act(8, pg_temp.archive(23)), 'done 1', 'another contact is archived at once');
select is(pg_temp.try(8, pg_temp.archive(21, true, 23)), '22023: Choose who becomes the day-to-day contact', 'an archived contact cannot take over');
select is(pg_temp.act(8, pg_temp.archive(21, true, 22)), 'done 1', 'with a successor the day-to-day contact is archived');
select is(pg_temp.contact(21) || ', ' || pg_temp.contact(22) || ', ' || pg_temp.contact(24), 'archived, active primary, active primary',
  'and the successor has the mark; the other brand is untouched');
select results_eq('select archived_at, archived_by from public.brand_contacts where id = ''c2000000-0000-4000-8000-000000000021''',
  $$values (now(), 'a0000000-0000-4000-8000-000000000008'::uuid)$$, 'when and by whom is kept');
select is(pg_temp.act(8, pg_temp.archive(22)), '22023: This is the only contact. Confirm that the brand will have none',
  'the last contact is not archived without a word');
select is(pg_temp.act(8, pg_temp.archive(22, true, null, true)), 'done 1', 'once confirmed it is');
select is(pg_temp.contact(22), 'archived primary', 'and keeps its mark');
select is(pg_temp.act(8, pg_temp.archive(22, true)), 'done 1', 'archiving it twice changes nothing');
select is(pg_temp.act(8, pg_temp.archive(22, false)), 'done 1', 'brought back');
select is(pg_temp.contact(22), 'active primary', 'it is the day-to-day contact again');
select is(pg_temp.act(8, pg_temp.archive(21, false)), 'done 1', 'the first one comes back too');
select is(pg_temp.contact(21), 'active', 'without the mark, which its successor has');
select is(pg_temp.try(8, format('select public.set_brand_contact_archived(%L, null)', pg_temp.c(21))),
  '22023: Say whether to archive the contact or bring it back', 'yes or no is needed');

-- ---------------------------------------------------------------- the same rules for a plain write
create function pg_temp.set_contact(p_row int, q text) returns text language sql as $$
  select format('update public.brand_contacts set %s where id = %L', q, pg_temp.c(p_row));
$$;
select matches(pg_temp.try(n, pg_temp.set_contact(21, 'archived_at = now()')), '^42501: Archive and bring back with',
  'archived_at is not written directly as ' || pg_temp.role_of(n)) from unnest(array[1, 2, 5, 8]) n;
select matches(pg_temp.try(8, pg_temp.set_contact(21, 'archived_by = ''' || pg_temp.p(1) || '''')), '^42501', 'nor archived_by');
select matches(pg_temp.try(8, format($$insert into public.brand_contacts (brand_id, name, archived_at) values (%L, 'X', now())$$, pg_temp.c(1))),
  '^42501', 'nor on a new contact');
select is(pg_temp.act(8, pg_temp.set_contact(22, 'is_primary = false')), '22023: Choose another day-to-day contact first',
  'the only day-to-day contact cannot just be unmarked');
select is(pg_temp.act(8, pg_temp.set_contact(22, 'is_primary = null')), '22023: Choose another day-to-day contact first', 'or emptied');
select is(pg_temp.try(1, pg_temp.set_contact(22, 'brand_id = ''' || pg_temp.c(2) || '''')), '22023: Choose another day-to-day contact first',
  'or moved to another brand');
select throws_ok(pg_temp.set_contact(22, 'is_primary = false'), '22023', null, 'whoever writes');
select is(pg_temp.act(8, 'update public.brand_contacts set is_primary = (name = ''T10 First'') where brand_id = ''c2000000-0000-4000-8000-000000000001'' and archived_at is null'),
  'done 2', 'handing the mark over in one statement is fine');
select is(pg_temp.act(8, pg_temp.set_contact(23, 'name = ''Changed''')), '22023: This is archived. Bring it back before you change it',
  'an archived contact is not edited');
select is(pg_temp.look(8, $$select string_agg(name, ', ' order by name) from public.brand_contacts_public
  where brand_id = 'c2000000-0000-4000-8000-000000000001' and archived_at is null$$), 'T10 First, T10 Second', 'the list without archived ones');

-- ================================================================ archive a link
insert into public.brand_links (id, brand_id, kind, label, url) values
  (pg_temp.c(31), pg_temp.c(1), 'drive_folder', 'T10 creatives', 'https://drive.example/t10'),
  (pg_temp.c(32), pg_temp.c(1), 'google_ads', null, 'https://ads.example/t10');
create function pg_temp.archive_link(p_row int, p_archived boolean default true) returns text language sql as $$
  select format('select public.set_brand_link_archived(%L, %L)', pg_temp.c(p_row), p_archived);
$$;
select is(pg_temp.try(n, pg_temp.archive_link(31)), case when n in (1, 2, 5, 8) then 'done 1' else '42501: You cannot change this link' end,
  'archive a link as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.act(8, pg_temp.archive_link(31)), 'done 1', 'a link is archived');
select results_eq('select archived_at, archived_by from public.brand_links where id = ''c2000000-0000-4000-8000-000000000031''',
  $$values (now(), 'a0000000-0000-4000-8000-000000000008'::uuid)$$, 'when and by whom is kept');
select is(pg_temp.act(8, 'update public.brand_links set url = ''https://x.example'' where id = ''c2000000-0000-4000-8000-000000000031'''),
  '22023: This is archived. Bring it back before you change it', 'an archived link is not edited');
select matches(pg_temp.act(8, 'update public.brand_links set archived_at = null where id = ''c2000000-0000-4000-8000-000000000031'''),
  '^42501', 'nor brought back by a plain update');
select is(pg_temp.act(8, pg_temp.archive_link(32)), 'done 1', 'a second one');
select is(pg_temp.act(8, pg_temp.archive_link(32, false)), 'done 1', 'is brought back');
select is_empty($$select tablename || ' ' || policyname from pg_policies where cmd = 'DELETE' and tablename in ('brands', 'brand_contacts', 'brand_links')$$,
  'nothing here can be deleted (G-02)');

-- ================================================================ brand_changes
select is(pg_temp.act(5, pg_temp.edit('account_manager_id = ''' || pg_temp.p(16) || '''')), 'done 1', 'the brand gets another Account Manager');
select is(pg_temp.act(5, pg_temp.edit('account_manager_id = ''' || pg_temp.p(8) || '''')), 'done 1', 'and the first one back');
create function pg_temp.changes(n int, p_select text, p_where text default 'true') returns text language sql as $$
  select pg_temp.look(n, format('select %s from public.brand_changes(%L) where %s', p_select, pg_temp.c(1), p_where));
$$;
select is(pg_temp.changes(8, 'count(*)', 'what = ''contact_archived'''), '3', 'each time a contact was archived is one event');
select is(pg_temp.changes(8, 'string_agg(new_value, '', '')', 'what = ''contact_archived'' and still_archived'), 'T10 Third',
  'and the one still archived is told apart');
select is(pg_temp.changes(8, 'concat_ws(''/'', what, who, old_value, new_value, detail)', 'what = ''health'''),
  'health/' || pg_temp.name_of(8) || E'/green/red/Client‍ leaves', 'a health change has who, from, to and the reason');
select is(pg_temp.changes(8, 'string_agg(concat_ws(''/'', who, old_value, new_value), ''; '')', 'what = ''account_manager'''),
  concat_ws('/', pg_temp.name_of(5), 'T10 Other AM', pg_temp.name_of(8)) || '; ' || concat_ws('/', pg_temp.name_of(5), pg_temp.name_of(8), 'T10 Other AM'),
  'a change of Account Manager has who and both names, newest first');
select is(pg_temp.changes(8, 'concat_ws(''/'', old_value, new_value, detail, record_id)', 'what = ''link_archived'' and still_archived'),
  'drive_folder/T10 creatives/https://drive.example/t10/' || pg_temp.c(31), 'an archived link keeps its name and address');
select is(pg_temp.changes(8, 'string_agg(distinct what, '' '' order by what)'),
  'account_manager contact_archived contact_restored health link_archived link_restored', 'the six kinds and no other');
select doesnt_match(pg_temp.changes(8, 'string_agg(to_jsonb(brand_changes)::text, '' '')'), 't10\.example.*@|@t10|10001|masked', 'no email or phone of a contact');
select doesnt_match(pg_temp.changes(8, 'string_agg(to_jsonb(brand_changes)::text, '' '')'), 'After they left|New notes|T10 Renamed', 'nor any other change of the brand');
select is(pg_temp.look(8, 'select count(*) from public.brand_changes(''c2000000-0000-4000-8000-000000000001'', 2)'), '2', 'as many as asked for');

select is(pg_temp.act(1, pg_temp.archive(24, true, null, true)), 'done 1', 'a contact of the other brand is archived');
select is(pg_temp.changes(1, 'count(*)', 'new_value = ''T10 Elsewhere'''), '0', 'and is not in this brand''s changes');
select is(pg_temp.look(1, 'select string_agg(what || '' '' || new_value, '', '') from public.brand_changes(''c2000000-0000-4000-8000-000000000002'') where what <> ''health'''),
  'contact_archived T10 Elsewhere', 'only in its own');

-- Who reads it: exactly who can open the brand. 09 (until today) and 10 are members of it; the audit log stays closed.
select is(split_part(pg_temp.changes(n, 'count(*) > 0'), ':', 1),
          case when n in (1, 2, 5, 7, 8, 9, 10, 13) then 'true' else '42501' end, 'brand_changes as ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.changes(n, 'count(*)') !~ '^42501',
          pg_temp.look(n, 'select public.can_see_brand(''c2000000-0000-4000-8000-000000000001'')') = 'true', 'the same as can_see_brand: ' || pg_temp.role_of(n))
from generate_series(1, 14) n;
select is(pg_temp.look(10, 'select count(*) from public.brand_changes(''c2000000-0000-4000-8000-000000000002'')'), '42501: You cannot open this brand',
  'not for another brand');
select is(pg_temp.look(10, 'select count(*) from public.brand_changes(''c2000000-0000-4000-8000-00000000dead'')'), '42501: You cannot open this brand',
  'an unknown brand gives the same answer');
select is(pg_temp.look(n, 'select count(*) from public.audit_log where table_name in (''brands'', ''brand_contacts'', ''brand_links'')'), '0',
  'the audit log itself stays closed to ' || pg_temp.role_of(n)) from unnest(array[4, 5, 8, 9, 10, 14]) n;  -- P2-T11: the Business Head reads it

-- ================================================================ structure
select is(array(select f from unnest(array['public.set_brand_contact_archived(uuid,boolean,uuid,boolean)',
                  'public.set_brand_link_archived(uuid,boolean)', 'public.brand_changes(uuid,integer)',
                  'public.review_brand_health(uuid,public.health,text,timestamptz)', 'private.brand_name_key(text)',
                  'private.refuse_taken_brand_name(text,uuid)', 'private.new_brand_slug(text)', 'private.can_hold_brand(uuid)', 'private.visible_text(text)']) f
                where has_function_privilege('anon', f, 'execute')), '{}'::text[], 'a signed-out caller runs none of the functions');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename in ('brands', 'brand_contacts', 'brand_links', 'brand_members')),
  12, 'select, insert and update on each of the four tables, and no other policy');

select * from finish();
rollback;
