-- P5 loose ends A: two numbers of the home pages (P4-T10, 20261226100000) follow the contracts that are loaded from a file
-- and those whose end is planned, as the alerts do:
--   invoices-to-send  not a contract loaded this month: its invoice was dealt with outside the panel, nobody asks for it
--   renewals          not a contract with a planned end: there is nothing left to renew
-- private.home_facts belongs to the home; only these two lines are changed where they stand.
do $$
declare
  v_def text := replace(pg_get_functiondef('private.home_facts(text)'::regprocedure), chr(13), '');
  v_old text;
  v_new text;
begin
  for v_old, v_new in values
    ('from public.invoices_to_send() i join public.brands b on b.id = i.brand_id;',
     E'from public.invoices_to_send() i join public.brands b on b.id = i.brand_id\n'
     || '      join public.contracts c on c.id = i.contract_id and coalesce(c.imported_on < date_trunc(''month'', v_today)::date, true);'),
    ('where b.kind = ''client'' and b.status <> ''churned'' and c.status = ''active''
        and c.renewal_on <=',
     'where b.kind = ''client'' and b.status <> ''churned'' and c.status = ''active'' and c.end_decided_at is null
        and c.renewal_on <=')
  loop
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends A: "%" was not found once in private.home_facts', v_old;
    end if;
    v_def := replace(v_def, v_old, v_new);
  end loop;
  execute v_def;
end $$;
