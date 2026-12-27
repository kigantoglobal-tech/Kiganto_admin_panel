-- P5 loose ends A (5): a late job of one kind no longer silences the rules that read another one (P3-T05 report).
--
-- The Meta connection has three jobs: today's spend, the ads' figures of the days, and the social figures. A late social
-- job made alerts.source_stale('meta') true, and creative_fatigue, which reads only the nightly ads figures, waited for
-- it. alerts.source_stale now takes a provider or one job of private.sync_jobs(), and the rule asks for its own job.
-- Both are changed where they stand.
do $$
declare
  v_fn text;
  v_old text;
  v_new text;
  v_def text;
begin
  for v_fn, v_old, v_new in values
    ('alerts.source_stale(text,timestamptz)', 's.provider = p_provider and s.job is not null', 's.job is not null and p_provider in (s.provider, s.job)'),
    ('alerts.source_stale(text,timestamptz)', 'where r.provider::text = p_provider and', 'where p_provider in (r.provider::text, r.job) and'),
    ('alerts.rule_creative_fatigue(timestamptz)', 'alerts.source_stale(''meta'', p_now)', 'alerts.source_stale(''meta.insights.daily'', p_now)'),
    ('alerts.rule_creative_fatigue(timestamptz)', 'alerts.source_stale(''google_ads'', p_now)', 'alerts.source_stale(''google_ads.metrics.daily'', p_now)')
  loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
      raise exception 'P5 loose ends A: "%" was not found once in %', v_old, v_fn;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end $$;
comment on function alerts.source_stale(text, timestamptz) is
  'P3-T01, P5: is the data of this provider, or of this one sync job, out of date, or not every account read yet? A rule on synced data asks for the job it reads and skips while it is late.';
