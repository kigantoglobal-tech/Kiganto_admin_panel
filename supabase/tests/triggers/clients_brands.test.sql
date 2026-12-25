-- P2-T01: brand health, members and links (docs/02 F7; 20261225010000_06_triggers_clients).
-- People (seed): 01 founder, 02 business_head, 03 digital_marketing_head, 04 operations_head, 05 sales_head,
-- 06 sales_exec, 07 sales_ops, 08 account_manager (manages every seeded brand), 09 team_lead, 10 employee,
-- 11 hr, 12 talent, 13 finance, 14 portal_admin.
begin;
select plan(59);
update public.people set auth_user_id = id
where id::text ~ '^a0000000-0000-4000-8000-0000000000(0[1-9]|1[0-4])$';

create function pg_temp.p(n int) returns uuid language sql immutable as $$
  select ('a0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
-- One statement as that person: 'ok', or the SQLSTATE and message.
create function pg_temp.act(p uuid, q text) returns text language plpgsql as $$
declare
  res text := 'ok';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    execute q;
  exception when others then res := sqlstate || ': ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;
create function pg_temp.review(p int, h text, r text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(p), format('select public.set_brand_health(%L, %L, %L)', 'c1000000-0000-4000-8000-000000000001', h, r));
$$;
create function pg_temp.b() returns public.brands language sql stable as $$
  select * from public.brands where id = 'c1000000-0000-4000-8000-000000000001';
$$;
-- The brand as it was: amber for 10 days, last reviewed 9 days ago.
create function pg_temp.back() returns void language sql as $$
  update public.brands set health = 'amber', health_reason = 'Late approvals', health_updated_at = now() - interval '9 days',
                           health_since = now() - interval '10 days'
  where id = 'c1000000-0000-4000-8000-000000000001';
$$;

insert into public.brands (id, slug, name, kind, status, account_manager_id, health, health_reason, health_updated_at, health_since)
values ('c1000000-0000-4000-8000-000000000001', 't01-brand', 'T01 Brand', 'client', 'active', pg_temp.p(8), 'amber',
        'Late approvals', now() - interval '9 days', now() - interval '10 days');

-- ---------------------------------------------------------------- who reviews health, per role
select is(pg_temp.review(n, 'red', 'Role check'),
          case when n in (1, 2, 5, 8) then 'ok'
               else '42501: Only the brand''s Account Manager, the Head of Sales, the Business Head and the Founder set its health' end,
          'set_brand_health as ' || (select role::text from public.people where id = pg_temp.p(n)))
from generate_series(1, 14) n;
select is(has_function_privilege('anon', 'public.set_brand_health(uuid, public.health, text)', 'execute'), false,
          'a signed-out caller cannot run set_brand_health');
insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
select pg_temp.p(16), 'other.am@kigantoglobal.test', 'Other AM', 'account_manager', u.id, 'active'
from public.business_units u where u.code = 'management';
insert into public.brands (id, slug, name, kind, status, account_manager_id)
values ('c1000000-0000-4000-8000-000000000002', 't01-other', 'T01 Other', 'client', 'active', pg_temp.p(16));
select matches(pg_temp.act(pg_temp.p(8), $$select public.set_brand_health('c1000000-0000-4000-8000-000000000002', 'green')$$),
               '^42501', 'an Account Manager cannot review a brand they do not manage');
select matches(pg_temp.act(pg_temp.p(1), $$select public.set_brand_health('c1000000-0000-4000-8000-00000000dead', 'green')$$),
               '^(42501|ok)', 'an unknown brand is no error that says so');

-- ---------------------------------------------------------------- the reason
select pg_temp.back();
select is(pg_temp.review(8, 'red', null), '22023: Say why the brand is amber or red', 'red needs a reason');
select is(pg_temp.review(8, 'amber', '   '), '22023: Say why the brand is amber or red', 'amber needs one too, and blanks are not a reason');
select is(pg_temp.review(8, null, 'x'), '22023: Choose green, amber or red', 'a colour is needed');
select is(pg_temp.review(8, 'red', repeat('x', 501)), '22023: Keep the reason to 500 characters', 'the reason is at most 500 characters');
select is((pg_temp.b()).health_reason, 'Late approvals', 'a refused review changed nothing');
select matches(pg_temp.act(pg_temp.p(8), $$update public.brands set health_reason = ' ' where slug = 't01-brand'$$),
               '^23514.*brands_health_reason_given', 'a plain update cannot blank the reason either');
select throws_ok($$insert into public.brands (slug, name, kind, status, health, account_manager_id)
                   values ('t01-x', 'X', 'client', 'active', 'red', 'a0000000-0000-4000-8000-000000000008')$$,
                 '23514', null, 'nor can an import or the owner leave it out');
select is(pg_temp.act(pg_temp.p(8), $$update public.brands set health = null, health_reason = null where slug = 't01-brand'$$), 'ok',
          'health may be unset (not reviewed)');

-- ---------------------------------------------------------------- health_updated_at and health_since
select pg_temp.back();
select is(pg_temp.review(8, 'amber', 'Late approvals'), 'ok', 'the weekly review may keep colour and reason');
select is((pg_temp.b()).health_updated_at, now(), 'and still counts as reviewed now');
select is((pg_temp.b()).health_since, now() - interval '10 days', 'while the brand has been amber for 10 days');
select is(pg_temp.review(8, 'amber', 'Late approvals again'), 'ok', 'a new reason for the same colour');
select is((pg_temp.b()).health_since, now() - interval '10 days', 'does not restart the 14 days');
select is(pg_temp.review(8, 'red', ' Client threatens to leave '), 'ok', 'amber to red');
select is((pg_temp.b()).health_since, now(), 'a new colour starts now');
select is((pg_temp.b()).health_reason, 'Client threatens to leave', 'the reason is kept, trimmed');
select is(pg_temp.review(8, 'green', 'ignored'), 'ok', 'back to green');
select is((pg_temp.b()).health_reason, null, 'green carries no reason');
select pg_temp.back();
select is(pg_temp.act(pg_temp.p(8), $$update public.brands set health = 'green' where slug = 't01-brand'$$), 'ok',
          'a plain update to green is still allowed');
select is((pg_temp.b()).health_reason, null, 'and drops the reason for the old colour');
select is((pg_temp.b()).health_since, now(), 'and stamps health_since');
select pg_temp.back();
select matches(pg_temp.act(pg_temp.p(8), $$update public.brands set health_since = now() - interval '1 year' where slug = 't01-brand'$$),
               '^42501|^ok', 'an Account Manager cannot backdate health_since');
select is((pg_temp.b()).health_since, now() - interval '10 days', 'it stays as the system set it');
select is(pg_temp.act(pg_temp.p(1), $$update public.brands set health_since = now() where slug = 't01-brand'$$),
  'ok', 'the Founder''s write goes through');
select is((pg_temp.b()).health_since, now() - interval '10 days', 'for the Founder too');

-- ---------------------------------------------------------------- the same rules for a plain update (security L-1 to L-3)
create function pg_temp.direct(q text) returns text language sql as $$
  select pg_temp.act(pg_temp.p(8), 'update public.brands set ' || q || ' where slug = ''t01-brand''');
$$;
select pg_temp.back();
select is(pg_temp.review(8, 'red', E'\n\t \r'), '22023: Say why the brand is amber or red', 'line breaks and tabs are not a reason');
select is(pg_temp.review(8, 'red', E'\u00a0\u200b\u3000'), '22023: Say why the brand is amber or red', 'nor are no-break and zero-width spaces');
select matches(pg_temp.direct($$health_reason = E'\n\t \r'$$), '^23514.*brands_health_reason_given', 'nor in a plain update');
select is(pg_temp.review(8, 'red', 'Late approvals'), '22023: A new colour needs a new reason', 'amber to red needs a new reason');
select is(pg_temp.direct($$health = 'red'$$), '22023: A new colour needs a new reason', 'in a plain update too');
select is(pg_temp.direct($$health = 'red', health_reason = E' Late approvals\n'$$), '22023: A new colour needs a new reason',
          'and white space does not make it new');
select is(pg_temp.direct($$health = 'red', health_reason = 'Client is leaving'$$), 'ok', 'with a new reason it is saved');
select is(pg_temp.direct($$health_reason = repeat('x', 501)$$), '22023: Keep the reason to 500 characters', 'at most 500 characters');
select is(pg_temp.direct($$health_reason = repeat('x', 500)$$), 'ok', '500 are fine');
select is(pg_temp.direct($$health = 'green', health_reason = 'All well'$$), 'ok', 'green with a reason is saved');
select is((pg_temp.b()).health_reason, null, 'without the reason');
select is(pg_temp.act(pg_temp.p(5), $$insert into public.brands (slug, name, kind, status, account_manager_id, health, health_reason, health_since)
            values ('t01-forged', 'T01 Forged', 'client', 'active', 'a0000000-0000-4000-8000-000000000008', 'amber', 'New', '2020-01-01')$$),
          'ok', 'the Head of Sales adds a brand with a forged health_since');
select is((select health_since from public.brands where slug = 't01-forged'), now(), 'which the system replaces');

-- ---------------------------------------------------------------- members and links
select throws_ok($$insert into public.brand_members (brand_id, person_id, role_on_brand, from_date, to_date)
                   values ('c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'executor', '2026-02-02', '2026-02-01')$$,
                 '23514', null, 'a membership cannot end before it starts');
select lives_ok($$insert into public.brand_members (brand_id, person_id, role_on_brand, from_date, to_date)
                  values ('c1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000010', 'executor', '2026-02-02', '2026-02-02')$$,
                'one day is a membership');
create function pg_temp.link(u text) returns text language sql as $$
  select left(pg_temp.act(pg_temp.p(8), format('insert into public.brand_links (brand_id, kind, url) values (%L, ''other'', %L)',
                                               'c1000000-0000-4000-8000-000000000001', u)), 5);
$$;
select is(pg_temp.link('https://drive.example/folders/abc?x=1#y'), 'ok', 'an https link is saved');
select is((select string_agg(pg_temp.link(u), ' ') from unnest(array[
             'http://drive.example', 'javascript:alert(1)', 'https://user:secret@drive.example', 'https://', 'https://a b.example',
             'https:\\drive.example']) u),
          '23514 23514 23514 23514 23514 23514', 'http, scripts, sign-in details, no host, spaces and backslashes are refused');

select * from finish();
rollback;
