-- P5 speed, part 2 (orchestration/reports/P5-T01-security-web.md, Notes): one alert rule that fails no longer stops the others.
-- alerts.run is one transaction. A rule that raised an error, or returned an alert without a text, took the whole run with it:
-- no alert of any rule was raised, cleared or escalated until somebody noticed.
--
-- Now each rule runs in a block of its own. When it fails, what it did in this run is undone and its alerts stay as they were;
-- the other rules go on. An alert without a record type, severity, title or detail is left out by itself (one it already had
-- stays open) and the rest of its rule goes on. Both are said in the database log, as kpi.compute_all does it (code and column,
-- no text from the records), and in the answer of the run as "failed": [{"rule", "code", "about"}]. A cancelled run
-- (statement timeout) still stops as a whole.
--
-- alerts.run is changed where it stands; a line that is not found stops the migration.
do $migration$
declare
  v text := replace(pg_get_functiondef('alerts.run(text,timestamptz,text)'::regprocedure), chr(13), '');
  l text[];
begin
  foreach l slice 1 in array array[
    ['  v_back boolean;
begin
',
     '  v_back boolean;
  v_failed jsonb := ''[]'';
  v_before_rule int[];
  v_empty int;
  v_code text;
  v_about text;
begin
'],
    ['    v_rules := v_rules + 1;
',
     '    v_rules := v_rules + 1;
    v_before_rule := array[v_raised, v_touched, v_changed, v_cleared, v_reopened, v_escalated];
    v_empty := 0;
    begin  -- one rule, by itself
'],
    ['      v_keys := v_keys || h.dedupe_key;
',
     '      v_keys := v_keys || h.dedupe_key;
      if num_nulls(h.record_type, h.severity, h.title, h.detail) > 0 then
        v_empty := v_empty + 1;
        continue;
      end if;
'],
    ['        v_escalated := v_escalated + 1;
      end if;
    end loop;
  end loop;
',
     '        v_escalated := v_escalated + 1;
      end if;
    end loop;
    if v_empty > 0 then
      v_failed := v_failed || jsonb_build_object(''rule'', r.code, ''code'', ''empty'', ''about'', v_empty || '' without a record, severity, title or detail'');
      raise warning ''alerts.run: rule % returned % alerts without a record, severity, title or detail; they were left out'', r.code, v_empty;
    end if;
    exception when others then
      get stacked diagnostics v_code = returned_sqlstate, v_about = column_name;
      v_raised := v_before_rule[1]; v_touched := v_before_rule[2]; v_changed := v_before_rule[3];
      v_cleared := v_before_rule[4]; v_reopened := v_before_rule[5]; v_escalated := v_before_rule[6];
      v_failed := v_failed || jsonb_build_object(''rule'', r.code, ''code'', v_code, ''about'', nullif(v_about, ''''));
      raise warning ''alerts.run: rule % failed (%), the other rules went on'', r.code, concat_ws('', '', v_code, nullif(v_about, ''''));
    end;
  end loop;
'],
    ['''reopened'', v_reopened, ''escalated'', v_escalated);
',
     '''reopened'', v_reopened, ''escalated'', v_escalated)
         || case when v_failed <> ''[]'' then jsonb_build_object(''failed'', v_failed) else ''{}'' end;
']] loop
    if (length(v) - length(replace(v, l[1], ''))) / length(l[1]) <> 1 then
      raise exception 'P5 speed: alerts.run does not contain exactly once: %', l[1];
    end if;
    v := replace(v, l[1], l[2]);
  end loop;
  execute v;
end $migration$;
comment on function alerts.run(text, timestamptz, text) is
  'The alert engine (docs/03 section 5), by pg_cron every 15 minutes, hourly and daily. Each rule by itself: one that fails is said in the log and under "failed", and the others go on (P5).';
