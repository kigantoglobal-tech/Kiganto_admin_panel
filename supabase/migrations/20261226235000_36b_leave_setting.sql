-- P5 loose ends A: /admin/settings knows the limits of leave_request_sla_working_hours (P4-T02, HR-03), the same as for
-- hr_request_sla_working_hours. private.setting_rule belongs to every module, so only this line is added.
do $$
declare
  v_def text := pg_get_functiondef('private.setting_rule(text)'::regprocedure);
  v_line text := '    when ''hr_request_sla_working_hours'' then ''{"type": "number", "min": 1, "max": 180, "unit": "working hours"}''';
begin
  if length(v_def) - length(replace(v_def, v_line, '')) <> length(v_line) then
    raise exception 'P5 loose ends A: the line of hr_request_sla_working_hours was not found once';
  end if;
  execute replace(v_def, v_line, v_line || chr(10) || replace(v_line, 'hr_request_sla', 'leave_request_sla'));
end $$;
