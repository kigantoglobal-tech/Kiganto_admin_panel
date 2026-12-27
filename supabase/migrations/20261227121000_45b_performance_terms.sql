-- P5 sales (audit-flows M-6; docs/02 F4): the performance terms of a contract, entered on its form.
--
-- contracts.performance_terms is {"basis": "ad_spend_pct", "rate": 10, "cap_paise": 50000000}: a percentage, of what, and the
-- most that is charged. Until now only an import wrote it, and only the import looked at it. The rule is here once, for the
-- form and the file. Terms written in other words before are kept as they are; only the three known keys are checked.

create function private.performance_terms_problem(p_terms jsonb) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_terms is null then null
    when jsonb_typeof(p_terms) <> 'object'
      then 'must be written like {"rate": 10, "basis": "ad_spend_pct"}; if you are not sure, leave it empty and add it later'
    when p_terms ? 'rate' and not coalesce(case when jsonb_typeof(p_terms -> 'rate') = 'number'
                                                then (p_terms ->> 'rate')::numeric > 0 and (p_terms ->> 'rate')::numeric <= 100 end, false)
      then 'must have a rate above 0 and up to 100, as a number: {"rate": 10}'
    when p_terms ? 'cap_paise' and not coalesce(case when jsonb_typeof(p_terms -> 'cap_paise') = 'number'
                                                     then (p_terms ->> 'cap_paise')::numeric between 1 and 9007199254740991
                                                      and (p_terms ->> 'cap_paise')::numeric = trunc((p_terms ->> 'cap_paise')::numeric) end, false)
      then 'must have the cap in whole paise: {"cap_paise": 50000000} is 5,00,000 rupees'
    when p_terms ? 'basis' and coalesce(btrim(p_terms ->> 'basis'), '') = '' or jsonb_typeof(p_terms -> 'basis') <> 'string'
      then 'must say what the rate is a percentage of: {"basis": "ad_spend_pct"}'
  end;
$$;
comment on function private.performance_terms_problem(jsonb) is
  'P5 sales (docs/02 F4): what is wrong with performance terms, or null. The import and the contracts table ask it.';

create function private.check_performance_terms() returns trigger
  language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if private.performance_terms_problem(new.performance_terms) is not null then
    raise exception using errcode = 'P0001',
      message = 'The performance terms are not right: a percentage above 0 and up to 100, what it is a percentage of, and a cap in whole paise.';
  end if;
  return new;
end $$;
comment on function private.check_performance_terms() is 'P5 sales: contracts.performance_terms are checked as the import checks them.';
create trigger check_performance_terms_new before insert on public.contracts
  for each row when (new.performance_terms is not null) execute function private.check_performance_terms();
create trigger check_performance_terms before update on public.contracts
  for each row when (new.performance_terms is not null and new.performance_terms is distinct from old.performance_terms)
  execute function private.check_performance_terms();

create function pg_temp.patch_p5_terms(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  v_def text := replace(pg_get_functiondef(p_fn), chr(13), '');
begin
  if length(v_def) - length(replace(v_def, p_old, '')) <> length(p_old) then
    raise exception 'P5 sales: "%" was not found once in %', p_old, p_fn;
  end if;
  execute replace(v_def, p_old, p_new);
end $$;

-- What the approvers are told: "10% of ad spend, cap ₹5,00,000", not the names of the keys. Terms in other words stay.
create function private.performance_text(p_terms jsonb) returns text
  language sql stable set search_path = public, pg_temp as $$
  select string_agg(case
           when e.key = 'rate' and p_terms ->> 'basis' = 'ad_spend_pct' then e.value || '% of ad spend'
           when e.key = 'rate' and p_terms ->> 'basis' = 'revenue_pct' then e.value || '% of revenue'
           when e.key = 'cap_paise' and e.value ~ '^[0-9]{1,16}$' then 'cap ' || private.rupees(e.value::bigint)
           else replace(e.key, '_', ' ') || ' ' || e.value end,
         ', ' order by case e.key when 'rate' then 1 when 'basis' then 2 when 'cap_paise' then 3 else 4 end, e.key)
  from jsonb_each_text(p_terms) e
  where not (e.key = 'basis' and p_terms ? 'rate' and e.value in ('ad_spend_pct', 'revenue_pct'));
$$;
comment on function private.performance_text(jsonb) is 'P5 sales: performance terms in words, for the message to the approvers.';

do $$
begin
  perform pg_temp.patch_p5_terms('private.import_cell_check(text,regtype,text)',
    '    if v_json is null or jsonb_typeof(v_json) <> ''object'' then',
    '    if p_col = ''performance_terms'' and jsonb_typeof(v_json) = ''object'' then
      v_message := private.performance_terms_problem(v_json);
    elsif v_json is null or jsonb_typeof(v_json) <> ''object'' then');
  perform pg_temp.patch_p5_terms('private.pricing_text(jsonb)',
    '(select string_agg(replace(e.key, ''_'', '' '') || '' '' || e.value, '', '') from jsonb_each_text(x -> ''performance_terms'') e)',
    'private.performance_text(x -> ''performance_terms'')');
end $$;

revoke all on function private.performance_terms_problem(jsonb), private.check_performance_terms(), private.performance_text(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.performance_terms_problem(jsonb) to authenticated, service_role;
