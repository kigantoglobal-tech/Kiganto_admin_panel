-- P5 round 3: a meeting whose organiser left and came back (orchestration/reports/P5-round2-sales-review.md, S-3).
--
-- 20261227180000 marks such a meeting (gcal_error = 'organiser_left') and leaves it out of the sync until somebody changes it.
-- The mark stayed when the person got their access back, so Google kept the old time. Now each run takes the mark off as soon as
-- the organiser's calendar can be written again, and sends the meeting as it stands now in the same run: its time, its people,
-- or that it was cancelled. Whoever has access but no login yet keeps the mark until they sign in, so it is never left out
-- without a word. A meeting that is over keeps it: Google was not changed.
do $do$
declare
  v text := replace(pg_get_functiondef('public.calendar_work(boolean)'::regprocedure), chr(13), '');
  v_old text := '  update public.meetings m set gcal_error = ''organiser_left''
';
begin
  if length(v) - length(replace(v, v_old, '')) <> length(v_old) then
    raise exception 'P5 round 3: public.calendar_work does not mark the meetings of a leaver in one place';
  end if;
  execute replace(v, v_old, '  update public.meetings m set gcal_error = null
  where m.gcal_error = ''organiser_left'' and m.ends_at > now() and private.calendar_person(m.organizer_id);
' || v_old);
end $do$;
